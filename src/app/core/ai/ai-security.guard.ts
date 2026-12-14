import { Task } from '../../tasks/models/task.model';
import {
  AiAssistRequest,
  AiConsentState,
  AiFeatureScope,
  AiRequestGuardrails,
  AiTaskContextItem,
  DEFAULT_AI_GUARDRAILS,
} from './ai-provider.port';

export const AI_SECURITY_ERROR_CODE = {
  CONSENT_REQUIRED: 'ai-consent-required',
  PAYLOAD_TOO_LARGE: 'ai-payload-too-large',
  EMPTY_INSTRUCTION: 'ai-empty-instruction',
  SECRET_LEAK_DETECTED: 'ai-secret-leak-detected',
} as const;

const OBVIOUS_SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
];

function containsObviousSecret(text: string): boolean {
  return OBVIOUS_SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Strips obvious credential patterns before surfacing any diagnostic text.
 */
export function sanitizeAiErrorMessage(raw: string): string {
  return raw
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
}

export function assertAiConsent(consent: AiConsentState): void {
  if (!consent.enabled || !consent.grantedAt || !consent.grantedAt.trim()) {
    throw new Error(AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED);
  }
}

/**
 * Projects tasks onto a minimal, PII-reduced allowlist before any outbound AI call.
 * Task IDs, internal timestamps, and unwhitelisted fields are stripped.
 */
export function sanitizeAiTaskContext(
  tasks: readonly Task[],
  categoryNames: ReadonlyMap<string, string>,
  maxItems = DEFAULT_AI_GUARDRAILS.maxTaskItems,
): AiTaskContextItem[] {
  const limit = Math.max(0, maxItems);

  return tasks.slice(0, limit).map((task) => ({
    title: task.title.trim(),
    priority: task.priority,
    dueDate: task.dueDate,
    categoryName: task.categoryId ? (categoryNames.get(task.categoryId) ?? null) : null,
    completed: task.completed,
  }));
}

export function buildGuardedAiRequest(params: {
  scope: AiFeatureScope;
  instruction: string;
  tasks: readonly Task[];
  categoryNames: ReadonlyMap<string, string>;
  consent: AiConsentState;
  guardrails?: AiRequestGuardrails;
  extraContextText?: readonly string[];
}): AiAssistRequest {
  assertAiConsent(params.consent);

  const instruction = params.instruction.trim();
  if (!instruction) {
    throw new Error(AI_SECURITY_ERROR_CODE.EMPTY_INSTRUCTION);
  }

  const guardrails = params.guardrails ?? DEFAULT_AI_GUARDRAILS;
  const contextTasks = sanitizeAiTaskContext(
    params.tasks,
    params.categoryNames,
    guardrails.maxTaskItems,
  );
  const extraContext = (params.extraContextText ?? [])
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (
    containsObviousSecret(instruction)
    || extraContext.some((entry) => containsObviousSecret(entry))
    || contextTasks.some((item) => containsObviousSecret(item.title) || (item.categoryName ? containsObviousSecret(item.categoryName) : false))
  ) {
    throw new Error(AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED);
  }

  const request: AiAssistRequest = {
    scope: params.scope,
    instruction,
    contextTasks,
    consent: {
      enabled: true,
      grantedAt: params.consent.grantedAt,
    },
    guardrails,
  };

  const payloadBytes = utf8ByteLength(JSON.stringify({
    scope: request.scope,
    instruction: request.instruction,
    contextTasks: request.contextTasks,
    extraContext: extraContext.length ? extraContext : undefined,
  }));

  if (payloadBytes > guardrails.maxPayloadBytes) {
    throw new Error(AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE);
  }

  return request;
}

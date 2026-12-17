import { TaskPriority } from '../../tasks/models/task.model';

export type AiFeatureScope =
  | 'task_breakdown'
  | 'daily_planning'
  | 'prioritization'
  | 'quick_capture'
  | 'overdue_review';

export const AI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'] as const;

export type AiModelId = typeof AI_MODELS[number];

export const DEFAULT_AI_MODEL: AiModelId = 'gemini-3.8-flash';

export function isAiModelId(value: unknown): value is AiModelId {
  return typeof value === 'string' && (AI_MODELS as readonly string[]).includes(value);
}

export const AI_PROVIDER_ERROR_CODE = {
  NOT_CONFIGURED: 'ai-not-configured',
  OFFLINE: 'ai-offline',
  INVALID_API_KEY: 'ai-invalid-api-key',
  RATE_LIMITED: 'ai-rate-limited',
  TIMEOUT: 'ai-timeout',
  INVALID_RESPONSE: 'ai-invalid-response',
  REQUEST_FAILED: 'ai-request-failed',
} as const;

export type AiProviderErrorCode =
  typeof AI_PROVIDER_ERROR_CODE[keyof typeof AI_PROVIDER_ERROR_CODE];

export interface AiConsentState {
  enabled: boolean;
  grantedAt: string | null;
}

export interface AiTaskContextItem {
  title: string;
  priority: TaskPriority;
  dueDate: string | null;
  categoryName: string | null;
  completed: boolean;
}

export interface AiRequestGuardrails {
  maxTaskItems: number;
  maxPayloadBytes: number;
  timeoutMs: number;
}

export const DEFAULT_AI_GUARDRAILS: AiRequestGuardrails = {
  maxTaskItems: 25,
  maxPayloadBytes: 16384,
  timeoutMs: 45000,
};

export interface AiAssistRequest {
  scope: AiFeatureScope;
  instruction: string;
  contextTasks: readonly AiTaskContextItem[];
  consent: AiConsentState;
  guardrails?: AiRequestGuardrails;
}

export interface AiAssistResponse {
  providerId: string;
  suggestions: string[];
  truncatedContext: boolean;
}

export type AiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface AiStructuredRequest {
  scope: AiFeatureScope;
  model: AiModelId;
  systemInstruction: string;
  input: string;
  consent: AiConsentState;
  guardrails?: AiRequestGuardrails;
  thinkingLevel?: AiThinkingLevel;
  responseSchema: Record<string, unknown>;
}

export interface AiStructuredResponse<T> {
  providerId: string;
  model: AiModelId;
  data: T;
}

/**
 * Decoupled provider contract for opt-in BYOK AI features.
 */
export abstract class AiProviderPort {
  abstract readonly providerId: string;
  abstract isConfigured(): Promise<boolean>;
  abstract assist(request: AiAssistRequest): Promise<AiAssistResponse>;
  abstract generateStructuredJson<T>(request: AiStructuredRequest): Promise<AiStructuredResponse<T>>;
  abstract testConnection(model: AiModelId): Promise<void>;
}

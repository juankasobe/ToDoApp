import { TaskPriority } from '../../tasks/models/task.model';

export type AiFeatureScope = 'task_breakdown' | 'daily_planning' | 'prioritization';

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
  timeoutMs: 15000,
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

/**
 * Decoupled provider contract for future opt-in BYOK AI features.
 */
export abstract class AiProviderPort {
  abstract readonly providerId: string;
  abstract isConfigured(): Promise<boolean>;
  abstract assist(request: AiAssistRequest): Promise<AiAssistResponse>;
}

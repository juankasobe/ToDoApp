import { Task } from '../../tasks/models/task.model';
import {
  AI_SECURITY_ERROR_CODE,
  assertAiConsent,
  buildGuardedAiRequest,
  sanitizeAiErrorMessage,
  sanitizeAiTaskContext,
} from './ai-security.guard';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'internal-id-1',
    title: '  Prepare presentation  ',
    completed: false,
    categoryId: 'cat-work',
    createdAt: '2026-12-14T08:00:00.000Z',
    priority: 'high',
    dueDate: '2026-12-20',
    reminderAt: '2026-12-20T09:00',
    ...overrides,
  };
}

describe('AI BYOK security guards', () => {
  const validConsent = { enabled: true, grantedAt: '2026-12-14T10:00:00.000Z' };
  const categoryNames = new Map<string, string>([['cat-work', 'Work']]);

  it('requires explicit opt-in consent with a granted timestamp', () => {
    expect(() => assertAiConsent({ enabled: false, grantedAt: null })).toThrowError(AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED);
    expect(() => assertAiConsent({ enabled: true, grantedAt: null })).toThrowError(AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED);
    expect(() => assertAiConsent({ enabled: true, grantedAt: '   ' })).toThrowError(AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED);
    expect(() => assertAiConsent(validConsent)).not.toThrow();
  });

  it('sanitizes task context to whitelisted fields only and caps item count', () => {
    const tasks = [
      makeTask({ id: 't1', title: '  Task 1  ', categoryId: 'cat-work' }),
      makeTask({ id: 't2', title: 'Task 2', categoryId: 'missing' }),
      makeTask({ id: 't3', title: 'Task 3', categoryId: null }),
    ];

    const sanitized = sanitizeAiTaskContext(tasks, categoryNames, 2);

    expect(sanitized).toEqual([
      { title: 'Task 1', priority: 'high', dueDate: '2026-12-20', categoryName: 'Work', completed: false },
      { title: 'Task 2', priority: 'high', dueDate: '2026-12-20', categoryName: null, completed: false },
    ]);
    expect('id' in sanitized[0]).toBeFalse();
    expect('createdAt' in sanitized[0]).toBeFalse();
    expect('reminderAt' in sanitized[0]).toBeFalse();
  });

  it('rejects empty instructions and obvious API key leaks in instructions or task titles', () => {
    expect(() =>
      buildGuardedAiRequest({
        scope: 'daily_planning',
        instruction: '   ',
        tasks: [],
        categoryNames,
        consent: validConsent,
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.EMPTY_INSTRUCTION);

    expect(() =>
      buildGuardedAiRequest({
        scope: 'daily_planning',
        instruction: 'Use sk-1234567890abcdef please',
        tasks: [],
        categoryNames,
        consent: validConsent,
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED);

    expect(() =>
      buildGuardedAiRequest({
        scope: 'task_breakdown',
        instruction: 'Split this task',
        tasks: [makeTask({ title: 'Store AIzaSyA123456789012345678901' })],
        categoryNames,
        consent: validConsent,
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED);
  });

  it('enforces UTF-8 byte payload caps and builds clean requests when valid', () => {
    const tasks = [makeTask({ title: 'Finish quarterly report' })];

    expect(() =>
      buildGuardedAiRequest({
        scope: 'prioritization',
        instruction: 'Rank my tasks by urgency',
        tasks,
        categoryNames,
        consent: validConsent,
        guardrails: { maxTaskItems: 25, maxPayloadBytes: 20, timeoutMs: 15000 },
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE);

    const request = buildGuardedAiRequest({
      scope: 'prioritization',
      instruction: '  Rank my tasks by urgency  ',
      tasks,
      categoryNames,
      consent: validConsent,
    });

    expect(request.instruction).toBe('Rank my tasks by urgency');
    expect(request.contextTasks.length).toBe(1);
    expect(request.consent).toEqual(validConsent);
  });

  it('validates extraContextText for secret leaks and payload caps and redacts error strings', () => {
    expect(() =>
      buildGuardedAiRequest({
        scope: 'quick_capture',
        instruction: 'Remind me tomorrow',
        tasks: [],
        categoryNames,
        consent: validConsent,
        extraContextText: ['Work', 'AIzaSyA123456789012345678901'],
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED);

    expect(() =>
      buildGuardedAiRequest({
        scope: 'quick_capture',
        instruction: 'Buy tea',
        tasks: [],
        categoryNames,
        consent: validConsent,
        extraContextText: ['Long category name exceeding small test payload cap'],
        guardrails: { maxTaskItems: 25, maxPayloadBytes: 50, timeoutMs: 15000 },
      }),
    ).toThrowError(AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE);

    expect(
      sanitizeAiErrorMessage('Request failed with Bearer abc.def.ghi and AIzaSyA123456789012345678901'),
    ).toBe('Request failed with Bearer [REDACTED] and [REDACTED]');
  });
});

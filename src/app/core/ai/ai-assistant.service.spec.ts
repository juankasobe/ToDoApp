import { TestBed } from '@angular/core/testing';

import { Category } from '../../categories/models/category.model';
import { Task } from '../../tasks/models/task.model';
import { AppSettingsService } from '../settings/app-settings.service';
import { AiAssistantService } from './ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE, AiProviderPort } from './ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from './ai-security.guard';
import { SecretStorePort } from './secret-store.port';

describe('AiAssistantService', () => {
  let service: AiAssistantService;
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let secretStore: jasmine.SpyObj<SecretStorePort>;
  let aiProvider: jasmine.SpyObj<AiProviderPort>;

  const categories: Category[] = [
    { id: 'cat-home', name: 'Home', createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'cat-work', name: 'Work', createdAt: '2026-12-01T10:00:00.000Z' },
  ];

  function makeTask(overrides: Partial<Task>): Task {
    return {
      id: 'task-1',
      title: 'Default task',
      completed: false,
      categoryId: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      priority: 'medium',
      dueDate: '2026-12-10',
      reminderAt: '2026-12-10T08:00',
      ...overrides,
    };
  }

  beforeEach(() => {
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', ['getAiSettings']);
    secretStore = jasmine.createSpyObj<SecretStorePort>('SecretStorePort', ['hasSecret', 'isHardwareBacked']);
    aiProvider = jasmine.createSpyObj<AiProviderPort>('AiProviderPort', ['generateStructuredJson']);

    appSettingsService.getAiSettings.and.resolveTo({
      consent: { enabled: true, grantedAt: '2026-12-14T10:00:00.000Z' },
      model: 'gemini-4-hydrogen',
    });
    secretStore.hasSecret.and.resolveTo(true);
    secretStore.isHardwareBacked.and.resolveTo(true);

    TestBed.configureTestingModule({
      providers: [
        AiAssistantService,
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: SecretStorePort, useValue: secretStore },
        { provide: AiProviderPort, useValue: aiProvider },
      ],
    });

    service = TestBed.inject(AiAssistantService);
  });

  it('computes availability from consent, key existence, and hardware-backed status', async () => {
    expect(await service.getAvailability()).toEqual({
      ready: true,
      consentEnabled: true,
      hasKey: true,
      isHardwareBacked: true,
      model: 'gemini-4-hydrogen',
    });

    secretStore.hasSecret.and.resolveTo(false);
    expect((await service.getAvailability()).ready).toBeFalse();

    secretStore.hasSecret.and.resolveTo(true);
    appSettingsService.getAiSettings.and.resolveTo({
      consent: { enabled: false, grantedAt: null },
      model: 'gemini-3.5-flash-lite',
    });
    expect(await service.getAvailability()).toEqual({
      ready: false,
      consentEnabled: false,
      hasKey: true,
      isHardwareBacked: true,
      model: 'gemini-3.5-flash-lite',
    });
  });

  it('parses natural-language Quick Capture without sending category IDs and sanitizes output', async () => {
    aiProvider.generateStructuredJson.and.resolveTo({
      providerId: 'gemini',
      model: 'gemini-4-hydrogen',
      data: {
        title: '  Pay electricity bill  ',
        categoryName: 'home',
        priority: 'high',
        dueDate: '2026-12-15',
        reminderAt: '2026-12-15T09:00',
      },
    });

    const draft = await service.parseQuickCapture(
      'Pay electricity bill tomorrow at 9am for Home',
      categories,
      new Date(2026, 11, 14, 14, 30),
    );

    expect(draft).toEqual({
      title: 'Pay electricity bill',
      categoryId: 'cat-home',
      priority: 'high',
      dueDate: '2026-12-15',
      reminderAt: '2026-12-15T09:00',
    });

    const sentRequest = aiProvider.generateStructuredJson.calls.mostRecent().args[0];
    expect(sentRequest.input).not.toContain('cat-home');
    expect(sentRequest.input).not.toContain('cat-work');
    expect(sentRequest.input).toContain('"localDate":"2026-12-14"');
    expect(sentRequest.input).toContain('"localTime":"14:30"');
  });

  it('falls back invalid category, priority, dueDate, or reminderAt in Quick Capture and rejects empty titles', async () => {
    aiProvider.generateStructuredJson.and.resolveTo({
      providerId: 'gemini',
      model: 'gemini-4-hydrogen',
      data: {
        title: 'Buy tea',
        categoryName: 'NonExistentCategory',
        priority: 'urgent',
        dueDate: '2026-02-30',
        reminderAt: 'invalid-time',
      },
    });

    expect(await service.parseQuickCapture('Buy tea', categories)).toEqual({
      title: 'Buy tea',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: null,
    });

    aiProvider.generateStructuredJson.and.resolveTo({
      providerId: 'gemini',
      model: 'gemini-4-hydrogen',
      data: { title: '   ', categoryName: null, priority: 'low', dueDate: null, reminderAt: null },
    });

    await expectAsync(service.parseQuickCapture('Buy tea', categories)).toBeRejectedWithError(
      AI_PROVIDER_ERROR_CODE.INVALID_RESPONSE,
    );
  });

  it('blocks Quick Capture when consent is disabled or a secret is pasted in the prompt', async () => {
    await expectAsync(
      service.parseQuickCapture('Test AIzaSyA123456789012345678901 key', categories),
    ).toBeRejectedWithError(AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED);

    appSettingsService.getAiSettings.and.resolveTo({
      consent: { enabled: false, grantedAt: null },
      model: 'gemini-4-hydrogen',
    });
    await expectAsync(service.parseQuickCapture('Buy milk', categories)).toBeRejectedWithError(
      AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED,
    );
    expect(aiProvider.generateStructuredJson).not.toHaveBeenCalled();
  });

  it('strips SQLite IDs, rejects past suggested dates, caps at 25 items, and maps Overdue Review proposals locally', async () => {
    const overdueTasks: Task[] = Array.from({ length: 27 }, (_, index) =>
      makeTask({
        id: `secret-sql-id-${index}`,
        title: `Overdue ${index}`,
        dueDate: index === 0 ? '2026-12-01' : '2026-12-05',
        priority: index === 1 ? 'high' : 'low',
        categoryId: index === 0 ? 'cat-work' : null,
      }),
    );
    const futureOrDone: Task[] = [
      makeTask({ id: 'done-1', title: 'Done old', completed: true, dueDate: '2026-12-01' }),
      makeTask({ id: 'today-1', title: 'Due today', completed: false, dueDate: '2026-12-14' }),
    ];

    aiProvider.generateStructuredJson.and.resolveTo({
      providerId: 'gemini',
      model: 'gemini-4-hydrogen',
      data: {
        proposals: [
          {
            taskIndex: 0,
            suggestedDueDate: '2026-12-16',
            suggestedPriority: 'high',
            reason: 'Oldest overdue item.',
          },
          {
            taskIndex: 0,
            suggestedDueDate: '2026-12-20',
            suggestedPriority: 'low',
            reason: 'Duplicate index should be ignored.',
          },
          {
            taskIndex: 1,
            suggestedDueDate: '2026-12-10',
            suggestedPriority: 'invalid-prio',
            reason: 'Past suggested date must be cleared.',
          },
          {
            taskIndex: 99,
            suggestedDueDate: '2026-12-18',
            suggestedPriority: 'medium',
            reason: 'Out of bounds index must be ignored.',
          },
        ],
      },
    });

    const result = await service.reviewOverdueTasks(
      [...overdueTasks, ...futureOrDone],
      categories,
      '2026-12-14',
    );

    expect(result.truncatedContext).toBeTrue();
    expect(result.totalOverdueCount).toBe(27);
    expect(result.proposals.length).toBe(2);
    expect(result.proposals[0].task.id).toBe('secret-sql-id-0');
    expect(result.proposals[0].suggestedDueDate).toBe('2026-12-16');
    expect(result.proposals[0].suggestedPriority).toBe('high');
    expect(result.proposals[0].accepted).toBeTrue();

    expect(result.proposals[1].task.id).toBe('secret-sql-id-1');
    expect(result.proposals[1].suggestedDueDate).toBeNull();
    expect(result.proposals[1].suggestedPriority).toBe('high');

    const sentPayload = aiProvider.generateStructuredJson.calls.mostRecent().args[0].input;
    expect(sentPayload).not.toContain('secret-sql-id');
    expect(sentPayload).not.toContain('Done old');
    expect(sentPayload).not.toContain('Due today');
  });

  it('rejects Overdue Review immediately when there are no open overdue tasks', async () => {
    await expectAsync(
      service.reviewOverdueTasks(
        [makeTask({ completed: true, dueDate: '2026-12-01' })],
        categories,
        '2026-12-14',
      ),
    ).toBeRejectedWithError('no-overdue-tasks');
    expect(aiProvider.generateStructuredJson).not.toHaveBeenCalled();
  });
});

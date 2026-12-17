import { TestBed } from '@angular/core/testing';

import { TaskRepository } from '../../core/data-access/task.repository';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppSettingsService } from '../../core/settings/app-settings.service';
import { CATEGORY_ERROR_CODE } from '../../categories/models/category-error';
import { TaskService } from './task.service';

const createTask = (priority: 'low' | 'medium' | 'high' = 'medium') => ({
  id: 'task-1', title: 'Buy milk', completed: false, categoryId: null,
  createdAt: '2026-07-09T20:00:00.000Z', priority, dueDate: null,
});

describe('TaskService', () => {
  let repository: jasmine.SpyObj<TaskRepository>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let service: TaskService;

  beforeEach(() => {
    repository = jasmine.createSpyObj<TaskRepository>('TaskRepository', ['list', 'create', 'getById', 'update', 'updateSteps', 'setCompleted', 'delete']);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', [
      'syncTaskReminder',
      'cancelTaskReminder',
      'syncDailySummary',
    ]);
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', ['getDailySummarySettings']);
    notificationService.syncTaskReminder.and.resolveTo();
    notificationService.cancelTaskReminder.and.resolveTo();
    notificationService.syncDailySummary.and.resolveTo();
    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: false, time: '09:00' });

    TestBed.configureTestingModule({
      providers: [
        TaskService,
        { provide: TaskRepository, useValue: repository },
        { provide: NotificationService, useValue: notificationService },
        { provide: AppSettingsService, useValue: appSettingsService },
      ],
    });
    service = TestBed.inject(TaskService);
  });

  it('trims valid titles and creates uncategorized tasks', async () => {
    repository.create.and.resolveTo(createTask());

    const task = await service.create({ title: '  Buy milk  ', categoryId: null });

    expect(task.title).toBe('Buy milk');
    expect(repository.create).toHaveBeenCalledWith({ title: 'Buy milk', categoryId: null, priority: 'medium', dueDate: null, reminderAt: null });
  });

  it('retains selected low and high priorities during creation', async () => {
    repository.create.and.resolveTo(createTask('low'));

    await service.create({ title: 'Buy milk', categoryId: null, priority: 'low' });
    await service.create({ title: 'Plan workout', categoryId: null, priority: 'high' });

    expect(repository.create).toHaveBeenCalledWith({ title: 'Buy milk', categoryId: null, priority: 'low', dueDate: null, reminderAt: null });
    expect(repository.create).toHaveBeenCalledWith({ title: 'Plan workout', categoryId: null, priority: 'high', dueDate: null, reminderAt: null });
  });

  it('passes a valid due date during creation', async () => {
    repository.create.and.resolveTo({ ...createTask(), dueDate: '2026-07-15' });

    await service.create({ title: 'Buy milk', categoryId: null, dueDate: '2026-07-15' });

    expect(repository.create).toHaveBeenCalledWith({
      title: 'Buy milk',
      categoryId: null,
      priority: 'medium',
      dueDate: '2026-07-15',
      reminderAt: null,
    });
  });

  it('rejects invalid create and update priorities before repository mutation', async () => {
    await expectAsync(service.create({ title: 'Buy milk', categoryId: null, priority: 'urgent' as any }))
      .toBeRejectedWithError('invalid-priority');
    await expectAsync(service.update({ id: 'task-1', title: 'Buy milk', categoryId: null, priority: 'urgent' as any }))
      .toBeRejectedWithError('invalid-priority');

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('rejects malformed and non-calendar due dates before repository mutation', async () => {
    await expectAsync(service.create({ title: 'Buy milk', categoryId: null, dueDate: '07/15/2026' as any }))
      .toBeRejectedWithError('invalid-due-date');

    await expectAsync(service.update({ id: 'task-1', title: 'Buy milk', categoryId: null, dueDate: '2026-02-31' as any }))
      .toBeRejectedWithError('invalid-due-date');

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('rejects whitespace-only task titles before calling the repository', async () => {
    await expectAsync(service.create({ title: '   ', categoryId: null })).toBeRejectedWithError('empty-title');

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('maps repository category lookup failures to task domain errors', async () => {
    repository.create.and.rejectWith(new Error(CATEGORY_ERROR_CODE.NOT_FOUND));

    await expectAsync(service.create({ title: 'Plan workout', categoryId: 'missing-category' }))
      .toBeRejectedWithError(CATEGORY_ERROR_CODE.NOT_FOUND);
  });

  it('reads tasks by id through the repository', async () => {
    repository.getById.and.resolveTo({
      id: 'task-1',
      title: 'Buy milk',
      completed: false,
      categoryId: 'home',
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'medium',
      dueDate: null,
    });

    const task = await service.getById('task-1');

    expect(task.title).toBe('Buy milk');
    expect(repository.getById).toHaveBeenCalledWith('task-1');
  });

  it('trims valid titles and updates the selected category', async () => {
    repository.getById.and.resolveTo(createTask());
    repository.update.and.resolveTo({
      id: 'task-1',
      title: 'Buy oat milk',
      completed: true,
      categoryId: 'errands',
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'medium',
      dueDate: null,
    });

    const task = await service.update({ id: 'task-1', title: '  Buy oat milk  ', categoryId: 'errands', priority: 'medium' });

    expect(task.completed).toBeTrue();
    expect(repository.update).toHaveBeenCalledWith('task-1', { title: 'Buy oat milk', categoryId: 'errands', priority: 'medium', dueDate: null, reminderAt: null });
  });

  it('preserves a stored low or high priority when an unrelated update omits priority', async () => {
    repository.getById.and.returnValues(
      Promise.resolve(createTask('low')),
      Promise.resolve(createTask('high')),
    );
    repository.update.and.returnValues(
      Promise.resolve(createTask('low')),
      Promise.resolve(createTask('high')),
    );

    await service.update({ id: 'low-task', title: 'Buy oat milk', categoryId: 'errands' });
    await service.update({ id: 'high-task', title: 'Plan workout', categoryId: null });

    expect(repository.update).toHaveBeenCalledWith('low-task', { title: 'Buy oat milk', categoryId: 'errands', priority: 'low', dueDate: null, reminderAt: null });
    expect(repository.update).toHaveBeenCalledWith('high-task', { title: 'Plan workout', categoryId: null, priority: 'high', dueDate: null, reminderAt: null });
  });

  it('preserves the stored due date when an edit omits it', async () => {
    repository.getById.and.resolveTo({ ...createTask('high'), dueDate: '2026-07-15' });
    repository.update.and.resolveTo({ ...createTask('high'), title: 'Buy oat milk', dueDate: '2026-07-15' });

    await service.update({ id: 'task-1', title: 'Buy oat milk', categoryId: null, dueDate: undefined });

    expect(repository.update).toHaveBeenCalledWith('task-1', {
      title: 'Buy oat milk',
      categoryId: null,
      priority: 'high',
      dueDate: '2026-07-15',
      reminderAt: null,
    });
  });

  it('clears the due date when update receives null or an empty string', async () => {
    repository.getById.and.resolveTo(createTask('medium'));
    repository.update.and.resolveTo(createTask('medium'));

    await service.update({ id: 'task-1', title: 'Buy milk', categoryId: null, dueDate: null });
    await service.update({ id: 'task-2', title: 'Plan workout', categoryId: null, dueDate: '' });

    expect(repository.update).toHaveBeenCalledWith('task-1', {
      title: 'Buy milk',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: null,
    });
    expect(repository.update).toHaveBeenCalledWith('task-2', {
      title: 'Plan workout',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: null,
    });
  });

  it('passes a null category update command to clear task assignment', async () => {
    repository.getById.and.resolveTo(createTask());
    repository.update.and.resolveTo({
      id: 'task-1',
      title: 'Inbox item',
      completed: false,
      categoryId: null,
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'medium',
      dueDate: null,
    });

    const task = await service.update({ id: 'task-1', title: 'Inbox item', categoryId: null, priority: 'medium' });

    expect(task.categoryId).toBeNull();
    expect(repository.update).toHaveBeenCalledWith('task-1', { title: 'Inbox item', categoryId: null, priority: 'medium', dueDate: null, reminderAt: null });
  });

  it('rejects whitespace-only update titles before calling the repository', async () => {
    await expectAsync(service.update({ id: 'task-1', title: '   ', categoryId: null })).toBeRejectedWithError('empty-title');

    expect(repository.update).not.toHaveBeenCalled();
  });

  it('propagates missing task and category failures during update', async () => {
    repository.getById.and.rejectWith(new Error('task-not-found'));
    repository.update.and.rejectWith(new Error('task-not-found'));

    await expectAsync(service.update({ id: 'missing-task', title: 'Plan workout', categoryId: null, priority: 'medium' }))
      .toBeRejectedWithError('task-not-found');

    repository.getById.and.resolveTo(createTask());
    repository.update.and.rejectWith(new Error(CATEGORY_ERROR_CODE.NOT_FOUND));

    await expectAsync(service.update({ id: 'task-1', title: 'Plan workout', categoryId: 'missing-category', priority: 'medium' }))
      .toBeRejectedWithError(CATEGORY_ERROR_CODE.NOT_FOUND);
  });

  it('orchestrates all, uncategorized, and category filters for task lists', async () => {
    repository.list.and.resolveTo([]);

    await service.list({ kind: 'all' });
    await service.list({ kind: 'uncategorized' });
    await service.list({ kind: 'category', categoryId: 'health' });

    expect(repository.list).toHaveBeenCalledWith();
    expect(repository.list).toHaveBeenCalledWith({ categoryId: null });
    expect(repository.list).toHaveBeenCalledWith({ categoryId: 'health' });
  });

  it('passes completion toggles through to the repository', async () => {
    repository.setCompleted.and.resolveTo({
      id: 'task-1',
      title: 'Buy milk',
      completed: true,
      categoryId: null,
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'medium',
      dueDate: null,
    });

    const task = await service.setCompleted('task-1', true);

    expect(task.completed).toBeTrue();
    expect(repository.setCompleted).toHaveBeenCalledWith('task-1', true);
  });

  it('deletes tasks through the repository without requiring category changes', async () => {
    await service.delete('task-1');

    expect(repository.delete).toHaveBeenCalledWith('task-1');
  });

  it('validates, preserves, and clears reminderAt timestamps', async () => {
    await expectAsync(service.create({ title: 'Buy milk', categoryId: null, reminderAt: '2026-12-14T24:00' }))
      .toBeRejectedWithError('invalid-reminder-at');
    await expectAsync(service.update({ id: 'task-1', title: 'Buy milk', categoryId: null, reminderAt: 'bad' }))
      .toBeRejectedWithError('invalid-reminder-at');

    repository.create.and.resolveTo({ ...createTask(), reminderAt: '2026-12-20T09:00' });
    await service.create({ title: 'Buy milk', categoryId: null, reminderAt: '2026-12-20T09:00' });
    expect(repository.create).toHaveBeenCalledWith({
      title: 'Buy milk',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: '2026-12-20T09:00',
    });

    repository.getById.and.resolveTo({ ...createTask(), reminderAt: '2026-12-20T09:00' });
    repository.update.and.resolveTo({ ...createTask(), reminderAt: '2026-12-20T09:00' });
    await service.update({ id: 'task-1', title: 'Buy milk', categoryId: null });
    expect(repository.update).toHaveBeenCalledWith('task-1', {
      title: 'Buy milk',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: '2026-12-20T09:00',
    });
  });

  it('syncs task notifications best-effort on create, complete, and delete without breaking mutations if sync fails', async () => {
    const created = { ...createTask(), reminderAt: '2026-12-20T09:00' };
    repository.create.and.resolveTo(created);
    repository.setCompleted.and.resolveTo({ ...created, completed: true });
    repository.list.and.resolveTo([]);
    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: true, time: '09:00' });

    await service.create({ title: 'Buy milk', categoryId: null, reminderAt: '2026-12-20T09:00' });
    expect(notificationService.syncTaskReminder).toHaveBeenCalledWith(created);
    expect(notificationService.syncDailySummary).toHaveBeenCalled();

    spyOn(console, 'error');
    notificationService.syncTaskReminder.and.rejectWith(new Error('notif-failed'));
    await expectAsync(service.setCompleted('task-1', true)).toBeResolved();

    await service.delete('task-1');
    expect(notificationService.cancelTaskReminder).toHaveBeenCalledWith('task-1');
  });

  it('normalizes steps on create, updateSteps, and toggleStep', async () => {
    const normalizedStep = { id: 's1', title: 'Prepare slides', completed: false };
    repository.create.and.resolveTo({ ...createTask(), steps: [normalizedStep] });

    await service.create({
      title: 'Present demo',
      categoryId: null,
      steps: [{ id: 's1', title: '  Prepare slides  ', completed: false }, { title: '   ' }],
    });

    expect(repository.create).toHaveBeenCalledWith({
      title: 'Present demo',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      reminderAt: null,
      steps: [normalizedStep],
    });

    repository.getById.and.resolveTo({
      ...createTask(),
      steps: [
        { id: 's1', title: 'Prepare slides', completed: false },
        { id: 's2', title: 'Rehearse timing', completed: false },
      ],
    });
    repository.updateSteps.and.resolveTo({
      ...createTask(),
      steps: [
        { id: 's1', title: 'Prepare slides', completed: true },
        { id: 's2', title: 'Rehearse timing', completed: false },
      ],
    });

    const toggled = await service.toggleStep('task-1', 's1');
    expect(repository.updateSteps).toHaveBeenCalledWith('task-1', [
      { id: 's1', title: 'Prepare slides', completed: true },
      { id: 's2', title: 'Rehearse timing', completed: false },
    ]);
    expect(toggled.steps?.[0].completed).toBeTrue();
  });
});

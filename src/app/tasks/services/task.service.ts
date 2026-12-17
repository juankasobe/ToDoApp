import { Injectable, inject } from '@angular/core';

import {
  DEFAULT_TASK_PRIORITY,
  isTaskDueDate,
  isTaskPriority,
  isTaskReminderAt,
  normalizeTaskSteps,
  Task,
  TaskPriority,
  TaskStep,
  TaskStepInput,
} from '../models/task.model';
import { CATEGORY_ERROR_CODE } from '../../categories/models/category-error';
import { createLocalId } from '../../core/data-access/local-id';
import { TaskListFilter, TaskRepository } from '../../core/data-access/task.repository';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppSettingsService } from '../../core/settings/app-settings.service';

export type TaskFilter =
  | { kind: 'all' }
  | { kind: 'uncategorized' }
  | { kind: 'category'; categoryId: string };

export type CreateTaskCommand = {
  title: string;
  categoryId: string | null;
  priority?: TaskPriority;
  dueDate?: string | null;
  reminderAt?: string | null;
  steps?: readonly TaskStepInput[];
};

export type UpdateTaskCommand = {
  id: string;
  title: string;
  categoryId: string | null;
  priority?: TaskPriority;
  dueDate?: string | null;
  reminderAt?: string | null;
  steps?: readonly TaskStepInput[];
};

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly repository = inject(TaskRepository);
  private readonly notificationService = inject(NotificationService);
  private readonly appSettingsService = inject(AppSettingsService);

  async list(filter: TaskFilter = { kind: 'all' }): Promise<Task[]> {
    const repositoryFilter = this.toRepositoryFilter(filter);
    return repositoryFilter ? this.repository.list(repositoryFilter) : this.repository.list();
  }

  async create(command: CreateTaskCommand): Promise<Task> {
    const title = command.title.trim();

    if (!title) {
      throw new Error('empty-title');
    }

    try {
      const normalizedSteps = command.steps !== undefined
        ? normalizeTaskSteps(command.steps, createLocalId)
        : undefined;

      const createInput = {
        title,
        categoryId: command.categoryId,
        priority: this.resolvePriority(command.priority),
        dueDate: this.normalizeDueDate(command.dueDate),
        reminderAt: this.normalizeReminderAt(command.reminderAt),
        ...(normalizedSteps !== undefined ? { steps: normalizedSteps } : {}),
      };

      const created = await this.repository.create(createInput);
      await this.syncAfterTaskMutation(created);
      return created;
    } catch (error) {
      if (error instanceof Error && error.message === CATEGORY_ERROR_CODE.NOT_FOUND) {
        throw new Error(CATEGORY_ERROR_CODE.NOT_FOUND);
      }

      throw error;
    }
  }

  getById(id: string): Promise<Task> {
    return this.repository.getById(id);
  }

  async update(command: UpdateTaskCommand): Promise<Task> {
    const title = command.title.trim();

    if (!title) {
      throw new Error('empty-title');
    }

    try {
      const priority = command.priority === undefined ? undefined : this.resolvePriority(command.priority);
      const dueDate = command.dueDate === undefined ? undefined : this.normalizeDueDate(command.dueDate);
      const reminderAt = command.reminderAt === undefined ? undefined : this.normalizeReminderAt(command.reminderAt);
      const existingTask = priority === undefined || dueDate === undefined || reminderAt === undefined
        ? await this.repository.getById(command.id)
        : null;
      const normalizedSteps = command.steps !== undefined
        ? normalizeTaskSteps(command.steps, createLocalId)
        : undefined;

      const updateInput = {
        title,
        categoryId: command.categoryId,
        priority: this.resolveUpdatePriority(priority, existingTask),
        dueDate: this.resolveUpdateDueDate(dueDate, existingTask),
        reminderAt: this.resolveUpdateReminderAt(reminderAt, existingTask),
        ...(normalizedSteps !== undefined ? { steps: normalizedSteps } : {}),
      };

      const updated = await this.repository.update(command.id, updateInput);
      await this.syncAfterTaskMutation(updated);
      return updated;
    } catch (error) {
      if (error instanceof Error && (error.message === CATEGORY_ERROR_CODE.NOT_FOUND || error.message === 'task-not-found')) {
        throw new Error(error.message);
      }

      throw error;
    }
  }

  async updateSteps(id: string, steps: readonly TaskStepInput[]): Promise<Task> {
    const normalizedSteps = normalizeTaskSteps(steps, createLocalId);
    return this.repository.updateSteps(id, normalizedSteps);
  }

  async toggleStep(taskId: string, stepId: string): Promise<Task> {
    const task = await this.repository.getById(taskId);
    const currentSteps = task.steps ?? [];
    const nextSteps: TaskStep[] = currentSteps.map((step) =>
      step.id === stepId ? { ...step, completed: !step.completed } : step,
    );
    return this.repository.updateSteps(taskId, nextSteps);
  }

  async setCompleted(id: string, completed: boolean): Promise<Task> {
    const updated = await this.repository.setCompleted(id, completed);
    await this.syncAfterTaskMutation(updated);
    return updated;
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
    await this.syncAfterTaskDeletion(id);
  }

  private toRepositoryFilter(filter: TaskFilter): TaskListFilter | undefined {
    if (filter.kind === 'all') {
      return undefined;
    }

    if (filter.kind === 'uncategorized') {
      return { categoryId: null };
    }

    return { categoryId: filter.categoryId };
  }

  private resolvePriority(priority: unknown): TaskPriority {
    if (priority === undefined) {
      return DEFAULT_TASK_PRIORITY;
    }

    if (!isTaskPriority(priority)) {
      throw new Error('invalid-priority');
    }

    return priority;
  }

  private resolveUpdatePriority(priority: TaskPriority | undefined, existingTask: Task | null): TaskPriority {
    if (priority === undefined) {
      if (!existingTask) {
        throw new Error('task-not-found');
      }

      return existingTask.priority;
    }

    return this.resolvePriority(priority);
  }

  private resolveUpdateDueDate(dueDate: string | null | undefined, existingTask: Task | null): string | null {
    if (dueDate === undefined) {
      if (!existingTask) {
        throw new Error('task-not-found');
      }

      return existingTask.dueDate;
    }

    return this.normalizeDueDate(dueDate);
  }

  private resolveUpdateReminderAt(
    reminderAt: string | null | undefined,
    existingTask: Task | null,
  ): string | null {
    if (reminderAt === undefined) {
      if (!existingTask) {
        throw new Error('task-not-found');
      }

      return existingTask.reminderAt ?? null;
    }

    return this.normalizeReminderAt(reminderAt);
  }

  private normalizeDueDate(dueDate: string | null | undefined): string | null {
    if (dueDate === undefined || dueDate === null || dueDate === '') {
      return null;
    }

    if (!isTaskDueDate(dueDate)) {
      throw new Error('invalid-due-date');
    }

    return dueDate;
  }

  private normalizeReminderAt(reminderAt: string | null | undefined): string | null {
    if (reminderAt === undefined || reminderAt === null || reminderAt === '') {
      return null;
    }

    if (!isTaskReminderAt(reminderAt)) {
      throw new Error('invalid-reminder-at');
    }

    return reminderAt;
  }

  private async syncAfterTaskMutation(task: Task): Promise<void> {
    try {
      await this.notificationService.syncTaskReminder(task);
      await this.syncDailySummaryIfEnabled();
    } catch (error) {
      console.error('Task notification sync failed.', error);
    }
  }

  private async syncAfterTaskDeletion(taskId: string): Promise<void> {
    try {
      await this.notificationService.cancelTaskReminder(taskId);
      await this.syncDailySummaryIfEnabled();
    } catch (error) {
      console.error('Task notification cancellation failed.', error);
    }
  }

  private async syncDailySummaryIfEnabled(): Promise<void> {
    const settings = await this.appSettingsService.getDailySummarySettings();
    if (!settings.enabled) {
      return;
    }

    const tasks = await this.repository.list();
    await this.notificationService.syncDailySummary(settings, tasks);
  }
}

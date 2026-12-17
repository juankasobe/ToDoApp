import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { Category } from '../../categories/models/category.model';
import { CATEGORY_ERROR_CODE } from '../../categories/models/category-error';
import { CategoryService } from '../../categories/services/category.service';
import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { createLocalId } from '../../core/data-access/local-id';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { NotificationService } from '../../core/notifications/notification.service';
import {
  DEFAULT_TASK_PRIORITY,
  MAX_TASK_STEPS,
  Task,
  TaskPriority,
  TaskStep,
  TASK_PRIORITIES,
} from '../models/task.model';
import { TaskService } from '../services/task.service';

@Component({
  selector: 'app-task-create',
  templateUrl: './task-create.page.html',
  styleUrls: ['./task-create.page.scss'],
  standalone: false,
})
export class TaskCreatePage {
  title = '';
  categoryId: string | null = null;
  priority: TaskPriority = DEFAULT_TASK_PRIORITY;
  dueDate: string | null = null;
  reminderAt: string | null = null;
  steps: TaskStep[] = [];
  newStepTitle = '';
  readonly taskPriorities = TASK_PRIORITIES;
  readonly maxTaskSteps = MAX_TASK_STEPS;
  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };
  categories: Category[] = [];
  errorMessage = '';
  stepsFeedbackMessage = '';
  stepsErrorMessage = '';
  canRetryCategoryLoad = false;
  isAiReady = false;
  isGeneratingSteps = false;
  editTaskId: string | null = null;
  currentTask: Task | null = null;

  private readonly taskService = inject(TaskService);
  private readonly categoryService = inject(CategoryService);
  private readonly notificationService = inject(NotificationService);
  private readonly aiAssistantService = inject(AiAssistantService, { optional: true });
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly i18n = inject(I18nService);

  get isEditMode(): boolean {
    return this.editTaskId !== null;
  }

  get pageTitle(): string {
    return this.i18n.t(this.isEditMode ? 'taskForm.editTitle' : 'taskForm.newTitle');
  }

  get saveButtonLabel(): string {
    return this.i18n.t(this.isEditMode ? 'taskForm.saveEdit' : 'taskForm.saveNew');
  }

  getPriorityOptionLabel(priority: TaskPriority): string {
    return this.i18n.t(`common.priority.${priority}` as TranslationKey);
  }

  trackByStepId(_index: number, step: TaskStep): string {
    return step.id;
  }

  async ionViewWillEnter(): Promise<void> {
    const taskId = this.route.snapshot.paramMap.get('taskId');

    if (!taskId) {
      this.resetCreateState();
      await Promise.all([this.loadCategories(), this.refreshAiAvailability()]);
      return;
    }

    this.editTaskId = taskId;
    this.currentTask = null;
    this.title = '';
    this.categoryId = null;
    this.priority = DEFAULT_TASK_PRIORITY;
    this.dueDate = null;
    this.reminderAt = null;
    this.steps = [];
    this.newStepTitle = '';
    this.errorMessage = '';
    this.stepsFeedbackMessage = '';
    this.stepsErrorMessage = '';
    const [categoriesLoaded] = await Promise.all([this.loadCategories(), this.refreshAiAvailability()]);
    if (!categoriesLoaded) {
      return;
    }

    await this.loadTask(taskId);
  }

  async retryCategoryLoad(): Promise<void> {
    if (await this.loadCategories() && this.editTaskId) {
      await this.loadTask(this.editTaskId);
    }
  }

  addStep(): void {
    const trimmed = this.newStepTitle.trim();
    if (!trimmed || this.steps.length >= this.maxTaskSteps) {
      return;
    }

    this.steps = [
      ...this.steps,
      {
        id: createLocalId(),
        title: trimmed,
        completed: false,
      },
    ];
    this.newStepTitle = '';
    this.stepsErrorMessage = '';
  }

  toggleStep(step: TaskStep): void {
    step.completed = !step.completed;
  }

  removeStep(stepId: string): void {
    this.steps = this.steps.filter((step) => step.id !== stepId);
  }

  async suggestStepsWithAi(): Promise<void> {
    if (!this.aiAssistantService || !this.isAiReady || this.isGeneratingSteps) {
      return;
    }

    const trimmedTitle = this.title.trim();
    if (!trimmedTitle) {
      this.stepsErrorMessage = this.i18n.t('taskForm.error.stepsEmptyTitle');
      return;
    }

    const categoryName = this.categoryId
      ? (this.categories.find((category) => category.id === this.categoryId)?.name ?? null)
      : null;

    this.isGeneratingSteps = true;
    this.stepsErrorMessage = '';
    this.stepsFeedbackMessage = '';

    try {
      const result = await this.aiAssistantService.generateTaskSteps({
        title: trimmedTitle,
        categoryName,
        priority: this.priority,
        dueDate: this.dueDate,
      });

      const availableSlots = Math.max(0, this.maxTaskSteps - this.steps.length);
      const additions: TaskStep[] = result.steps.slice(0, availableSlots).map((stepTitle) => ({
        id: createLocalId(),
        title: stepTitle,
        completed: false,
      }));

      this.steps = [...this.steps, ...additions];
      this.stepsFeedbackMessage = this.i18n.t('taskForm.stepsAiGenerated', { count: additions.length });
    } catch (error) {
      this.stepsErrorMessage = this.describeAiStepsError(error);
    } finally {
      this.isGeneratingSteps = false;
    }
  }

  private async loadTask(taskId: string): Promise<void> {
    try {
      this.currentTask = await this.taskService.getById(taskId);
      this.title = this.currentTask.title;
      this.categoryId = this.currentTask.categoryId;
      this.priority = this.currentTask.priority;
      this.dueDate = this.currentTask.dueDate;
      this.reminderAt = this.currentTask.reminderAt ?? null;
      this.steps = (this.currentTask.steps ?? []).map((step) => ({ ...step }));
    } catch (error) {
      this.title = '';
      this.categoryId = null;
      this.priority = DEFAULT_TASK_PRIORITY;
      this.dueDate = null;
      this.reminderAt = null;
      this.steps = [];
      this.errorMessage = this.toErrorMessage(error);
    }
  }

  clearDueDate(): void {
    this.dueDate = null;
  }

  clearReminderAt(): void {
    this.reminderAt = null;
  }

  async save(): Promise<void> {
    this.errorMessage = '';

    const normalizedSteps = this.steps
      .map((step) => ({
        id: step.id,
        title: step.title.trim(),
        completed: step.completed,
      }))
      .filter((step) => step.title.length > 0);
    const shouldPersistSteps = normalizedSteps.length > 0 || (this.currentTask?.steps?.length ?? 0) > 0;

    try {
      if (this.reminderAt) {
        await this.notificationService.requestPermission().catch(() => undefined);
      }

      if (this.editTaskId) {
        await this.taskService.update({
          id: this.editTaskId,
          title: this.title,
          categoryId: this.categoryId,
          priority: this.priority,
          dueDate: this.dueDate,
          reminderAt: this.reminderAt,
          ...(shouldPersistSteps ? { steps: normalizedSteps } : {}),
        });
      } else {
        await this.taskService.create({
          title: this.title,
          categoryId: this.categoryId,
          priority: this.priority,
          dueDate: this.dueDate,
          reminderAt: this.reminderAt,
          ...(normalizedSteps.length > 0 ? { steps: normalizedSteps } : {}),
        });
        this.title = '';
        this.categoryId = null;
        this.priority = DEFAULT_TASK_PRIORITY;
        this.dueDate = null;
        this.reminderAt = null;
        this.steps = [];
        this.newStepTitle = '';
      }

      await this.router.navigateByUrl('/tasks');
    } catch (error) {
      this.errorMessage = this.toErrorMessage(error);
    }
  }

  private resetCreateState(): void {
    this.title = '';
    this.categoryId = null;
    this.priority = DEFAULT_TASK_PRIORITY;
    this.dueDate = null;
    this.reminderAt = null;
    this.steps = [];
    this.newStepTitle = '';
    this.errorMessage = '';
    this.stepsFeedbackMessage = '';
    this.stepsErrorMessage = '';
    this.canRetryCategoryLoad = false;
    this.editTaskId = null;
    this.currentTask = null;
  }

  private async refreshAiAvailability(): Promise<void> {
    if (!this.aiAssistantService) {
      this.isAiReady = false;
      return;
    }

    try {
      const availability = await this.aiAssistantService.getAvailability();
      this.isAiReady = availability.ready;
    } catch {
      this.isAiReady = false;
    }
  }

  private async loadCategories(): Promise<boolean> {
    this.errorMessage = '';
    this.canRetryCategoryLoad = false;

    try {
      this.categories = await this.categoryService.list();
      return true;
    } catch (error) {
      console.error('Task category list load failed.', error);
      this.errorMessage = this.i18n.t('taskForm.error.categoriesLoad');
      this.canRetryCategoryLoad = true;
      return false;
    }
  }

  private describeAiStepsError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED:
      case AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED:
        return this.i18n.t('aiSteps.error.notConfigured');
      case AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED:
        return this.i18n.t('aiSteps.error.secretLeak');
      case AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE:
        return this.i18n.t('aiSteps.error.payloadTooLarge');
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return this.i18n.t('aiSteps.error.offline');
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return this.i18n.t('aiSteps.error.invalidKey');
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return this.i18n.t('aiSteps.error.rateLimited');
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return this.i18n.t('aiSteps.error.timeout');
      default:
        return this.i18n.t('aiSteps.error.generic');
    }
  }

  private toErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message === 'empty-title') {
      return this.i18n.t('taskForm.error.emptyTitle');
    }

    if (error instanceof Error && error.message === CATEGORY_ERROR_CODE.NOT_FOUND) {
      return this.i18n.t('taskForm.error.categoryNotFound');
    }

    if (error instanceof Error && error.message === 'invalid-due-date') {
      return this.i18n.t('taskForm.error.invalidDueDate');
    }

    if (error instanceof Error && error.message === 'invalid-reminder-at') {
      return this.i18n.t('taskForm.error.invalidReminder');
    }

    if (error instanceof Error && error.message === 'task-not-found') {
      return this.i18n.t('taskForm.error.notFound');
    }

    return this.i18n.t('taskForm.error.saveFailed');
  }
}

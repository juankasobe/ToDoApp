import { Component, Input, OnInit, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { AiAssistantService, QuickCaptureDraft } from '../../core/ai/ai-assistant.service';
import { AI_MODEL_LABEL_KEYS } from '../../core/ai/ai-model-labels';
import { AI_PROVIDER_ERROR_CODE, AiModelId, DEFAULT_AI_MODEL } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { NotificationService } from '../../core/notifications/notification.service';
import { MAX_TASK_STEPS, TASK_PRIORITIES, TaskPriority } from '../models/task.model';
import { TaskService } from '../services/task.service';

interface EditableDraftStep {
  id: number;
  title: string;
}

@Component({
  selector: 'app-ai-quick-capture-modal',
  templateUrl: './ai-quick-capture-modal.component.html',
  styleUrls: ['./ai-quick-capture-modal.component.scss'],
  standalone: false,
})
export class AiQuickCaptureModalComponent implements OnInit {
  @Input() categories: Category[] = [];
  @Input() activeModel?: AiModelId;

  private readonly aiAssistantService = inject(AiAssistantService);
  private readonly taskService = inject(TaskService);
  private readonly notificationService = inject(NotificationService);
  private readonly modalController = inject(ModalController);
  readonly i18n = inject(I18nService);

  readonly taskPriorities = TASK_PRIORITIES;
  readonly maxTaskSteps = MAX_TASK_STEPS;
  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };

  promptText = '';
  draft: QuickCaptureDraft | null = null;
  draftSteps: EditableDraftStep[] = [];
  newStepText = '';
  isGenerating = false;
  isGeneratingSteps = false;
  isSaving = false;
  errorMessage = '';
  private nextDraftStepId = 1;

  get displayedModel(): AiModelId {
    return this.activeModel ?? DEFAULT_AI_MODEL;
  }

  get activeModelLabel(): string {
    return this.i18n.t(AI_MODEL_LABEL_KEYS[this.displayedModel]);
  }

  async ngOnInit(): Promise<void> {
    if (!this.activeModel && typeof this.aiAssistantService.getAvailability === 'function') {
      const availability = await this.aiAssistantService.getAvailability().catch(() => null);
      if (availability?.model) {
        this.activeModel = availability.model;
      }
    }
  }

  getPriorityLabel(priority: TaskPriority): string {
    return this.i18n.t(`common.priority.${priority}` as TranslationKey);
  }

  trackByDraftStepId(_index: number, item: EditableDraftStep): number {
    return item.id;
  }

  async generateDraft(): Promise<void> {
    if (this.isGenerating || this.isGeneratingSteps || this.isSaving) {
      return;
    }

    const phrase = this.promptText.trim();
    if (!phrase) {
      this.errorMessage = this.i18n.t('aiQuickCapture.error.emptyPrompt');
      return;
    }

    this.isGenerating = true;
    this.errorMessage = '';

    try {
      const generated = await this.aiAssistantService.parseQuickCapture(phrase, this.categories);
      this.draft = generated;
      this.draftSteps = (generated.steps ?? []).map((title) => ({
        id: this.nextDraftStepId++,
        title,
      }));
      this.newStepText = '';
    } catch (error) {
      this.errorMessage = this.describeError(error);
    } finally {
      this.isGenerating = false;
    }
  }

  async generateStepsForDraft(): Promise<void> {
    if (!this.draft || this.isGenerating || this.isGeneratingSteps || this.isSaving) {
      return;
    }

    const title = this.draft.title.trim();
    if (!title) {
      this.errorMessage = this.i18n.t('aiQuickCapture.error.emptyTitle');
      return;
    }

    const categoryName = this.draft.categoryId
      ? (this.categories.find((category) => category.id === this.draft?.categoryId)?.name ?? null)
      : null;

    this.isGeneratingSteps = true;
    this.errorMessage = '';

    try {
      const result = await this.aiAssistantService.generateTaskSteps({
        title,
        categoryName,
        priority: this.draft.priority,
        dueDate: this.draft.dueDate,
      });
      this.draftSteps = result.steps.map((stepTitle) => ({
        id: this.nextDraftStepId++,
        title: stepTitle,
      }));
    } catch (error) {
      this.errorMessage = this.describeError(error);
    } finally {
      this.isGeneratingSteps = false;
    }
  }

  addDraftStep(): void {
    const trimmed = this.newStepText.trim();
    if (!trimmed || this.draftSteps.length >= this.maxTaskSteps) {
      return;
    }

    this.draftSteps.push({
      id: this.nextDraftStepId++,
      title: trimmed,
    });
    this.newStepText = '';
  }

  removeDraftStep(stepId: number): void {
    this.draftSteps = this.draftSteps.filter((step) => step.id !== stepId);
  }

  clearDraftSteps(): void {
    this.draftSteps = [];
  }

  clearDueDate(): void {
    if (this.draft) {
      this.draft.dueDate = null;
    }
  }

  clearReminderAt(): void {
    if (this.draft) {
      this.draft.reminderAt = null;
    }
  }

  async createTask(): Promise<void> {
    if (!this.draft || this.isSaving || this.isGenerating || this.isGeneratingSteps) {
      return;
    }

    const title = this.draft.title.trim();
    if (!title) {
      this.errorMessage = this.i18n.t('aiQuickCapture.error.emptyTitle');
      return;
    }

    const steps = this.draftSteps
      .map((step) => step.title.trim())
      .filter((stepTitle) => stepTitle.length > 0)
      .map((stepTitle) => ({ title: stepTitle, completed: false }));

    this.isSaving = true;
    this.errorMessage = '';

    try {
      if (this.draft.reminderAt) {
        await this.notificationService.requestPermission().catch(() => undefined);
      }

      await this.taskService.create({
        title,
        categoryId: this.draft.categoryId,
        priority: this.draft.priority,
        dueDate: this.draft.dueDate || null,
        reminderAt: this.draft.reminderAt || null,
        ...(steps.length > 0 ? { steps } : {}),
      });

      await this.modalController.dismiss({ created: true });
    } catch {
      this.errorMessage = this.i18n.t('aiQuickCapture.error.createFailed');
    } finally {
      this.isSaving = false;
    }
  }

  async dismiss(): Promise<void> {
    await this.modalController.dismiss({ created: false });
  }

  private describeError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED:
      case AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED:
        return this.i18n.t('aiQuickCapture.error.notConfigured');
      case AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED:
        return this.i18n.t('aiQuickCapture.error.secretLeak');
      case AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE:
        return this.i18n.t('aiQuickCapture.error.payloadTooLarge');
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return this.i18n.t('aiQuickCapture.error.offline');
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return this.i18n.t('aiQuickCapture.error.invalidKey');
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return this.i18n.t('aiQuickCapture.error.rateLimited');
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return this.i18n.t('aiQuickCapture.error.timeout');
      default:
        return this.i18n.t('aiQuickCapture.error.generic');
    }
  }
}

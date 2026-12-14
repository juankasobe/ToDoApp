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
import { TASK_PRIORITIES, TaskPriority } from '../models/task.model';
import { TaskService } from '../services/task.service';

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
  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };

  promptText = '';
  draft: QuickCaptureDraft | null = null;
  isGenerating = false;
  isSaving = false;
  errorMessage = '';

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

  async generateDraft(): Promise<void> {
    if (this.isGenerating || this.isSaving) {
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
      this.draft = await this.aiAssistantService.parseQuickCapture(phrase, this.categories);
    } catch (error) {
      this.errorMessage = this.describeError(error);
    } finally {
      this.isGenerating = false;
    }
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
    if (!this.draft || this.isSaving || this.isGenerating) {
      return;
    }

    const title = this.draft.title.trim();
    if (!title) {
      this.errorMessage = this.i18n.t('aiQuickCapture.error.emptyTitle');
      return;
    }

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

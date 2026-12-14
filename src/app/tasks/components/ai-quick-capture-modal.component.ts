import { Component, Input, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { AiAssistantService, QuickCaptureDraft } from '../../core/ai/ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { NotificationService } from '../../core/notifications/notification.service';
import { TASK_PRIORITIES } from '../models/task.model';
import { TaskService } from '../services/task.service';

@Component({
  selector: 'app-ai-quick-capture-modal',
  templateUrl: './ai-quick-capture-modal.component.html',
  styleUrls: ['./ai-quick-capture-modal.component.scss'],
  standalone: false,
})
export class AiQuickCaptureModalComponent {
  @Input() categories: Category[] = [];

  private readonly aiAssistantService = inject(AiAssistantService);
  private readonly taskService = inject(TaskService);
  private readonly notificationService = inject(NotificationService);
  private readonly modalController = inject(ModalController);

  readonly taskPriorities = TASK_PRIORITIES;
  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };

  promptText = '';
  draft: QuickCaptureDraft | null = null;
  isGenerating = false;
  isSaving = false;
  errorMessage = '';

  async generateDraft(): Promise<void> {
    if (this.isGenerating || this.isSaving) {
      return;
    }

    const phrase = this.promptText.trim();
    if (!phrase) {
      this.errorMessage = 'Describe the task you want to create.';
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
      this.errorMessage = 'Enter a task title.';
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
      this.errorMessage = 'Could not create task. Check the fields and try again.';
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
        return 'Enable AI and save your Gemini API key in Settings first.';
      case AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED:
        return 'Remove sensitive API key tokens from your prompt before sending.';
      case AI_SECURITY_ERROR_CODE.PAYLOAD_TOO_LARGE:
        return 'Prompt or categories exceed the safe request size limit.';
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return 'Device is offline. Connect to the internet or create the task manually.';
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return 'Gemini rejected your API key. Update it in Settings.';
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return 'Gemini rate limit reached. Wait a moment and try again.';
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return 'Gemini timed out. Try again.';
      default:
        return 'Could not draft task from prompt. Try rephrasing or add it manually.';
    }
  }
}

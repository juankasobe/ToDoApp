import { Component, Input, OnInit, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { AiAssistantService, OverdueReviewProposal } from '../../core/ai/ai-assistant.service';
import { AI_MODEL_LABEL_KEYS } from '../../core/ai/ai-model-labels';
import { AI_PROVIDER_ERROR_CODE, AiModelId, DEFAULT_AI_MODEL } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { TASK_PRIORITIES, Task, TaskPriority } from '../models/task.model';
import { TaskService } from '../services/task.service';

@Component({
  selector: 'app-ai-overdue-review-modal',
  templateUrl: './ai-overdue-review-modal.component.html',
  styleUrls: ['./ai-overdue-review-modal.component.scss'],
  standalone: false,
})
export class AiOverdueReviewModalComponent implements OnInit {
  @Input() tasks: Task[] = [];
  @Input() categories: Category[] = [];
  @Input() localToday = '';
  @Input() activeModel?: AiModelId;

  private readonly aiAssistantService = inject(AiAssistantService);
  private readonly taskService = inject(TaskService);
  private readonly modalController = inject(ModalController);
  readonly i18n = inject(I18nService);

  readonly taskPriorities = TASK_PRIORITIES;
  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };

  proposals: OverdueReviewProposal[] = [];
  truncatedContext = false;
  totalOverdueCount = 0;
  isLoading = false;
  isApplying = false;
  errorMessage = '';

  get selectedCount(): number {
    return this.proposals.filter((item) => item.accepted).length;
  }

  get displayedModel(): AiModelId {
    return this.activeModel ?? DEFAULT_AI_MODEL;
  }

  get activeModelLabel(): string {
    return this.i18n.t(AI_MODEL_LABEL_KEYS[this.displayedModel]);
  }

  getPriorityLabel(priority: TaskPriority): string {
    return this.i18n.t(`common.priority.${priority}` as TranslationKey);
  }

  formatCurrentMeta(task: Task): string {
    return this.i18n.t('aiOverdue.currentLine', {
      dueDate: task.dueDate || this.i18n.t('aiOverdue.noDate'),
      priority: this.getPriorityLabel(task.priority),
    });
  }

  async ngOnInit(): Promise<void> {
    if (!this.activeModel && typeof this.aiAssistantService.getAvailability === 'function') {
      const availability = await this.aiAssistantService.getAvailability().catch(() => null);
      if (availability?.model) {
        this.activeModel = availability.model;
      }
    }
    await this.loadProposals();
  }

  async loadProposals(): Promise<void> {
    if (this.isLoading || this.isApplying) {
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';
    this.proposals = [];

    try {
      const result = await this.aiAssistantService.reviewOverdueTasks(
        this.tasks,
        this.categories,
        this.localToday,
      );
      this.proposals = result.proposals;
      this.truncatedContext = result.truncatedContext;
      this.totalOverdueCount = result.totalOverdueCount;
    } catch (error) {
      this.errorMessage = this.describeError(error);
    } finally {
      this.isLoading = false;
    }
  }

  clearSuggestedDueDate(proposal: OverdueReviewProposal): void {
    proposal.suggestedDueDate = null;
  }

  async applySelected(): Promise<void> {
    const selected = this.proposals.filter((item) => item.accepted);
    if (selected.length === 0 || this.isApplying || this.isLoading) {
      return;
    }

    this.isApplying = true;
    this.errorMessage = '';
    let updatedCount = 0;

    try {
      for (const item of selected) {
        await this.taskService.update({
          id: item.task.id,
          title: item.task.title,
          categoryId: item.task.categoryId,
          priority: item.suggestedPriority,
          dueDate: item.suggestedDueDate || null,
          reminderAt: item.task.reminderAt ?? null,
        });
        item.accepted = false;
        updatedCount += 1;
      }

      await this.modalController.dismiss({ updatedCount });
    } catch {
      this.errorMessage = updatedCount > 0
        ? this.i18n.t('aiOverdue.error.partialApply', { count: updatedCount })
        : this.i18n.t('aiOverdue.error.applyFailed');
    } finally {
      this.isApplying = false;
    }
  }

  async dismiss(): Promise<void> {
    await this.modalController.dismiss({ updatedCount: 0 });
  }

  private describeError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case 'no-overdue-tasks':
        return this.i18n.t('aiOverdue.error.none');
      case AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED:
      case AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED:
        return this.i18n.t('aiOverdue.error.notConfigured');
      case AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED:
        return this.i18n.t('aiOverdue.error.secretLeak');
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return this.i18n.t('aiOverdue.error.offline');
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return this.i18n.t('aiOverdue.error.invalidKey');
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return this.i18n.t('aiOverdue.error.rateLimited');
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return this.i18n.t('aiOverdue.error.timeout');
      default:
        return this.i18n.t('aiOverdue.error.generic');
    }
  }
}

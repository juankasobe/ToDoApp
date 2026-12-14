import { Component, Input, OnInit, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { AiAssistantService, OverdueReviewProposal } from '../../core/ai/ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { TASK_PRIORITIES, Task } from '../models/task.model';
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

  private readonly aiAssistantService = inject(AiAssistantService);
  private readonly taskService = inject(TaskService);
  private readonly modalController = inject(ModalController);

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

  async ngOnInit(): Promise<void> {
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
        ? `Updated ${updatedCount} task(s), then encountered an error on the next item.`
        : 'Could not update the selected overdue tasks. Check the proposed dates and try again.';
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
        return 'There are no open overdue tasks to review.';
      case AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED:
      case AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED:
        return 'Enable AI and save your Gemini API key in Settings first.';
      case AI_SECURITY_ERROR_CODE.SECRET_LEAK_DETECTED:
        return 'A task title contains a secret token pattern and was blocked for safety.';
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return 'Device is offline. Connect to the internet to review overdue tasks with AI.';
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return 'Gemini rejected your API key. Update it in Settings.';
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return 'Gemini rate limit reached. Try again in a moment.';
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return 'Gemini timed out while reviewing overdue tasks. Try again.';
      default:
        return 'Could not generate overdue suggestions. Try again later.';
    }
  }
}

import { Component, Input, OnInit, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { AI_MODEL_LABEL_KEYS } from '../../core/ai/ai-model-labels';
import { AI_PROVIDER_ERROR_CODE, AiModelId, DEFAULT_AI_MODEL } from '../../core/ai/ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from '../../core/ai/ai-security.guard';
import { I18nService } from '../../core/i18n/i18n.service';
import { MAX_TASK_STEPS, Task, TaskStepInput } from '../models/task.model';
import { TaskService } from '../services/task.service';

export type StepApplyMode = 'append' | 'replace';

export interface ProposedTaskStep {
  id: number;
  title: string;
  selected: boolean;
}

@Component({
  selector: 'app-ai-task-breakdown-modal',
  templateUrl: './ai-task-breakdown-modal.component.html',
  styleUrls: ['./ai-task-breakdown-modal.component.scss'],
  standalone: false,
})
export class AiTaskBreakdownModalComponent implements OnInit {
  @Input() task!: Task;
  @Input() categoryName: string | null = null;
  @Input() activeModel?: AiModelId;

  private readonly aiAssistantService = inject(AiAssistantService);
  private readonly taskService = inject(TaskService);
  private readonly modalController = inject(ModalController);
  readonly i18n = inject(I18nService);

  proposals: ProposedTaskStep[] = [];
  applyMode: StepApplyMode = 'append';
  isLoading = false;
  isSaving = false;
  errorMessage = '';
  private nextProposalId = 1;

  get displayedModel(): AiModelId {
    return this.activeModel ?? DEFAULT_AI_MODEL;
  }

  get activeModelLabel(): string {
    return this.i18n.t(AI_MODEL_LABEL_KEYS[this.displayedModel]);
  }

  get existingStepsCount(): number {
    return this.task?.steps?.length ?? 0;
  }

  get selectedCount(): number {
    return this.proposals.filter((item) => item.selected && item.title.trim().length > 0).length;
  }

  trackByProposalId(_index: number, item: ProposedTaskStep): number {
    return item.id;
  }

  async ngOnInit(): Promise<void> {
    if (!this.activeModel && typeof this.aiAssistantService.getAvailability === 'function') {
      const availability = await this.aiAssistantService.getAvailability().catch(() => null);
      if (availability?.model) {
        this.activeModel = availability.model;
      }
    }

    await this.loadSteps();
  }

  async loadSteps(): Promise<void> {
    if (!this.task || this.isLoading || this.isSaving) {
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';
    this.proposals = [];

    try {
      const result = await this.aiAssistantService.generateTaskSteps({
        title: this.task.title,
        categoryName: this.categoryName,
        priority: this.task.priority,
        dueDate: this.task.dueDate,
      });

      this.proposals = result.steps.map((title) => ({
        id: this.nextProposalId++,
        title,
        selected: true,
      }));
    } catch (error) {
      this.errorMessage = this.describeError(error);
    } finally {
      this.isLoading = false;
    }
  }

  setApplyMode(mode: StepApplyMode): void {
    this.applyMode = mode;
  }

  async saveSelected(): Promise<void> {
    if (!this.task || this.isSaving || this.isLoading) {
      return;
    }

    const chosenSteps: TaskStepInput[] = this.proposals
      .filter((item) => item.selected && item.title.trim().length > 0)
      .map((item) => ({
        title: item.title.trim(),
        completed: false,
      }));

    if (chosenSteps.length === 0) {
      return;
    }

    const existingSteps = this.task.steps ?? [];
    const nextSteps: TaskStepInput[] =
      this.existingStepsCount > 0 && this.applyMode === 'append'
        ? [...existingSteps, ...chosenSteps].slice(0, MAX_TASK_STEPS)
        : chosenSteps.slice(0, MAX_TASK_STEPS);

    this.isSaving = true;
    this.errorMessage = '';

    try {
      await this.taskService.updateSteps(this.task.id, nextSteps);
      await this.modalController.dismiss({ updated: true, taskId: this.task.id });
    } catch {
      this.errorMessage = this.i18n.t('aiSteps.error.saveFailed');
    } finally {
      this.isSaving = false;
    }
  }

  async dismiss(): Promise<void> {
    await this.modalController.dismiss({ updated: false });
  }

  private describeError(error: unknown): string {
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
}

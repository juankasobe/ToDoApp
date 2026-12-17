import { Component, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { CategoryService } from '../../categories/services/category.service';
import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { AiModelId, DEFAULT_AI_MODEL } from '../../core/ai/ai-provider.port';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { AiOverdueReviewModalComponent } from '../components/ai-overdue-review-modal.component';
import { AiQuickCaptureModalComponent } from '../components/ai-quick-capture-modal.component';
import { AiTaskBreakdownModalComponent } from '../components/ai-task-breakdown-modal.component';
import { Task, TaskStep } from '../models/task.model';
import { DueDateFilter, TaskFilterStateService } from '../services/task-filter-state.service';
import { TaskFilter, TaskService } from '../services/task.service';
import { TaskSection, TaskSectionKey, groupAndSortTasks } from '../utils/task-grouping';

export type { DueDateFilter } from '../services/task-filter-state.service';

type RouteFilterKind = 'all' | 'uncategorized' | 'category';

export interface ProgressSummary {
  total: number;
  completed: number;
  percentage: number;
  value: number;
}

export interface TaskListPresentation {
  displayedTasks: Task[];
  sections: TaskSection[];
  progressSummary: ProgressSummary;
  isAllTasksRoute: boolean;
  isFilteredEmptyState: boolean;
}

@Component({
  selector: 'app-task-list',
  templateUrl: './task-list.page.html',
  styleUrls: ['./task-list.page.scss'],
  standalone: false,
})
export class TaskListPage implements OnDestroy {
  tasks: Task[] = [];
  categories: Category[] = [];
  pageTitle = 'All Tasks';
  errorMessage = '';
  isCompletedExpanded = false;
  isAiReady = false;
  activeAiModel: AiModelId = DEFAULT_AI_MODEL;
  isCelebratingProgress = false;
  private readonly expandedStepTaskIds = new Set<string>();
  private celebrationTimeoutId?: ReturnType<typeof setTimeout>;

  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };

  get dueDateFilterOptions(): ReadonlyArray<{ value: DueDateFilter; label: string }> {
    return [
      { value: 'all', label: this.i18n.t('tasks.filter.all') },
      { value: 'overdue', label: this.i18n.t('tasks.filter.overdue') },
      { value: 'today', label: this.i18n.t('tasks.filter.today') },
      { value: 'upcoming', label: this.i18n.t('tasks.filter.upcoming') },
      { value: 'none', label: this.i18n.t('tasks.filter.none') },
    ];
  }

  private readonly taskService = inject(TaskService);
  private readonly categoryService = inject(CategoryService);
  private readonly filterState = inject(TaskFilterStateService);
  private readonly route = inject(ActivatedRoute);
  private readonly aiAssistantService = inject(AiAssistantService, { optional: true });
  private readonly modalController = inject(ModalController);
  readonly i18n = inject(I18nService);

  get dueDateFilter(): DueDateFilter {
    return this.filterState.getDueDateFilter();
  }

  set dueDateFilter(value: DueDateFilter) {
    this.filterState.setDueDateFilter(value);
  }

  get displayedTasks(): Task[] {
    const today = this.localToday();

    return this.tasks.filter((task) => {
      if (this.dueDateFilter === 'all') {
        return true;
      }

      if (this.dueDateFilter === 'none') {
        return task.dueDate === null;
      }

      if (task.dueDate === null) {
        return false;
      }

      if (this.dueDateFilter === 'overdue') {
        return !task.completed && task.dueDate < today;
      }

      if (this.dueDateFilter === 'today') {
        return task.dueDate === today;
      }

      return task.dueDate > today;
    });
  }

  get progressSummary(): ProgressSummary {
    return this.createProgressSummary(this.displayedTasks);
  }

  get presentationSnapshot(): TaskListPresentation {
    const displayedTasks = this.displayedTasks;

    return {
      displayedTasks,
      sections: groupAndSortTasks(displayedTasks, this.localToday()),
      progressSummary: this.createProgressSummary(displayedTasks),
      isAllTasksRoute: this.isAllTasksRoute(),
      isFilteredEmptyState: this.tasks.length > 0 && displayedTasks.length === 0,
    };
  }

  toggleCompletedSection(): void {
    this.isCompletedExpanded = !this.isCompletedExpanded;
  }

  trackBySectionKey(_index: number, section: TaskSection): TaskSectionKey {
    return section.key;
  }

  trackByTaskId(_index: number, task: Task): string {
    return task.id;
  }

  trackByStepId(_index: number, step: TaskStep): string {
    return step.id;
  }

  hasSteps(task: Task): boolean {
    return (task.steps?.length ?? 0) > 0;
  }

  isStepsExpanded(task: Task): boolean {
    return this.expandedStepTaskIds.has(task.id);
  }

  toggleStepsExpanded(task: Task): void {
    if (this.expandedStepTaskIds.has(task.id)) {
      this.expandedStepTaskIds.delete(task.id);
    } else {
      this.expandedStepTaskIds.add(task.id);
    }
  }

  getStepsProgressLabel(task: Task): string | null {
    const steps = task.steps ?? [];
    if (steps.length === 0) {
      return null;
    }

    const completed = steps.filter((step) => step.completed).length;
    return this.i18n.t('tasks.stepsProgress', { completed, total: steps.length });
  }

  async ionViewWillEnter(): Promise<void> {
    await this.loadTasks();
  }

  async toggleTask(task: Task): Promise<void> {
    this.errorMessage = '';
    const wasIncomplete = !task.completed;

    try {
      await this.taskService.setCompleted(task.id, !task.completed);
      await this.loadTasks();
      if (wasIncomplete) {
        this.triggerProgressCelebration();
      }
    } catch {
      this.errorMessage = this.i18n.t('tasks.error.update');
    }
  }

  async toggleTaskStep(task: Task, step: TaskStep): Promise<void> {
    this.errorMessage = '';

    try {
      const updated = await this.taskService.toggleStep(task.id, step.id);
      this.tasks = this.tasks.map((item) => (item.id === updated.id ? updated : item));
    } catch {
      this.errorMessage = this.i18n.t('tasks.error.stepUpdate');
    }
  }

  async deleteTask(task: Task): Promise<void> {
    this.errorMessage = '';

    try {
      await this.taskService.delete(task.id);
      this.expandedStepTaskIds.delete(task.id);
      await this.loadTasks();
    } catch {
      this.errorMessage = this.i18n.t('tasks.error.delete');
    }
  }

  async loadTasks(): Promise<void> {
    const filter = this.resolveFilter();
    this.errorMessage = '';

    try {
      const [tasks, categories] = await Promise.all([
        this.taskService.list(filter),
        this.categoryService.list(),
      ]);

      this.tasks = tasks;
      this.categories = categories;
      this.pageTitle = this.resolveTitle(filter);
      await this.refreshAiAvailability();
    } catch {
      this.errorMessage = this.i18n.t('tasks.error.load');
    }
  }

  async openQuickCaptureModal(): Promise<void> {
    if (!this.isAiReady) {
      return;
    }

    const modal = await this.modalController.create({
      component: AiQuickCaptureModalComponent,
      componentProps: {
        categories: this.categories,
        activeModel: this.activeAiModel,
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss<{ created?: boolean }>();
    if (result.data?.created) {
      await this.loadTasks();
    }
  }

  async openOverdueReviewModal(): Promise<void> {
    if (!this.isAiReady) {
      return;
    }

    const modal = await this.modalController.create({
      component: AiOverdueReviewModalComponent,
      componentProps: {
        tasks: this.tasks,
        categories: this.categories,
        localToday: this.localToday(),
        activeModel: this.activeAiModel,
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss<{ updatedCount?: number }>();
    if ((result.data?.updatedCount ?? 0) > 0) {
      await this.loadTasks();
    }
  }

  async openTaskStepsModal(task: Task): Promise<void> {
    if (!this.isAiReady) {
      return;
    }

    const categoryName = task.categoryId ? this.getCategoryName(task.categoryId) : null;
    const modal = await this.modalController.create({
      component: AiTaskBreakdownModalComponent,
      componentProps: {
        task,
        categoryName,
        activeModel: this.activeAiModel,
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss<{ updated?: boolean; taskId?: string }>();
    if (result.data?.updated) {
      this.expandedStepTaskIds.add(task.id);
      await this.loadTasks();
    }
  }

  private async refreshAiAvailability(): Promise<void> {
    if (!this.aiAssistantService) {
      this.isAiReady = false;
      this.activeAiModel = DEFAULT_AI_MODEL;
      return;
    }

    try {
      const availability = await this.aiAssistantService.getAvailability();
      this.isAiReady = availability.ready;
      this.activeAiModel = availability.model;
    } catch {
      this.isAiReady = false;
      this.activeAiModel = DEFAULT_AI_MODEL;
    }
  }

  getCategoryName(categoryId: string): string {
    return this.categories.find((category) => category.id === categoryId)?.name ?? this.i18n.t('tasks.unknownCategory');
  }

  getSectionLabel(section: TaskSection): string {
    return this.i18n.t(`tasks.section.${section.key}` as TranslationKey);
  }

  getTaskEditLink(task: Task): string {
    return `/tasks/${task.id}/edit`;
  }

  getPriorityLabel(task: Task): string {
    const localizedPriority = this.i18n.t(`common.priority.${task.priority}` as TranslationKey);
    return this.i18n.t('tasks.priorityLine', { value: localizedPriority });
  }

  getDueDateLabel(task: Task): string | null {
    return task.dueDate ? this.i18n.t('tasks.dueLine', { date: task.dueDate }) : null;
  }

  getReminderLabel(task: Task): string | null {
    return task.reminderAt ? this.i18n.t('tasks.reminderLine', { time: task.reminderAt.replace('T', ' ') }) : null;
  }

  isTaskOverdue(task: Task): boolean {
    return task.dueDate !== null && !task.completed && task.dueDate < this.localToday();
  }

  isFilteredEmptyState(): boolean {
    return this.tasks.length > 0 && this.displayedTasks.length === 0;
  }

  isAllTasksRoute(): boolean {
    return this.resolveFilter().kind === 'all';
  }

  localToday(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  private resolveFilter(): TaskFilter {
    const filterKind = this.route.snapshot.data['filterKind'] as RouteFilterKind | undefined;

    if (filterKind === 'uncategorized') {
      return { kind: 'uncategorized' };
    }

    if (filterKind === 'category') {
      return { kind: 'category', categoryId: this.route.snapshot.paramMap.get('categoryId') ?? '' };
    }

    return { kind: 'all' };
  }

  private createProgressSummary(displayedTasks: Task[]): ProgressSummary {
    const total = displayedTasks.length;
    const completed = displayedTasks.filter((task) => task.completed).length;
    const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);

    return { total, completed, percentage, value: percentage / 100 };
  }

  ngOnDestroy(): void {
    if (this.celebrationTimeoutId !== undefined) {
      clearTimeout(this.celebrationTimeoutId);
      this.celebrationTimeoutId = undefined;
    }
  }

  private triggerProgressCelebration(): void {
    if (this.celebrationTimeoutId !== undefined) {
      clearTimeout(this.celebrationTimeoutId);
    }

    this.isCelebratingProgress = true;
    this.celebrationTimeoutId = setTimeout(() => {
      this.isCelebratingProgress = false;
      this.celebrationTimeoutId = undefined;
    }, 900);
  }

  private resolveTitle(filter: TaskFilter): string {
    if (filter.kind === 'uncategorized') {
      return this.i18n.t('menu.uncategorized');
    }

    if (filter.kind === 'category') {
      return this.getCategoryName(filter.categoryId);
    }

    return this.i18n.t('menu.allTasks');
  }
}

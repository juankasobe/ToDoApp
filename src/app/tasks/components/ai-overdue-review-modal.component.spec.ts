import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';

import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { Task } from '../models/task.model';
import { TaskService } from '../services/task.service';
import { AiOverdueReviewModalComponent } from './ai-overdue-review-modal.component';

describe('AiOverdueReviewModalComponent', () => {
  let aiAssistantService: jasmine.SpyObj<AiAssistantService>;
  let taskService: jasmine.SpyObj<TaskService>;
  let modalController: jasmine.SpyObj<ModalController>;

  const taskA: Task = {
    id: 'task-a',
    title: 'File taxes',
    completed: false,
    categoryId: 'cat-1',
    createdAt: '2026-12-01T10:00:00.000Z',
    priority: 'medium',
    dueDate: '2026-12-05',
    reminderAt: '2026-12-05T08:00',
  };

  const taskB: Task = {
    id: 'task-b',
    title: 'Clean desk',
    completed: false,
    categoryId: null,
    createdAt: '2026-12-02T10:00:00.000Z',
    priority: 'low',
    dueDate: '2026-12-06',
    reminderAt: null,
  };

  beforeEach(() => {
    aiAssistantService = jasmine.createSpyObj<AiAssistantService>('AiAssistantService', [
      'reviewOverdueTasks',
      'getAvailability',
    ]);
    aiAssistantService.getAvailability.and.resolveTo({
      ready: true,
      consentEnabled: true,
      hasKey: true,
      isHardwareBacked: true,
      model: 'gemini-3.8-flash',
    });
    taskService = jasmine.createSpyObj<TaskService>('TaskService', ['update']);
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['dismiss']);

    taskService.update.and.resolveTo(taskA);
    modalController.dismiss.and.resolveTo(true);

    aiAssistantService.reviewOverdueTasks.and.resolveTo({
      truncatedContext: false,
      totalOverdueCount: 2,
      proposals: [
        {
          task: taskA,
          suggestedDueDate: '2026-12-16',
          suggestedPriority: 'high',
          reason: 'Important deadline',
          accepted: true,
        },
        {
          task: taskB,
          suggestedDueDate: '2026-12-18',
          suggestedPriority: 'low',
          reason: 'Defer to weekend',
          accepted: true,
        },
      ],
    });

    TestBed.configureTestingModule({
      declarations: [AiOverdueReviewModalComponent],
      imports: [FormsModule, IonicModule.forRoot()],
      providers: [
        { provide: AiAssistantService, useValue: aiAssistantService },
        { provide: TaskService, useValue: taskService },
        { provide: ModalController, useValue: modalController },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
  });

  it('loads proposals and applies only accepted items while preserving title, category, and reminder', async () => {
    const fixture = TestBed.createComponent(AiOverdueReviewModalComponent);
    const component = fixture.componentInstance;
    component.tasks = [taskA, taskB];
    component.categories = [];
    component.localToday = '2026-12-14';
    component.activeModel = 'gemini-3.8-flash';

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const badgeText = fixture.nativeElement.querySelector('.ai-model-badge')?.textContent ?? '';
    expect(badgeText).toContain('Model: Gemini 3.8 Flash (Recommended)');
    expect(badgeText).toContain('gemini-3.8-flash');

    expect(component.proposals.length).toBe(2);
    expect(component.selectedCount).toBe(2);
    expect(taskService.update).not.toHaveBeenCalled();

    component.proposals[1].accepted = false;
    component.proposals[0].suggestedDueDate = '2026-12-17';
    await component.applySelected();

    expect(taskService.update).toHaveBeenCalledTimes(1);
    expect(taskService.update).toHaveBeenCalledWith({
      id: 'task-a',
      title: 'File taxes',
      categoryId: 'cat-1',
      priority: 'high',
      dueDate: '2026-12-17',
      reminderAt: '2026-12-05T08:00',
    });
    expect(modalController.dismiss).toHaveBeenCalledWith({ updatedCount: 1 });
  });
});

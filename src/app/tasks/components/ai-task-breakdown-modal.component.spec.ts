import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';

import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE } from '../../core/ai/ai-provider.port';
import { I18nService } from '../../core/i18n/i18n.service';
import { Task } from '../models/task.model';
import { TaskService } from '../services/task.service';
import { AiTaskBreakdownModalComponent } from './ai-task-breakdown-modal.component';

describe('AiTaskBreakdownModalComponent', () => {
  let aiAssistantService: jasmine.SpyObj<AiAssistantService>;
  let taskService: jasmine.SpyObj<TaskService>;
  let modalController: jasmine.SpyObj<ModalController>;

  const baseTask: Task = {
    id: 'task-1',
    title: 'Prepare taxes',
    completed: false,
    categoryId: 'cat-finance',
    createdAt: '2026-12-01T10:00:00.000Z',
    priority: 'high',
    dueDate: '2026-12-20',
    reminderAt: null,
    steps: [],
  };

  beforeEach(() => {
    aiAssistantService = jasmine.createSpyObj<AiAssistantService>('AiAssistantService', [
      'generateTaskSteps',
      'getAvailability',
    ]);
    aiAssistantService.getAvailability.and.resolveTo({
      ready: true,
      consentEnabled: true,
      hasKey: true,
      isHardwareBacked: true,
      model: 'gemini-3.8-flash',
    });
    aiAssistantService.generateTaskSteps.and.resolveTo({
      steps: ['Gather W-2 and receipts', 'Review deductions', 'Submit return online'],
    });
    taskService = jasmine.createSpyObj<TaskService>('TaskService', ['updateSteps']);
    taskService.updateSteps.and.resolveTo(baseTask);
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['dismiss']);
    modalController.dismiss.and.resolveTo(true);

    TestBed.configureTestingModule({
      declarations: [AiTaskBreakdownModalComponent],
      imports: [FormsModule, IonicModule.forRoot()],
      providers: [
        { provide: AiAssistantService, useValue: aiAssistantService },
        { provide: TaskService, useValue: taskService },
        { provide: ModalController, useValue: modalController },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
  });

  it('auto-generates steps on init, supports editing and toggling, and saves selected steps', async () => {
    const fixture = TestBed.createComponent(AiTaskBreakdownModalComponent);
    const component = fixture.componentInstance;
    component.task = baseTask;
    component.categoryName = 'Finance';

    await component.ngOnInit();

    expect(aiAssistantService.generateTaskSteps).toHaveBeenCalledWith({
      title: 'Prepare taxes',
      categoryName: 'Finance',
      priority: 'high',
      dueDate: '2026-12-20',
    });
    expect(component.proposals.length).toBe(3);
    expect(component.selectedCount).toBe(3);

    component.proposals[1].selected = false;
    component.proposals[2].title = '  File tax return online  ';

    await component.saveSelected();

    expect(taskService.updateSteps).toHaveBeenCalledWith('task-1', [
      { title: 'Gather W-2 and receipts', completed: false },
      { title: 'File tax return online', completed: false },
    ]);
    expect(modalController.dismiss).toHaveBeenCalledWith({ updated: true, taskId: 'task-1' });
  });

  it('supports append and replace modes when the task already has steps', async () => {
    const existingStep = { id: 'existing-1', title: 'Download bank statement', completed: true };
    const fixture = TestBed.createComponent(AiTaskBreakdownModalComponent);
    const component = fixture.componentInstance;
    component.task = { ...baseTask, steps: [existingStep] };

    await component.ngOnInit();
    expect(component.existingStepsCount).toBe(1);
    expect(component.applyMode).toBe('append');

    await component.saveSelected();
    expect(taskService.updateSteps).toHaveBeenCalledWith('task-1', [
      existingStep,
      { title: 'Gather W-2 and receipts', completed: false },
      { title: 'Review deductions', completed: false },
      { title: 'Submit return online', completed: false },
    ]);

    component.setApplyMode('replace');
    await component.saveSelected();
    expect(taskService.updateSteps).toHaveBeenCalledWith('task-1', [
      { title: 'Gather W-2 and receipts', completed: false },
      { title: 'Review deductions', completed: false },
      { title: 'Submit return online', completed: false },
    ]);
  });

  it('maps offline and save errors cleanly and displays localized active model badge', async () => {
    const i18n = TestBed.inject(I18nService);
    aiAssistantService.generateTaskSteps.and.rejectWith(new Error(AI_PROVIDER_ERROR_CODE.OFFLINE));

    const fixture = TestBed.createComponent(AiTaskBreakdownModalComponent);
    const component = fixture.componentInstance;
    component.task = baseTask;
    component.activeModel = 'gemini-3.8-flash';

    try {
      await component.ngOnInit();
      fixture.detectChanges();

      expect(component.errorMessage).toContain('offline');
      expect(fixture.nativeElement.querySelector('.ai-model-badge')?.textContent).toContain('gemini-3.8-flash');

      i18n.setLanguage('es');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.ai-model-badge')?.textContent).toContain('Modelo:');
    } finally {
      i18n.setLanguage('en');
    }
  });
});

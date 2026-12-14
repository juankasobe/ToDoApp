import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';

import { Category } from '../../categories/models/category.model';
import { AiAssistantService } from '../../core/ai/ai-assistant.service';
import { AI_PROVIDER_ERROR_CODE } from '../../core/ai/ai-provider.port';
import { I18nService } from '../../core/i18n/i18n.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { Task } from '../models/task.model';
import { TaskService } from '../services/task.service';
import { AiQuickCaptureModalComponent } from './ai-quick-capture-modal.component';

describe('AiQuickCaptureModalComponent', () => {
  let aiAssistantService: jasmine.SpyObj<AiAssistantService>;
  let taskService: jasmine.SpyObj<TaskService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let modalController: jasmine.SpyObj<ModalController>;

  const categories: Category[] = [
    { id: 'cat-home', name: 'Home', createdAt: '2026-12-01T10:00:00.000Z' },
  ];

  beforeEach(() => {
    aiAssistantService = jasmine.createSpyObj<AiAssistantService>('AiAssistantService', [
      'parseQuickCapture',
      'getAvailability',
    ]);
    aiAssistantService.getAvailability.and.resolveTo({
      ready: true,
      consentEnabled: true,
      hasKey: true,
      isHardwareBacked: true,
      model: 'gemini-3.6-flash',
    });
    taskService = jasmine.createSpyObj<TaskService>('TaskService', ['create']);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', ['requestPermission']);
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['dismiss']);

    notificationService.requestPermission.and.resolveTo('granted');
    taskService.create.and.resolveTo({} as Task);
    modalController.dismiss.and.resolveTo(true);

    TestBed.configureTestingModule({
      declarations: [AiQuickCaptureModalComponent],
      imports: [FormsModule, IonicModule.forRoot()],
      providers: [
        { provide: AiAssistantService, useValue: aiAssistantService },
        { provide: TaskService, useValue: taskService },
        { provide: NotificationService, useValue: notificationService },
        { provide: ModalController, useValue: modalController },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
  });

  it('generates an editable draft without writing to SQLite until confirmed', async () => {
    aiAssistantService.parseQuickCapture.and.resolveTo({
      title: 'Pay rent',
      categoryId: 'cat-home',
      priority: 'high',
      dueDate: '2026-12-15',
      reminderAt: '2026-12-15T09:00',
    });

    const fixture = TestBed.createComponent(AiQuickCaptureModalComponent);
    const component = fixture.componentInstance;
    component.categories = categories;
    component.promptText = 'Pay rent tomorrow at 9am';

    await component.generateDraft();

    expect(taskService.create).not.toHaveBeenCalled();
    expect(component.draft?.title).toBe('Pay rent');

    component.draft!.title = 'Pay apartment rent';
    await component.createTask();

    expect(notificationService.requestPermission).toHaveBeenCalled();
    expect(taskService.create).toHaveBeenCalledWith({
      title: 'Pay apartment rent',
      categoryId: 'cat-home',
      priority: 'high',
      dueDate: '2026-12-15',
      reminderAt: '2026-12-15T09:00',
    });
    expect(modalController.dismiss).toHaveBeenCalledWith({ created: true });
  });

  it('shows accessible feedback when prompt is empty or device is offline', async () => {
    const fixture = TestBed.createComponent(AiQuickCaptureModalComponent);
    const component = fixture.componentInstance;

    await component.generateDraft();
    expect(component.errorMessage).toContain('Describe the task');

    aiAssistantService.parseQuickCapture.and.rejectWith(new Error(AI_PROVIDER_ERROR_CODE.OFFLINE));
    component.promptText = 'Buy coffee';
    await component.generateDraft();

    expect(component.errorMessage).toContain('offline');
    expect(component.draft).toBeNull();
  });

  it('displays the active Gemini model from input or availability fallback in English and Spanish', async () => {
    const i18n = TestBed.inject(I18nService);
    const fixture = TestBed.createComponent(AiQuickCaptureModalComponent);
    const component = fixture.componentInstance;

    await component.ngOnInit();
    fixture.detectChanges();

    const badgeText = fixture.nativeElement.querySelector('.ai-model-badge')?.textContent ?? '';
    expect(badgeText).toContain('Model: Gemini 3.6 Flash (Balanced)');
    expect(badgeText).toContain('gemini-3.6-flash');

    try {
      component.activeModel = 'gemini-3.5-flash-lite';
      i18n.setLanguage('es');
      fixture.detectChanges();

      const spanishBadgeText = fixture.nativeElement.querySelector('.ai-model-badge')?.textContent ?? '';
      expect(spanishBadgeText).toContain('Modelo: Gemini 3.5 Flash Lite (Rápido)');
      expect(spanishBadgeText).toContain('gemini-3.5-flash-lite');
    } finally {
      i18n.setLanguage('en');
    }
  });
});

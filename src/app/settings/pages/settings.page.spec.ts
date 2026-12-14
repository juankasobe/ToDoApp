import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule, ToastController } from '@ionic/angular';

import { BackupFileService } from '../../core/backup/backup-file.service';
import { BACKUP_ERROR_CODE } from '../../core/backup/backup.model';
import { BackupService } from '../../core/backup/backup.service';
import { TaskRepository } from '../../core/data-access/task.repository';
import { I18nService } from '../../core/i18n/i18n.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppSettingsService } from '../../core/settings/app-settings.service';
import { SettingsPage } from './settings.page';

describe('SettingsPage', () => {
  let backupService: jasmine.SpyObj<BackupService>;
  let backupFileService: jasmine.SpyObj<BackupFileService>;
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let taskRepository: jasmine.SpyObj<TaskRepository>;
  let toastController: jasmine.SpyObj<ToastController>;
  let toastElement: jasmine.SpyObj<HTMLIonToastElement>;
  let i18nService: I18nService;

  beforeEach(() => {
    backupService = jasmine.createSpyObj<BackupService>('BackupService', [
      'exportBackupJson',
      'parseBackup',
      'restoreFromJson',
    ]);
    backupFileService = jasmine.createSpyObj<BackupFileService>('BackupFileService', ['exportJsonFile']);
    backupFileService.exportJsonFile.and.resolveTo('downloaded');
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', [
      'getDailySummarySettings',
      'saveDailySummarySettings',
      'getAppLanguage',
      'saveAppLanguage',
    ]);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', [
      'requestPermission',
      'syncDailySummary',
    ]);
    taskRepository = jasmine.createSpyObj<TaskRepository>('TaskRepository', ['list']);
    toastElement = jasmine.createSpyObj<HTMLIonToastElement>('HTMLIonToastElement', ['present']);
    toastElement.present.and.resolveTo();
    toastController = jasmine.createSpyObj<ToastController>('ToastController', ['create']);
    toastController.create.and.resolveTo(toastElement);

    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: false, time: '09:00' });
    appSettingsService.saveDailySummarySettings.and.callFake(async (settings) => settings);
    appSettingsService.getAppLanguage.and.resolveTo(null);
    appSettingsService.saveAppLanguage.and.callFake(async (language) => language);
    notificationService.requestPermission.and.resolveTo('granted');
    notificationService.syncDailySummary.and.resolveTo();
    taskRepository.list.and.resolveTo([]);

    TestBed.configureTestingModule({
      declarations: [SettingsPage],
      imports: [FormsModule, IonicModule.forRoot()],
      providers: [
        { provide: BackupService, useValue: backupService },
        { provide: BackupFileService, useValue: backupFileService },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: NotificationService, useValue: notificationService },
        { provide: TaskRepository, useValue: taskRepository },
        { provide: ToastController, useValue: toastController },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
    i18nService = TestBed.inject(I18nService);
    i18nService.setLanguage('en');
  });

  it('exports backup JSON with a dated filename and shows status feedback for web and native share', async () => {
    backupService.exportBackupJson.and.resolveTo('{"schemaVersion":1}');
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    spyOn(page as unknown as { formatLocalDate: () => string }, 'formatLocalDate').and.returnValue('2026-12-14');

    await page.exportBackup();
    fixture.detectChanges();

    expect(backupFileService.exportJsonFile).toHaveBeenCalledWith('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');
    expect(page.errorMessage).toBe('');
    expect(page.statusMessage).toContain('doneday-backup-2026-12-14.json');
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('doneday-backup-2026-12-14.json');

    backupFileService.exportJsonFile.and.resolveTo('shared');
    await page.exportBackup();
    expect(page.statusMessage).toBe('Backup ready to save or share (doneday-backup-2026-12-14.json).');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Backup ready to save or share (doneday-backup-2026-12-14.json).',
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
    expect(toastElement.present).toHaveBeenCalled();
  });

  it('shows an accessible alert if exporting backup fails', async () => {
    backupService.exportBackupJson.and.resolveTo('{"schemaVersion":1}');
    backupFileService.exportJsonFile.and.rejectWith(new Error('share-failed'));
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    await page.exportBackup();
    fixture.detectChanges();

    expect(page.statusMessage).toBe('');
    expect(page.errorMessage).toContain('Could not export backup');
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not export backup');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Could not export backup. Please try again.',
      cssClass: ['doneday-toast', 'doneday-toast-danger'],
    }));
  });

  it('shows an error without entering confirmation state when backup JSON is invalid', () => {
    backupService.parseBackup.and.throwError(BACKUP_ERROR_CODE.INVALID_JSON);
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{bad');
    fixture.detectChanges();

    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.errorMessage).toContain('Invalid JSON file');
    expect(fixture.nativeElement.querySelector('.settings-confirm')).toBeNull();
  });

  it('requires explicit confirmation before restoring a valid backup and leaves DB untouched on cancel', () => {
    backupService.parseBackup.and.returnValue({
      schemaVersion: 1,
      app: 'DoneDay',
      exportedAt: '2026-12-14T10:00:00.000Z',
      categories: [{ id: 'c1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' }],
      tasks: [
        {
          id: 't1',
          title: 'Report',
          completed: false,
          categoryId: 'c1',
          createdAt: '2026-12-14T09:00:00.000Z',
          priority: 'high',
          dueDate: '2026-12-15',
        },
      ],
      preferences: {},
    });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{"schemaVersion":1}');
    fixture.detectChanges();

    expect(backupService.restoreFromJson).not.toHaveBeenCalled();
    expect(page.pendingRestoreSummary).toEqual({
      categoriesCount: 1,
      tasksCount: 1,
      exportedAt: '2026-12-14T10:00:00.000Z',
    });
    expect(fixture.nativeElement.querySelector('.settings-confirm').textContent).toContain('1 categories and 1 tasks');

    page.cancelRestore();
    fixture.detectChanges();

    expect(backupService.restoreFromJson).not.toHaveBeenCalled();
    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.statusMessage).toContain('Restore cancelled');
  });

  it('restores backup atomically when confirmed and clears pending confirmation', async () => {
    backupService.parseBackup.and.returnValue({
      schemaVersion: 1,
      app: 'DoneDay',
      exportedAt: '2026-12-14T10:00:00.000Z',
      categories: [{ id: 'c1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' }],
      tasks: [],
      preferences: {},
    });
    backupService.restoreFromJson.and.resolveTo({ categoriesCount: 1, tasksCount: 0 });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{"schemaVersion":1}');
    await page.confirmRestore();
    fixture.detectChanges();

    expect(backupService.restoreFromJson).toHaveBeenCalledWith('{"schemaVersion":1}');
    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.errorMessage).toBe('');
    expect(page.statusMessage).toBe('Restored 1 categories and 0 tasks.');
    expect(appSettingsService.getDailySummarySettings).toHaveBeenCalled();
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Restored 1 categories and 0 tasks.',
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
  });

  it('loads and saves daily summary notification settings and requests permission when enabled', async () => {
    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: true, time: '08:15' });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    await page.ionViewWillEnter();
    expect(toastController.create).not.toHaveBeenCalled();
    expect(page.dailySummaryEnabled).toBeTrue();
    expect(page.dailySummaryTime).toBe('08:15');

    page.dailySummaryTime = '07:45';
    await page.saveNotificationSettings();

    expect(notificationService.requestPermission).toHaveBeenCalledTimes(1);
    expect(appSettingsService.saveDailySummarySettings).toHaveBeenCalledWith({ enabled: true, time: '07:45' });
    expect(notificationService.syncDailySummary).toHaveBeenCalledWith({ enabled: true, time: '07:45' }, []);
    expect(page.notificationStatusMessage).toBe('Daily summary enabled for 07:45.');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Daily summary enabled for 07:45.',
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
  });

  it('shows an error without saving if notification permission is denied or dismissed', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    notificationService.requestPermission.and.resolveTo('denied');
    page.dailySummaryEnabled = true;
    page.dailySummaryTime = '09:00';
    await page.saveNotificationSettings();

    expect(appSettingsService.saveDailySummarySettings).not.toHaveBeenCalled();
    expect(page.notificationErrorMessage).toContain('Notification permission was not granted');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      cssClass: ['doneday-toast', 'doneday-toast-danger'],
    }));

    page.notificationErrorMessage = '';
    notificationService.requestPermission.and.resolveTo('prompt');
    await page.saveNotificationSettings();

    expect(appSettingsService.saveDailySummarySettings).not.toHaveBeenCalled();
    expect(page.notificationErrorMessage).toContain('Notification permission was not granted');
  });

  it('constrains settings shell and cards to viewport width to avoid horizontal overflow', () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();

    const styles = Array.from(document.head.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .find((text) => text.includes('.settings-shell')) ?? '';

    expect(styles).toContain('minmax(0, 1fr)');
    expect(styles).toContain('min-width: 0');
    expect(styles).toContain('padding-bottom');
    expect(styles).not.toMatch(/\[_nghost-[^\]]+\]\s*\{[^}]*display:\s*block/);
  });

  it('switches language to Spanish, persists preference, and updates UI strings cleanly', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    try {
      await page.onLanguageChanged('es');
      fixture.detectChanges();

      expect(appSettingsService.saveAppLanguage).toHaveBeenCalledWith('es');
      expect(i18nService.language).toBe('es');
      expect(page.languageStatusMessage).toBe('Idioma actualizado.');
      expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
        message: 'Idioma actualizado.',
        cssClass: ['doneday-toast', 'doneday-toast-success'],
      }));
      expect(fixture.nativeElement.querySelector('ion-title').textContent.trim()).toBe('Configuración');
    } finally {
      i18nService.setLanguage('en');
    }
  });
});

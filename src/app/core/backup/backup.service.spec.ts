import { TestBed } from '@angular/core/testing';

import { CategoryService } from '../../categories/services/category.service';
import { CategoryRepository } from '../data-access/category.repository';
import { SQLITE_FALSE, SQLITE_TRUE } from '../data-access/sqlite-boolean';
import { TaskRepository } from '../data-access/task.repository';
import { NotificationService } from '../notifications/notification.service';
import { APP_SETTING_KEY, AppSettingsService } from '../settings/app-settings.service';
import { SQLiteService } from '../storage/sqlite.service';
import { BACKUP_APP_ID, BACKUP_ERROR_CODE, BACKUP_SCHEMA_VERSION } from './backup.model';
import { BackupService } from './backup.service';

describe('BackupService', () => {
  let service: BackupService;
  let categoryRepository: jasmine.SpyObj<CategoryRepository>;
  let taskRepository: jasmine.SpyObj<TaskRepository>;
  let sqliteService: jasmine.SpyObj<SQLiteService>;
  let categoryService: jasmine.SpyObj<CategoryService>;
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let notificationService: jasmine.SpyObj<NotificationService>;

  beforeEach(() => {
    categoryRepository = jasmine.createSpyObj<CategoryRepository>('CategoryRepository', ['list']);
    taskRepository = jasmine.createSpyObj<TaskRepository>('TaskRepository', ['list']);
    sqliteService = jasmine.createSpyObj<SQLiteService>('SQLiteService', ['runAtomicBatch']);
    categoryService = jasmine.createSpyObj<CategoryService>('CategoryService', ['notifyCategoriesChanged']);
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', ['getDailySummarySettings']);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', ['resyncAll']);
    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: true, time: '08:30' });
    notificationService.resyncAll.and.resolveTo();

    categoryRepository.list.and.resolveTo([
      { id: 'cat-1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' },
    ]);
    taskRepository.list.and.resolveTo([
      {
        id: 'task-1',
        title: 'Prepare release',
        completed: true,
        categoryId: 'cat-1',
        createdAt: '2026-12-14T09:00:00.000Z',
        priority: 'high',
        dueDate: '2026-12-20',
        reminderAt: '2026-12-20T09:00',
      },
      {
        id: 'task-2',
        title: 'Walk dog',
        completed: false,
        categoryId: null,
        createdAt: '2026-12-14T09:30:00.000Z',
        priority: 'low',
        dueDate: null,
        reminderAt: null,
      },
    ]);
    sqliteService.runAtomicBatch.and.resolveTo();

    TestBed.configureTestingModule({
      providers: [
        BackupService,
        { provide: CategoryRepository, useValue: categoryRepository },
        { provide: TaskRepository, useValue: taskRepository },
        { provide: SQLiteService, useValue: sqliteService },
        { provide: CategoryService, useValue: categoryService },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: NotificationService, useValue: notificationService },
      ],
    });

    service = TestBed.inject(BackupService);
  });

  it('exports categories, tasks, and version metadata as formatted JSON', async () => {
    const rawJson = await service.exportBackupJson();
    const parsed = JSON.parse(rawJson);

    expect(parsed.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(parsed.app).toBe(BACKUP_APP_ID);
    expect(typeof parsed.exportedAt).toBe('string');
    expect(parsed.categories).toEqual([
      { id: 'cat-1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' },
    ]);
    expect(parsed.tasks.length).toBe(2);
    expect(parsed.preferences).toEqual({
      dailySummaryEnabled: true,
      dailySummaryTime: '08:30',
    });
  });

  it('validates before touching SQLite and rejects invalid restore payloads without calling runAtomicBatch', async () => {
    await expectAsync(service.restoreFromJson('{bad-json')).toBeRejectedWithError(BACKUP_ERROR_CODE.INVALID_JSON);

    expect(sqliteService.runAtomicBatch).not.toHaveBeenCalled();
    expect(categoryService.notifyCategoriesChanged).not.toHaveBeenCalled();
  });

  it('restores categories before tasks in one atomic batch and notifies category observers', async () => {
    const rawJson = await service.exportBackupJson();

    const summary = await service.restoreFromJson(rawJson);

    expect(summary).toEqual({ categoriesCount: 1, tasksCount: 2 });
    expect(sqliteService.runAtomicBatch).toHaveBeenCalledWith([
      { statement: 'DELETE FROM tasks' },
      { statement: 'DELETE FROM categories' },
      { statement: 'DELETE FROM app_settings' },
      {
        statement: 'INSERT INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, 'true'],
      },
      {
        statement: 'INSERT INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_TIME, '08:30'],
      },
      {
        statement: 'INSERT INTO categories (id, name, created_at) VALUES (?, ?, ?)',
        values: ['cat-1', 'Work', '2026-12-14T08:00:00.000Z'],
      },
      {
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        values: ['task-1', 'Prepare release', SQLITE_TRUE, 'cat-1', '2026-12-14T09:00:00.000Z', 'high', '2026-12-20', '2026-12-20T09:00', null],
      },
      {
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        values: ['task-2', 'Walk dog', SQLITE_FALSE, null, '2026-12-14T09:30:00.000Z', 'low', null, null, null],
      },
    ]);
    expect(categoryService.notifyCategoriesChanged).toHaveBeenCalledTimes(1);
    expect(notificationService.resyncAll).toHaveBeenCalledTimes(1);
  });

  it('never includes AI settings or credentials in exported JSON backups', async () => {
    const rawJson = await service.exportBackupJson();
    const parsed = JSON.parse(rawJson);

    expect(rawJson).not.toContain(APP_SETTING_KEY.AI_CONSENT_ENABLED);
    expect(rawJson).not.toContain(APP_SETTING_KEY.AI_CONSENT_GRANTED_AT);
    expect(rawJson).not.toContain(APP_SETTING_KEY.AI_MODEL);
    expect(rawJson).not.toContain('apiKey');
    expect(parsed.preferences).toEqual({
      dailySummaryEnabled: true,
      dailySummaryTime: '08:30',
    });
  });

  it('exports and restores task steps in JSON backups', async () => {
    const steps = [
      { id: 'step-1', title: 'Write release notes', completed: true },
      { id: 'step-2', title: 'Tag version', completed: false },
    ];
    taskRepository.list.and.resolveTo([
      {
        id: 'task-1',
        title: 'Prepare release',
        completed: false,
        categoryId: 'cat-1',
        createdAt: '2026-12-14T09:00:00.000Z',
        priority: 'high',
        dueDate: '2026-12-20',
        reminderAt: null,
        steps,
      },
    ]);

    const rawJson = await service.exportBackupJson();
    const parsed = JSON.parse(rawJson);
    expect(parsed.tasks[0].steps).toEqual(steps);

    await service.restoreFromJson(rawJson);
    const statements = sqliteService.runAtomicBatch.calls.mostRecent().args[0];
    const insertTask = statements.find((entry) => entry.statement.includes('INSERT INTO tasks'));
    expect(insertTask?.values?.[8]).toBe(JSON.stringify(steps));
  });
});

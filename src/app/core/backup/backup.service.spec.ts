import { TestBed } from '@angular/core/testing';

import { CategoryService } from '../../categories/services/category.service';
import { CategoryRepository } from '../data-access/category.repository';
import { SQLITE_FALSE, SQLITE_TRUE } from '../data-access/sqlite-boolean';
import { TaskRepository } from '../data-access/task.repository';
import { SQLiteService } from '../storage/sqlite.service';
import { BACKUP_APP_ID, BACKUP_ERROR_CODE, BACKUP_SCHEMA_VERSION } from './backup.model';
import { BackupService } from './backup.service';

describe('BackupService', () => {
  let service: BackupService;
  let categoryRepository: jasmine.SpyObj<CategoryRepository>;
  let taskRepository: jasmine.SpyObj<TaskRepository>;
  let sqliteService: jasmine.SpyObj<SQLiteService>;
  let categoryService: jasmine.SpyObj<CategoryService>;

  beforeEach(() => {
    categoryRepository = jasmine.createSpyObj<CategoryRepository>('CategoryRepository', ['list']);
    taskRepository = jasmine.createSpyObj<TaskRepository>('TaskRepository', ['list']);
    sqliteService = jasmine.createSpyObj<SQLiteService>('SQLiteService', ['runAtomicBatch']);
    categoryService = jasmine.createSpyObj<CategoryService>('CategoryService', ['notifyCategoriesChanged']);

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
      },
      {
        id: 'task-2',
        title: 'Walk dog',
        completed: false,
        categoryId: null,
        createdAt: '2026-12-14T09:30:00.000Z',
        priority: 'low',
        dueDate: null,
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
    expect(parsed.preferences).toEqual({});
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
      {
        statement: 'INSERT INTO categories (id, name, created_at) VALUES (?, ?, ?)',
        values: ['cat-1', 'Work', '2026-12-14T08:00:00.000Z'],
      },
      {
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
        values: ['task-1', 'Prepare release', SQLITE_TRUE, 'cat-1', '2026-12-14T09:00:00.000Z', 'high', '2026-12-20'],
      },
      {
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
        values: ['task-2', 'Walk dog', SQLITE_FALSE, null, '2026-12-14T09:30:00.000Z', 'low', null],
      },
    ]);
    expect(categoryService.notifyCategoriesChanged).toHaveBeenCalledTimes(1);
  });
});

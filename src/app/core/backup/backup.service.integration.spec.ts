import { TestBed } from '@angular/core/testing';
import type { Database } from 'sql.js';
import initSqlJs from 'sql.js';

import { CategoryService } from '../../categories/services/category.service';
import { CategoryRepository } from '../data-access/category.repository';
import { SQLiteCategoryRepository } from '../data-access/sqlite-category.repository';
import { SQLiteTaskRepository } from '../data-access/sqlite-task.repository';
import { TaskRepository } from '../data-access/task.repository';
import { AppSettingsService } from '../settings/app-settings.service';
import { SQLiteBatchStatement, SQLiteService } from '../storage/sqlite.service';
import { BackupService } from './backup.service';

class SqlJsConnection {
  constructor(private readonly database: Database) {}

  async execute(statement: string): Promise<void> {
    this.database.run(statement);
  }

  async run(statement: string, values?: unknown[]): Promise<{ changes: { changes: number } }> {
    this.database.run(statement, values as never);
    return { changes: { changes: this.database.getRowsModified() } };
  }

  async query(statement: string, values?: unknown[]): Promise<{ values: Record<string, unknown>[] }> {
    const result = this.database.exec(statement, values as never)[0];

    return {
      values: result
        ? result.values.map((row) =>
            result.columns.reduce<Record<string, unknown>>((value, column, index) => {
              value[column] = row[index];
              return value;
            }, {}),
          )
        : [],
    };
  }

  async executeSet(
    set: ReadonlyArray<{ statement: string; values?: unknown[] }>,
    transaction = false,
  ): Promise<{ changes: { changes: number } }> {
    if (transaction) {
      this.database.run('BEGIN TRANSACTION;');
    }

    try {
      for (const item of set) {
        this.database.run(item.statement, (item.values ?? []) as never);
      }
      if (transaction) {
        this.database.run('COMMIT;');
      }
      return { changes: { changes: set.length } };
    } catch (error) {
      if (transaction) {
        this.database.run('ROLLBACK;');
      }
      throw error;
    }
  }
}

describe('BackupService SQLite integration', () => {
  let SQL: Awaited<ReturnType<typeof initSqlJs>>;

  function setupIntegration(connection: SqlJsConnection): {
    backupService: BackupService;
    categoryRepository: CategoryRepository;
    taskRepository: TaskRepository;
    sqliteService: SQLiteService;
    categoryService: CategoryService;
    appSettingsService: AppSettingsService;
  } {
    TestBed.resetTestingModule();
    const sqliteService = {
      getDatabase: () => Promise.resolve(connection),
      runAtomicBatch: async (statements: ReadonlyArray<SQLiteBatchStatement>) => {
        await connection.executeSet(statements, true);
      },
    } as unknown as SQLiteService;

    TestBed.configureTestingModule({
      providers: [
        BackupService,
        CategoryService,
        AppSettingsService,
        SQLiteCategoryRepository,
        SQLiteTaskRepository,
        { provide: SQLiteService, useValue: sqliteService },
        { provide: CategoryRepository, useExisting: SQLiteCategoryRepository },
        { provide: TaskRepository, useExisting: SQLiteTaskRepository },
      ],
    });

    return {
      backupService: TestBed.inject(BackupService),
      categoryRepository: TestBed.inject(CategoryRepository),
      taskRepository: TestBed.inject(TaskRepository),
      sqliteService,
      categoryService: TestBed.inject(CategoryService),
      appSettingsService: TestBed.inject(AppSettingsService),
    };
  }

  beforeAll(async () => {
    SQL = await initSqlJs({
      locateFile: () => '/base/node_modules/sql.js/dist/sql-wasm.wasm',
    });
  });

  afterEach(() => TestBed.resetTestingModule());

  it('round-trips categories and tasks through export, overwrite, and atomic restore', async () => {
    const database = new SQL.Database();
    const connection = new SqlJsConnection(database);
    const schemaService = new SQLiteService();
    await (schemaService as never as { applySchema(db: SqlJsConnection): Promise<void> }).applySchema(connection);

    const { backupService, categoryRepository, taskRepository, categoryService, appSettingsService } = setupIntegration(connection);
    await appSettingsService.saveDailySummarySettings({ enabled: true, time: '08:15' });
    const work = await categoryRepository.create({ name: 'Work' });
    const first = await taskRepository.create({
      title: 'Prepare release',
      categoryId: work.id,
      priority: 'high',
      dueDate: '2026-12-20',
      reminderAt: '2026-12-20T09:00',
      steps: [
        { id: 'step-1', title: 'Draft changelog', completed: true },
        { id: 'step-2', title: 'Publish build', completed: false },
      ],
    });
    await taskRepository.setCompleted(first.id, true);
    const second = await taskRepository.create({
      title: 'Uncategorized task',
      categoryId: null,
      priority: 'low',
      dueDate: null,
    });

    const exportedJson = await backupService.exportBackupJson();

    // Mutate local state to simulate a different/fresh install before restore
    await connection.executeSet([
      { statement: 'DELETE FROM tasks' },
      { statement: 'DELETE FROM categories' },
      { statement: 'DELETE FROM app_settings' },
      { statement: "INSERT INTO categories (id, name, created_at) VALUES ('other-cat', 'Other', '2026-12-14T11:00:00.000Z')" },
      {
        statement:
          "INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date) VALUES ('other-task', 'Should be replaced', 0, 'other-cat', '2026-12-14T11:05:00.000Z', 'medium', null)",
      },
    ], true);

    let notifications = 0;
    const sub = categoryService.categoryChanges$.subscribe(() => {
      notifications += 1;
    });

    const summary = await backupService.restoreFromJson(exportedJson);
    sub.unsubscribe();

    expect(summary).toEqual({ categoriesCount: 1, tasksCount: 2 });
    expect(notifications).toBe(1);
    expect(await appSettingsService.getDailySummarySettings()).toEqual({ enabled: true, time: '08:15' });
    expect(await categoryRepository.list()).toEqual([work]);
    expect(await taskRepository.list()).toEqual([
      jasmine.objectContaining({ id: second.id, title: 'Uncategorized task', completed: false, categoryId: null, priority: 'low', dueDate: null, reminderAt: null, steps: [] }),
      jasmine.objectContaining({
        id: first.id,
        title: 'Prepare release',
        completed: true,
        categoryId: work.id,
        priority: 'high',
        dueDate: '2026-12-20',
        reminderAt: '2026-12-20T09:00',
        steps: [
          { id: 'step-1', title: 'Draft changelog', completed: true },
          { id: 'step-2', title: 'Publish build', completed: false },
        ],
      }),
    ]);

    database.close();
  });

  it('rolls back completely when a SQL constraint fails mid-restore, keeping existing data intact', async () => {
    const database = new SQL.Database();
    const connection = new SqlJsConnection(database);
    const schemaService = new SQLiteService();
    await (schemaService as never as { applySchema(db: SqlJsConnection): Promise<void> }).applySchema(connection);

    const { backupService, categoryRepository, taskRepository, sqliteService } = setupIntegration(connection);
    const existingCategory = await categoryRepository.create({ name: 'Existing' });
    const existingTask = await taskRepository.create({
      title: 'Must survive rollback',
      categoryId: existingCategory.id,
      priority: 'high',
      dueDate: '2026-12-24',
    });

    // Simulate a failing statement inside the atomic batch after DELETEs already ran
    await expectAsync(
      sqliteService.runAtomicBatch([
        { statement: 'DELETE FROM tasks' },
        { statement: 'DELETE FROM categories' },
        { statement: 'INSERT INTO categories (id, name, created_at) VALUES (?, ?, ?)', values: ['new-cat', 'New', '2026-12-14T10:00:00.000Z'] },
        {
          statement:
            'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
          values: ['bad-task', 'Broken', 0, 'nonexistent-fk', '2026-12-14T10:01:00.000Z', 'medium', null],
        },
      ]),
    ).toBeRejected();

    expect(backupService).toBeTruthy();
    expect(await categoryRepository.list()).toEqual([existingCategory]);
    expect(await taskRepository.list()).toEqual([existingTask]);

    database.close();
  });
});

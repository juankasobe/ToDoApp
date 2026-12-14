import { Injectable, inject } from '@angular/core';

import { CategoryService } from '../../categories/services/category.service';
import { CategoryRepository } from '../data-access/category.repository';
import { SQLITE_FALSE, SQLITE_TRUE } from '../data-access/sqlite-boolean';
import { TaskRepository } from '../data-access/task.repository';
import { SQLiteBatchStatement, SQLiteService } from '../storage/sqlite.service';
import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  BackupPayload,
  BackupRestoreSummary,
  parseBackupJson,
} from './backup.model';

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly categoryRepository = inject(CategoryRepository);
  private readonly taskRepository = inject(TaskRepository);
  private readonly sqliteService = inject(SQLiteService);
  private readonly categoryService = inject(CategoryService);

  async exportBackup(): Promise<BackupPayload> {
    const [categories, tasks] = await Promise.all([
      this.categoryRepository.list(),
      this.taskRepository.list(),
    ]);

    return {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      app: BACKUP_APP_ID,
      exportedAt: new Date().toISOString(),
      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        createdAt: category.createdAt,
      })),
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        completed: task.completed,
        categoryId: task.categoryId,
        createdAt: task.createdAt,
        priority: task.priority,
        dueDate: task.dueDate,
      })),
      preferences: {},
    };
  }

  async exportBackupJson(): Promise<string> {
    const payload = await this.exportBackup();
    return JSON.stringify(payload, null, 2);
  }

  parseBackup(rawJson: string): BackupPayload {
    return parseBackupJson(rawJson);
  }

  async restoreFromJson(rawJson: string): Promise<BackupRestoreSummary> {
    const payload = parseBackupJson(rawJson);
    const statements: SQLiteBatchStatement[] = [
      { statement: 'DELETE FROM tasks' },
      { statement: 'DELETE FROM categories' },
      ...payload.categories.map((category) => ({
        statement: 'INSERT INTO categories (id, name, created_at) VALUES (?, ?, ?)',
        values: [category.id, category.name, category.createdAt],
      })),
      ...payload.tasks.map((task) => ({
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
        values: [
          task.id,
          task.title,
          task.completed ? SQLITE_TRUE : SQLITE_FALSE,
          task.categoryId,
          task.createdAt,
          task.priority,
          task.dueDate,
        ],
      })),
    ];

    await this.sqliteService.runAtomicBatch(statements);
    this.categoryService.notifyCategoriesChanged();

    return {
      categoriesCount: payload.categories.length,
      tasksCount: payload.tasks.length,
    };
  }
}

import { Injectable, inject } from '@angular/core';

import { CategoryService } from '../../categories/services/category.service';
import { serializeTaskSteps } from '../../tasks/models/task.model';
import { CategoryRepository } from '../data-access/category.repository';
import { SQLITE_FALSE, SQLITE_TRUE } from '../data-access/sqlite-boolean';
import { TaskRepository } from '../data-access/task.repository';
import { NotificationService } from '../notifications/notification.service';
import { APP_SETTING_KEY, AppSettingsService, DEFAULT_DAILY_SUMMARY_SETTINGS } from '../settings/app-settings.service';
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
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly notificationService = inject(NotificationService);

  async exportBackup(): Promise<BackupPayload> {
    const [categories, tasks, dailySummary] = await Promise.all([
      this.categoryRepository.list(),
      this.taskRepository.list(),
      this.appSettingsService.getDailySummarySettings(),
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
        reminderAt: task.reminderAt ?? null,
        ...(task.steps && task.steps.length > 0
          ? {
              steps: task.steps.map((step) => ({
                id: step.id,
                title: step.title,
                completed: step.completed,
              })),
            }
          : {}),
      })),
      preferences: {
        dailySummaryEnabled: dailySummary.enabled,
        dailySummaryTime: dailySummary.time,
      },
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
    const settingStatements: SQLiteBatchStatement[] = [{ statement: 'DELETE FROM app_settings' }];
    if (payload.preferences.dailySummaryEnabled !== undefined) {
      settingStatements.push({
        statement: 'INSERT INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, String(payload.preferences.dailySummaryEnabled)],
      });
    }
    if (payload.preferences.dailySummaryTime !== undefined) {
      settingStatements.push({
        statement: 'INSERT INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_TIME, payload.preferences.dailySummaryTime],
      });
    }

    const statements: SQLiteBatchStatement[] = [
      { statement: 'DELETE FROM tasks' },
      { statement: 'DELETE FROM categories' },
      ...settingStatements,
      ...payload.categories.map((category) => ({
        statement: 'INSERT INTO categories (id, name, created_at) VALUES (?, ?, ?)',
        values: [category.id, category.name, category.createdAt],
      })),
      ...payload.tasks.map((task) => ({
        statement:
          'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        values: [
          task.id,
          task.title,
          task.completed ? SQLITE_TRUE : SQLITE_FALSE,
          task.categoryId,
          task.createdAt,
          task.priority,
          task.dueDate,
          task.reminderAt ?? null,
          serializeTaskSteps(task.steps),
        ],
      })),
    ];

    await this.sqliteService.runAtomicBatch(statements);
    this.categoryService.notifyCategoriesChanged();

    try {
      await this.notificationService.resyncAll(payload.tasks, {
        enabled: payload.preferences.dailySummaryEnabled ?? DEFAULT_DAILY_SUMMARY_SETTINGS.enabled,
        time: payload.preferences.dailySummaryTime ?? DEFAULT_DAILY_SUMMARY_SETTINGS.time,
      });
    } catch (error) {
      console.error('Backup notification resync failed.', error);
    }

    return {
      categoriesCount: payload.categories.length,
      tasksCount: payload.tasks.length,
    };
  }
}

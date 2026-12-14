import { Component, ViewChild, inject } from '@angular/core';

import { BackupFileService } from '../../core/backup/backup-file.service';
import { BACKUP_ERROR_CODE } from '../../core/backup/backup.model';
import { BackupService } from '../../core/backup/backup.service';
import { TaskRepository } from '../../core/data-access/task.repository';
import { NotificationService } from '../../core/notifications/notification.service';
import { AppSettingsService, DEFAULT_DAILY_SUMMARY_SETTINGS } from '../../core/settings/app-settings.service';
import { AiSettingsCardComponent } from '../components/ai-settings-card.component';

export interface PendingRestoreSummary {
  categoriesCount: number;
  tasksCount: number;
  exportedAt: string;
}

@Component({
  selector: 'app-settings',
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss'],
  standalone: false,
})
export class SettingsPage {
  @ViewChild('aiSettingsCard') aiSettingsCard?: AiSettingsCardComponent;

  private readonly backupService = inject(BackupService);
  private readonly backupFileService = inject(BackupFileService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly notificationService = inject(NotificationService);
  private readonly taskRepository = inject(TaskRepository);

  isExporting = false;
  isRestoring = false;
  isSavingNotifications = false;
  statusMessage = '';
  errorMessage = '';
  notificationStatusMessage = '';
  notificationErrorMessage = '';
  dailySummaryEnabled = DEFAULT_DAILY_SUMMARY_SETTINGS.enabled;
  dailySummaryTime = DEFAULT_DAILY_SUMMARY_SETTINGS.time;
  pendingRestoreRawJson = '';
  pendingRestoreSummary: PendingRestoreSummary | null = null;

  async ionViewWillEnter(): Promise<void> {
    await this.loadNotificationSettings();
    await this.aiSettingsCard?.reload();
  }

  async loadNotificationSettings(): Promise<void> {
    try {
      const settings = await this.appSettingsService.getDailySummarySettings();
      this.dailySummaryEnabled = settings.enabled;
      this.dailySummaryTime = settings.time;
    } catch {
      this.notificationErrorMessage = 'Could not load notification settings.';
    }
  }

  async saveNotificationSettings(): Promise<void> {
    if (this.isSavingNotifications) {
      return;
    }

    this.isSavingNotifications = true;
    this.notificationStatusMessage = '';
    this.notificationErrorMessage = '';

    try {
      if (this.dailySummaryEnabled) {
        const permission = await this.notificationService.requestPermission();
        if (permission !== 'granted' && permission !== 'unsupported') {
          this.notificationErrorMessage =
            'Notification permission was not granted. Enable notifications in Android settings.';
          return;
        }
      }

      const saved = await this.appSettingsService.saveDailySummarySettings({
        enabled: this.dailySummaryEnabled,
        time: this.dailySummaryTime,
      });
      const tasks = await this.taskRepository.list();
      await this.notificationService.syncDailySummary(saved, tasks);

      this.notificationStatusMessage = saved.enabled
        ? `Daily summary enabled for ${saved.time}.`
        : 'Daily summary disabled.';
    } catch (error) {
      this.notificationErrorMessage =
        error instanceof Error && error.message === 'invalid-daily-summary-time'
          ? 'Enter a valid summary time (HH:mm).'
          : 'Could not save notification settings.';
    } finally {
      this.isSavingNotifications = false;
    }
  }

  async exportBackup(): Promise<void> {
    if (this.isExporting || this.isRestoring) {
      return;
    }

    this.isExporting = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      const json = await this.backupService.exportBackupJson();
      const filename = `doneday-backup-${this.formatLocalDate()}.json`;
      const mode = await this.backupFileService.exportJsonFile(filename, json);
      this.statusMessage = mode === 'shared'
        ? `Backup ready to save or share (${filename}).`
        : `Backup exported to ${filename}.`;
    } catch {
      this.errorMessage = 'Could not export backup. Please try again.';
    } finally {
      this.isExporting = false;
    }
  }

  async onBackupFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];

    if (!file) {
      return;
    }

    try {
      const rawJson = await this.readFileText(file);
      this.prepareRestoreFromJson(rawJson);
    } catch {
      this.clearPendingRestore();
      this.statusMessage = '';
      this.errorMessage = 'Could not read the selected backup file.';
    } finally {
      if (input) {
        input.value = '';
      }
    }
  }

  prepareRestoreFromJson(rawJson: string): void {
    this.statusMessage = '';
    this.errorMessage = '';
    this.clearPendingRestore();

    try {
      const payload = this.backupService.parseBackup(rawJson);
      this.pendingRestoreRawJson = rawJson;
      this.pendingRestoreSummary = {
        categoriesCount: payload.categories.length,
        tasksCount: payload.tasks.length,
        exportedAt: payload.exportedAt,
      };
    } catch (error) {
      this.errorMessage = this.describeBackupError(error);
    }
  }

  async confirmRestore(): Promise<void> {
    if (!this.pendingRestoreRawJson || this.isRestoring) {
      return;
    }

    this.isRestoring = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      const summary = await this.backupService.restoreFromJson(this.pendingRestoreRawJson);
      this.clearPendingRestore();
      await this.loadNotificationSettings();
      await this.aiSettingsCard?.reload();
      this.statusMessage = `Restored ${summary.categoriesCount} categories and ${summary.tasksCount} tasks.`;
    } catch (error) {
      this.errorMessage = this.describeBackupError(error);
    } finally {
      this.isRestoring = false;
    }
  }

  cancelRestore(): void {
    this.clearPendingRestore();
    this.errorMessage = '';
    this.statusMessage = 'Restore cancelled. Existing data was not modified.';
  }

  protected readFileText(file: File): Promise<string> {
    return file.text();
  }

  protected formatLocalDate(date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private clearPendingRestore(): void {
    this.pendingRestoreRawJson = '';
    this.pendingRestoreSummary = null;
  }

  private describeBackupError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case BACKUP_ERROR_CODE.INVALID_JSON:
        return 'Invalid JSON file. Choose a valid DoneDay backup.';
      case BACKUP_ERROR_CODE.UNSUPPORTED_VERSION:
        return 'Unsupported backup version.';
      case BACKUP_ERROR_CODE.INVALID_CATEGORY_REF:
        return 'Backup contains tasks referencing a missing category.';
      case BACKUP_ERROR_CODE.DUPLICATE_ID:
        return 'Backup contains duplicate record IDs.';
      case BACKUP_ERROR_CODE.DUPLICATE_CATEGORY_NAME:
        return 'Backup contains duplicate category names.';
      case BACKUP_ERROR_CODE.INVALID_SCHEMA:
        return 'Backup file structure is invalid.';
      default:
        return 'Could not restore backup. Existing local data was kept intact.';
    }
  }
}

import { Component, ViewChild, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';

import { BackupFileService } from '../../core/backup/backup-file.service';
import { BACKUP_ERROR_CODE } from '../../core/backup/backup.model';
import { BackupService } from '../../core/backup/backup.service';
import { TaskRepository } from '../../core/data-access/task.repository';
import { I18nService } from '../../core/i18n/i18n.service';
import { APP_LANGUAGES, AppLanguage } from '../../core/i18n/translations';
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
  private readonly toastController = inject(ToastController);
  readonly i18n = inject(I18nService);

  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };
  readonly languageOptions: ReadonlyArray<{ code: AppLanguage; labelKey: 'settings.language.option.en' | 'settings.language.option.es' }> = [
    { code: APP_LANGUAGES[0], labelKey: 'settings.language.option.en' },
    { code: APP_LANGUAGES[1], labelKey: 'settings.language.option.es' },
  ];

  selectedLanguage: AppLanguage = this.i18n.language;
  languageStatusMessage = '';
  languageErrorMessage = '';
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
  private isLoadingLanguage = false;

  async ionViewWillEnter(): Promise<void> {
    await this.loadLanguageSettings();
    await this.loadNotificationSettings();
    await this.aiSettingsCard?.reload();
  }

  async loadLanguageSettings(): Promise<void> {
    this.isLoadingLanguage = true;
    try {
      const saved = typeof this.appSettingsService.getAppLanguage === 'function'
        ? await this.appSettingsService.getAppLanguage()
        : null;
      const effective = saved ?? this.i18n.language;
      this.selectedLanguage = effective;
      this.i18n.setLanguage(effective);
    } catch {
      this.selectedLanguage = this.i18n.language;
    } finally {
      this.isLoadingLanguage = false;
    }
  }

  async onLanguageChanged(language: AppLanguage = this.selectedLanguage): Promise<void> {
    if (this.isLoadingLanguage) {
      return;
    }

    this.languageStatusMessage = '';
    this.languageErrorMessage = '';

    try {
      if (typeof this.appSettingsService.saveAppLanguage === 'function') {
        await this.appSettingsService.saveAppLanguage(language);
      }
      this.selectedLanguage = language;
      this.i18n.setLanguage(language);
      this.languageStatusMessage = this.i18n.t('settings.language.saved');
      await this.presentToast(this.languageStatusMessage, 'success');

      if (this.dailySummaryEnabled) {
        const tasks = await this.taskRepository.list();
        await this.notificationService.syncDailySummary(
          { enabled: this.dailySummaryEnabled, time: this.dailySummaryTime },
          tasks,
        ).catch(() => undefined);
      }
    } catch {
      this.languageErrorMessage = this.i18n.t('settings.language.error');
      await this.presentToast(this.languageErrorMessage, 'danger');
    }
  }

  async loadNotificationSettings(): Promise<void> {
    try {
      const settings = await this.appSettingsService.getDailySummarySettings();
      this.dailySummaryEnabled = settings.enabled;
      this.dailySummaryTime = settings.time;
    } catch {
      this.notificationErrorMessage = this.i18n.t('settings.notifications.error.load');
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
          this.notificationErrorMessage = this.i18n.t('settings.notifications.error.permission');
          await this.presentToast(this.notificationErrorMessage, 'danger');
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
        ? this.i18n.t('settings.notifications.enabledStatus', { time: saved.time })
        : this.i18n.t('settings.notifications.disabledStatus');
      await this.presentToast(this.notificationStatusMessage, 'success');
    } catch (error) {
      this.notificationErrorMessage =
        error instanceof Error && error.message === 'invalid-daily-summary-time'
          ? this.i18n.t('settings.notifications.error.invalidTime')
          : this.i18n.t('settings.notifications.error.save');
      await this.presentToast(this.notificationErrorMessage, 'danger');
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
        ? this.i18n.t('settings.backup.shared', { filename })
        : this.i18n.t('settings.backup.exported', { filename });
      await this.presentToast(this.statusMessage, 'success');
    } catch {
      this.errorMessage = this.i18n.t('settings.backup.error.export');
      await this.presentToast(this.errorMessage, 'danger');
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
      this.errorMessage = this.i18n.t('settings.backup.error.readFile');
      await this.presentToast(this.errorMessage, 'danger');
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
      void this.presentToast(this.errorMessage, 'danger');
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
      this.statusMessage = this.i18n.t('settings.backup.restored', {
        categories: summary.categoriesCount,
        tasks: summary.tasksCount,
      });
      await this.presentToast(this.statusMessage, 'success');
    } catch (error) {
      this.errorMessage = this.describeBackupError(error);
      await this.presentToast(this.errorMessage, 'danger');
    } finally {
      this.isRestoring = false;
    }
  }

  cancelRestore(): void {
    this.clearPendingRestore();
    this.errorMessage = '';
    this.statusMessage = this.i18n.t('settings.backup.cancelled');
    void this.presentToast(this.statusMessage, 'success');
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

  private async presentToast(message: string, tone: 'success' | 'danger' = 'success'): Promise<void> {
    try {
      const toast = await this.toastController.create({
        message,
        duration: 3000,
        position: 'bottom',
        cssClass: ['doneday-toast', tone === 'danger' ? 'doneday-toast-danger' : 'doneday-toast-success'],
        buttons: [{ text: this.i18n.t('common.close'), role: 'cancel' }],
      });
      await toast.present();
    } catch {
      // Keep inline status/error feedback intact if overlay presentation fails.
    }
  }

  private clearPendingRestore(): void {
    this.pendingRestoreRawJson = '';
    this.pendingRestoreSummary = null;
  }

  private describeBackupError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case BACKUP_ERROR_CODE.INVALID_JSON:
        return this.i18n.t('settings.backup.error.invalidJson');
      case BACKUP_ERROR_CODE.UNSUPPORTED_VERSION:
        return this.i18n.t('settings.backup.error.unsupportedVersion');
      case BACKUP_ERROR_CODE.INVALID_CATEGORY_REF:
        return this.i18n.t('settings.backup.error.invalidCategoryRef');
      case BACKUP_ERROR_CODE.DUPLICATE_ID:
        return this.i18n.t('settings.backup.error.duplicateId');
      case BACKUP_ERROR_CODE.DUPLICATE_CATEGORY_NAME:
        return this.i18n.t('settings.backup.error.duplicateCategoryName');
      case BACKUP_ERROR_CODE.INVALID_SCHEMA:
        return this.i18n.t('settings.backup.error.invalidSchema');
      default:
        return this.i18n.t('settings.backup.error.restoreGeneric');
    }
  }
}

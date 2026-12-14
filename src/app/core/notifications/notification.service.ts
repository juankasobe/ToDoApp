import { InjectionToken, Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications, ScheduleOptions } from '@capacitor/local-notifications';

import { Task, isDailySummaryTime, isTaskReminderAt } from '../../tasks/models/task.model';
import { I18nService } from '../i18n/i18n.service';
import { DailySummarySettings } from '../settings/app-settings.service';

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface LocalNotificationsGateway {
  isSupported(): boolean;
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  schedule(options: ScheduleOptions): Promise<unknown>;
  cancel(ids: number[]): Promise<void>;
  cancelAll(): Promise<void>;
}

export const LOCAL_NOTIFICATIONS_GATEWAY = new InjectionToken<LocalNotificationsGateway>(
  'LOCAL_NOTIFICATIONS_GATEWAY',
  {
    providedIn: 'root',
    factory: () => ({
      isSupported: () => Capacitor.isNativePlatform(),
      checkPermissions: () => LocalNotifications.checkPermissions(),
      requestPermissions: () => LocalNotifications.requestPermissions(),
      schedule: (options: ScheduleOptions) => LocalNotifications.schedule(options),
      cancel: async (ids: number[]) => {
        if (ids.length === 0) {
          return;
        }

        await LocalNotifications.cancel({
          notifications: ids.map((id) => ({ id })),
        });
      },
      cancelAll: () => LocalNotifications.cancelAll(),
    }),
  },
);

export const DAILY_SUMMARY_NOTIFICATION_ID = 100001;
const TASK_ID_MIN = 200000;
const TASK_ID_SPAN = 2147000000;

export function taskNotificationId(taskId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < taskId.length; index += 1) {
    hash ^= taskId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return TASK_ID_MIN + ((hash >>> 0) % TASK_ID_SPAN);
}

export function parseReminderDate(reminderAt: string): Date | null {
  if (!isTaskReminderAt(reminderAt)) {
    return null;
  }

  const [datePart, timePart] = reminderAt.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, minutes] = timePart.split(':').map(Number);

  return new Date(year, month - 1, day, hours, minutes, 0, 0);
}

function normalizePermissionState(display: string | undefined): NotificationPermissionState {
  if (display === 'granted' || display === 'denied' || display === 'prompt') {
    return display;
  }

  if (display === 'prompt-with-rationale') {
    return 'prompt';
  }

  return 'denied';
}

function localTodayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly gateway = inject(LOCAL_NOTIFICATIONS_GATEWAY);
  private readonly i18n = inject(I18nService);

  async checkPermissionStatus(): Promise<NotificationPermissionState> {
    if (!this.gateway.isSupported()) {
      return 'unsupported';
    }

    const result = await this.gateway.checkPermissions();
    return normalizePermissionState(result.display);
  }

  async requestPermission(): Promise<NotificationPermissionState> {
    if (!this.gateway.isSupported()) {
      return 'unsupported';
    }

    const result = await this.gateway.requestPermissions();
    return normalizePermissionState(result.display);
  }

  async cancelTaskReminder(taskId: string): Promise<void> {
    if (!this.gateway.isSupported()) {
      return;
    }

    await this.gateway.cancel([taskNotificationId(taskId)]);
  }

  async syncTaskReminder(task: Task, now = new Date()): Promise<void> {
    if (!this.gateway.isSupported()) {
      return;
    }

    const id = taskNotificationId(task.id);
    await this.gateway.cancel([id]);

    if (task.completed || !task.reminderAt) {
      return;
    }

    const scheduleDate = parseReminderDate(task.reminderAt);
    if (!scheduleDate || scheduleDate.getTime() <= now.getTime()) {
      return;
    }

    if ((await this.checkPermissionStatus()) !== 'granted') {
      return;
    }

    await this.gateway.schedule({
      notifications: [
        {
          id,
          title: this.i18n.t('notifications.taskTitle'),
          body: task.title,
          schedule: { at: scheduleDate, allowWhileIdle: true },
          isExactNotification: false,
        },
      ],
    });
  }

  async syncDailySummary(
    settings: DailySummarySettings,
    tasks: readonly Task[],
    today = localTodayIso(),
  ): Promise<void> {
    if (!this.gateway.isSupported()) {
      return;
    }

    await this.gateway.cancel([DAILY_SUMMARY_NOTIFICATION_ID]);

    if (!settings.enabled || !isDailySummaryTime(settings.time)) {
      return;
    }

    if ((await this.checkPermissionStatus()) !== 'granted') {
      return;
    }

    const [hour, minute] = settings.time.split(':').map(Number);
    const openTasks = tasks.filter((task) => !task.completed);
    const todayCount = openTasks.filter((task) => task.dueDate === today).length;
    const overdueCount = openTasks.filter((task) => task.dueDate !== null && task.dueDate < today).length;

    const body = todayCount === 0 && overdueCount === 0
      ? this.i18n.t('notifications.dailyEmpty')
      : this.i18n.t('notifications.dailyCounts', { todayCount, overdueCount });

    await this.gateway.schedule({
      notifications: [
        {
          id: DAILY_SUMMARY_NOTIFICATION_ID,
          title: this.i18n.t('notifications.dailyTitle'),
          body,
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: true,
          },
          isExactNotification: false,
        },
      ],
    });
  }

  async resyncAll(
    tasks: readonly Task[],
    settings: DailySummarySettings,
    now = new Date(),
  ): Promise<void> {
    if (!this.gateway.isSupported()) {
      return;
    }

    await this.gateway.cancelAll();

    for (const task of tasks) {
      await this.syncTaskReminder(task, now);
    }

    await this.syncDailySummary(settings, tasks, localTodayIso(now));
  }
}

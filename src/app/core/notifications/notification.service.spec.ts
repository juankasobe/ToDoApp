import { TestBed } from '@angular/core/testing';

import { Task } from '../../tasks/models/task.model';
import { I18nService } from '../i18n/i18n.service';
import {
  DAILY_SUMMARY_NOTIFICATION_ID,
  LOCAL_NOTIFICATIONS_GATEWAY,
  LocalNotificationsGateway,
  NotificationService,
  parseReminderDate,
  taskNotificationId,
} from './notification.service';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Pay rent',
    completed: false,
    categoryId: null,
    createdAt: '2026-12-14T10:00:00.000Z',
    priority: 'high',
    dueDate: '2026-12-15',
    reminderAt: '2026-12-15T09:00',
    ...overrides,
  };
}

describe('NotificationService', () => {
  let gateway: jasmine.SpyObj<LocalNotificationsGateway>;
  let service: NotificationService;

  beforeEach(() => {
    gateway = jasmine.createSpyObj<LocalNotificationsGateway>('LocalNotificationsGateway', [
      'isSupported',
      'checkPermissions',
      'requestPermissions',
      'schedule',
      'cancel',
      'cancelAll',
    ]);
    gateway.isSupported.and.returnValue(true);
    gateway.checkPermissions.and.resolveTo({ display: 'granted' });
    gateway.requestPermissions.and.resolveTo({ display: 'granted' });
    gateway.schedule.and.resolveTo({});
    gateway.cancel.and.resolveTo();
    gateway.cancelAll.and.resolveTo();

    TestBed.configureTestingModule({
      providers: [
        NotificationService,
        { provide: LOCAL_NOTIFICATIONS_GATEWAY, useValue: gateway },
      ],
    });
    service = TestBed.inject(NotificationService);
  });

  it('generates deterministic positive integer IDs and parses local reminder dates', () => {
    expect(taskNotificationId('task-1')).toBe(taskNotificationId('task-1'));
    expect(taskNotificationId('task-1')).toBeGreaterThanOrEqual(200000);
    expect(taskNotificationId('task-1')).not.toBe(DAILY_SUMMARY_NOTIFICATION_ID);

    const parsed = parseReminderDate('2026-12-15T09:30');
    expect(parsed).toEqual(new Date(2026, 11, 15, 9, 30, 0, 0));
    expect(parseReminderDate('invalid')).toBeNull();
  });

  it('acts as a safe no-op when running on non-native web platforms', async () => {
    gateway.isSupported.and.returnValue(false);

    expect(await service.checkPermissionStatus()).toBe('unsupported');
    expect(await service.requestPermission()).toBe('unsupported');
    await service.syncTaskReminder(makeTask(), new Date(2026, 11, 14, 10, 0));
    await service.cancelTaskReminder('task-1');
    await service.syncDailySummary({ enabled: true, time: '09:00' }, [makeTask()], '2026-12-14');

    expect(gateway.cancel).not.toHaveBeenCalled();
    expect(gateway.schedule).not.toHaveBeenCalled();
  });

  it('schedules a future reminder when granted and cancels existing notifications first', async () => {
    const now = new Date(2026, 11, 14, 10, 0, 0, 0);
    const task = makeTask();

    await service.syncTaskReminder(task, now);

    expect(gateway.cancel).toHaveBeenCalledWith([taskNotificationId('task-1')]);
    expect(gateway.schedule).toHaveBeenCalledWith({
      notifications: [
        {
          id: taskNotificationId('task-1'),
          title: 'DoneDay Reminder',
          body: 'Pay rent',
          schedule: { at: new Date(2026, 11, 15, 9, 0, 0, 0), allowWhileIdle: true },
          isExactNotification: false,
        },
      ],
    });
  });

  it('cancels without scheduling for completed, undated, past reminders, or denied permission', async () => {
    const now = new Date(2026, 11, 15, 10, 0, 0, 0);

    await service.syncTaskReminder(makeTask({ completed: true, reminderAt: '2026-12-20T09:00' }), now);
    await service.syncTaskReminder(makeTask({ reminderAt: null }), now);
    await service.syncTaskReminder(makeTask({ reminderAt: '2026-12-15T09:00' }), now);

    gateway.checkPermissions.and.resolveTo({ display: 'denied' });
    await service.syncTaskReminder(makeTask({ reminderAt: '2026-12-20T09:00' }), now);

    expect(gateway.cancel).toHaveBeenCalledTimes(4);
    expect(gateway.schedule).not.toHaveBeenCalled();
  });

  it('schedules and cancels the daily summary notification using today and overdue counts', async () => {
    const tasks = [
      makeTask({ id: 'overdue', dueDate: '2026-12-13', completed: false }),
      makeTask({ id: 'today-1', dueDate: '2026-12-14', completed: false }),
      makeTask({ id: 'today-done', dueDate: '2026-12-14', completed: true }),
    ];

    await service.syncDailySummary({ enabled: true, time: '08:30' }, tasks, '2026-12-14');

    expect(gateway.cancel).toHaveBeenCalledWith([DAILY_SUMMARY_NOTIFICATION_ID]);
    expect(gateway.schedule).toHaveBeenCalledWith({
      notifications: [
        {
          id: DAILY_SUMMARY_NOTIFICATION_ID,
          title: 'DoneDay Daily Summary',
          body: 'You have 1 due today and 1 overdue.',
          schedule: {
            on: { hour: 8, minute: 30 },
            repeats: true,
            allowWhileIdle: true,
          },
          isExactNotification: false,
        },
      ],
    });

    gateway.schedule.calls.reset();
    await service.syncDailySummary({ enabled: false, time: '08:30' }, tasks, '2026-12-14');
    expect(gateway.cancel).toHaveBeenCalledTimes(2);
    expect(gateway.schedule).not.toHaveBeenCalled();
  });

  it('clears all stale notifications before resyncing restored tasks and daily summary', async () => {
    const now = new Date(2026, 11, 14, 8, 0, 0, 0);
    await service.resyncAll([makeTask()], { enabled: true, time: '09:00' }, now);

    expect(gateway.cancelAll).toHaveBeenCalledBefore(gateway.schedule);
    expect(gateway.schedule).toHaveBeenCalledTimes(2);

    gateway.cancelAll.calls.reset();
    gateway.schedule.calls.reset();
    await service.resyncAll([], { enabled: false, time: '09:00' }, now);
    expect(gateway.cancelAll).toHaveBeenCalledTimes(1);
    expect(gateway.schedule).not.toHaveBeenCalled();
  });

  it('localizes daily summary notification copy in Spanish when app language is es', async () => {
    const i18n = TestBed.inject(I18nService);

    try {
      i18n.setLanguage('es');
      await service.syncDailySummary(
        { enabled: true, time: '08:30' },
        [makeTask({ id: 'today-1', dueDate: '2026-12-14', completed: false })],
        '2026-12-14',
      );

      expect(gateway.schedule).toHaveBeenCalledWith({
        notifications: [
          jasmine.objectContaining({
            id: DAILY_SUMMARY_NOTIFICATION_ID,
            title: 'Resumen diario de DoneDay',
            body: 'Tienes 1 para hoy y 0 vencidas.',
          }),
        ],
      });
    } finally {
      i18n.setLanguage('en');
    }
  });
});

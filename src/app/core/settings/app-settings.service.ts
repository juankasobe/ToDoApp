import { Injectable, inject } from '@angular/core';

import { isDailySummaryTime } from '../../tasks/models/task.model';
import { SQLiteService } from '../storage/sqlite.service';

export const APP_SETTING_KEY = {
  DAILY_SUMMARY_ENABLED: 'daily_summary_enabled',
  DAILY_SUMMARY_TIME: 'daily_summary_time',
} as const;

export const DEFAULT_DAILY_SUMMARY_SETTINGS: DailySummarySettings = {
  enabled: false,
  time: '09:00',
};

export interface DailySummarySettings {
  enabled: boolean;
  time: string;
}

@Injectable({ providedIn: 'root' })
export class AppSettingsService {
  private readonly sqliteService = inject(SQLiteService);

  async getDailySummarySettings(): Promise<DailySummarySettings> {
    const db = await this.sqliteService.getDatabase();
    const result = await db.query(
      'SELECT key, value FROM app_settings WHERE key IN (?, ?)',
      [APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, APP_SETTING_KEY.DAILY_SUMMARY_TIME],
    );

    const map = new Map<string, string>();
    for (const row of result.values ?? []) {
      if (row['key'] !== undefined && row['value'] !== undefined) {
        map.set(String(row['key']), String(row['value']));
      }
    }

    const rawEnabled = map.get(APP_SETTING_KEY.DAILY_SUMMARY_ENABLED);
    const rawTime = map.get(APP_SETTING_KEY.DAILY_SUMMARY_TIME);

    return {
      enabled: rawEnabled === 'true',
      time: isDailySummaryTime(rawTime) ? rawTime : DEFAULT_DAILY_SUMMARY_SETTINGS.time,
    };
  }

  async saveDailySummarySettings(settings: DailySummarySettings): Promise<DailySummarySettings> {
    if (!isDailySummaryTime(settings.time)) {
      throw new Error('invalid-daily-summary-time');
    }

    const normalized: DailySummarySettings = {
      enabled: Boolean(settings.enabled),
      time: settings.time,
    };

    await this.sqliteService.runAtomicBatch([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, String(normalized.enabled)],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_TIME, normalized.time],
      },
    ]);

    return normalized;
  }
}

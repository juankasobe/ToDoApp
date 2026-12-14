import { Injectable, inject } from '@angular/core';

import { isDailySummaryTime } from '../../tasks/models/task.model';
import {
  AiConsentState,
  AiModelId,
  DEFAULT_AI_MODEL,
  isAiModelId,
} from '../ai/ai-provider.port';
import { AppLanguage, isAppLanguage } from '../i18n/translations';
import { SQLiteService } from '../storage/sqlite.service';

export const APP_SETTING_KEY = {
  DAILY_SUMMARY_ENABLED: 'daily_summary_enabled',
  DAILY_SUMMARY_TIME: 'daily_summary_time',
  AI_CONSENT_ENABLED: 'ai_consent_enabled',
  AI_CONSENT_GRANTED_AT: 'ai_consent_granted_at',
  AI_MODEL: 'ai_model',
  APP_LANGUAGE: 'app_language',
} as const;

export const DEFAULT_DAILY_SUMMARY_SETTINGS: DailySummarySettings = {
  enabled: false,
  time: '09:00',
};

export interface DailySummarySettings {
  enabled: boolean;
  time: string;
}

export interface AiSettings {
  consent: AiConsentState;
  model: AiModelId;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  consent: {
    enabled: false,
    grantedAt: null,
  },
  model: DEFAULT_AI_MODEL,
};

@Injectable({ providedIn: 'root' })
export class AppSettingsService {
  private readonly sqliteService = inject(SQLiteService);

  async getDailySummarySettings(): Promise<DailySummarySettings> {
    const map = await this.readSettingMap([
      APP_SETTING_KEY.DAILY_SUMMARY_ENABLED,
      APP_SETTING_KEY.DAILY_SUMMARY_TIME,
    ]);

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

  async getAiSettings(): Promise<AiSettings> {
    const map = await this.readSettingMap([
      APP_SETTING_KEY.AI_CONSENT_ENABLED,
      APP_SETTING_KEY.AI_CONSENT_GRANTED_AT,
      APP_SETTING_KEY.AI_MODEL,
    ]);

    const rawEnabled = map.get(APP_SETTING_KEY.AI_CONSENT_ENABLED) === 'true';
    const rawGrantedAt = map.get(APP_SETTING_KEY.AI_CONSENT_GRANTED_AT)?.trim() ?? '';
    const rawModel = map.get(APP_SETTING_KEY.AI_MODEL);
    const enabled = rawEnabled && rawGrantedAt.length > 0;

    return {
      consent: {
        enabled,
        grantedAt: enabled ? rawGrantedAt : null,
      },
      model: isAiModelId(rawModel) ? rawModel : DEFAULT_AI_MODEL,
    };
  }

  async saveAiSettings(settings: AiSettings): Promise<AiSettings> {
    if (!isAiModelId(settings.model)) {
      throw new Error('invalid-ai-model');
    }

    const enabled = Boolean(settings.consent.enabled);
    const grantedAt = enabled
      ? (settings.consent.grantedAt?.trim() || new Date().toISOString())
      : null;

    const normalized: AiSettings = {
      consent: {
        enabled,
        grantedAt,
      },
      model: settings.model,
    };

    await this.sqliteService.runAtomicBatch([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_CONSENT_ENABLED, String(normalized.consent.enabled)],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_CONSENT_GRANTED_AT, normalized.consent.grantedAt ?? ''],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_MODEL, normalized.model],
      },
    ]);

    return normalized;
  }

  async getAppLanguage(): Promise<AppLanguage | null> {
    const map = await this.readSettingMap([APP_SETTING_KEY.APP_LANGUAGE]);
    const raw = map.get(APP_SETTING_KEY.APP_LANGUAGE);
    return isAppLanguage(raw) ? raw : null;
  }

  async saveAppLanguage(language: AppLanguage): Promise<AppLanguage> {
    if (!isAppLanguage(language)) {
      throw new Error('invalid-app-language');
    }

    await this.sqliteService.runAtomicBatch([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.APP_LANGUAGE, language],
      },
    ]);

    return language;
  }

  private async readSettingMap(keys: readonly string[]): Promise<Map<string, string>> {
    const placeholders = keys.map(() => '?').join(', ');
    const db = await this.sqliteService.getDatabase();
    const result = await db.query(
      `SELECT key, value FROM app_settings WHERE key IN (${placeholders})`,
      [...keys],
    );

    const map = new Map<string, string>();
    for (const row of result.values ?? []) {
      if (row['key'] !== undefined && row['value'] !== undefined) {
        map.set(String(row['key']), String(row['value']));
      }
    }

    return map;
  }
}

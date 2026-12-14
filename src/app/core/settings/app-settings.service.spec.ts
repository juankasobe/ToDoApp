import { TestBed } from '@angular/core/testing';

import { SQLiteService } from '../storage/sqlite.service';
import {
  APP_SETTING_KEY,
  AppSettingsService,
  DEFAULT_AI_SETTINGS,
  DEFAULT_DAILY_SUMMARY_SETTINGS,
} from './app-settings.service';

describe('AppSettingsService', () => {
  let service: AppSettingsService;
  let sqliteService: jasmine.SpyObj<SQLiteService>;
  let querySpy: jasmine.Spy;

  beforeEach(() => {
    querySpy = jasmine.createSpy('query').and.resolveTo({ values: [] });
    sqliteService = jasmine.createSpyObj<SQLiteService>('SQLiteService', ['getDatabase', 'runAtomicBatch']);
    sqliteService.getDatabase.and.resolveTo({ query: querySpy } as never);
    sqliteService.runAtomicBatch.and.resolveTo();

    TestBed.configureTestingModule({
      providers: [
        AppSettingsService,
        { provide: SQLiteService, useValue: sqliteService },
      ],
    });
    service = TestBed.inject(AppSettingsService);
  });

  it('returns default daily summary settings when app_settings has no rows', async () => {
    expect(await service.getDailySummarySettings()).toEqual(DEFAULT_DAILY_SUMMARY_SETTINGS);
  });

  it('reads persisted daily summary settings and falls back cleanly on invalid time', async () => {
    querySpy.and.resolveTo({
      values: [
        { key: APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, value: 'true' },
        { key: APP_SETTING_KEY.DAILY_SUMMARY_TIME, value: '08:45' },
      ],
    });
    expect(await service.getDailySummarySettings()).toEqual({ enabled: true, time: '08:45' });

    querySpy.and.resolveTo({
      values: [
        { key: APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, value: 'false' },
        { key: APP_SETTING_KEY.DAILY_SUMMARY_TIME, value: 'invalid' },
      ],
    });
    expect(await service.getDailySummarySettings()).toEqual({ enabled: false, time: '09:00' });
  });

  it('validates and persists daily summary settings atomically', async () => {
    await expectAsync(service.saveDailySummarySettings({ enabled: true, time: '25:00' }))
      .toBeRejectedWithError('invalid-daily-summary-time');
    expect(sqliteService.runAtomicBatch).not.toHaveBeenCalled();

    const saved = await service.saveDailySummarySettings({ enabled: true, time: '07:30' });
    expect(saved).toEqual({ enabled: true, time: '07:30' });
    expect(sqliteService.runAtomicBatch).toHaveBeenCalledWith([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_ENABLED, 'true'],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.DAILY_SUMMARY_TIME, '07:30'],
      },
    ]);
  });

  it('returns default AI settings when absent and requires consent timestamp', async () => {
    expect(await service.getAiSettings()).toEqual(DEFAULT_AI_SETTINGS);

    querySpy.and.resolveTo({
      values: [
        { key: APP_SETTING_KEY.AI_CONSENT_ENABLED, value: 'true' },
        { key: APP_SETTING_KEY.AI_CONSENT_GRANTED_AT, value: '' },
        { key: APP_SETTING_KEY.AI_MODEL, value: 'unknown-model' },
      ],
    });
    expect(await service.getAiSettings()).toEqual(DEFAULT_AI_SETTINGS);

    querySpy.and.resolveTo({
      values: [
        { key: APP_SETTING_KEY.AI_CONSENT_ENABLED, value: 'true' },
        { key: APP_SETTING_KEY.AI_CONSENT_GRANTED_AT, value: '2026-12-14T18:00:00.000Z' },
        { key: APP_SETTING_KEY.AI_MODEL, value: 'gemini-3.5-flash-lite' },
      ],
    });
    expect(await service.getAiSettings()).toEqual({
      consent: { enabled: true, grantedAt: '2026-12-14T18:00:00.000Z' },
      model: 'gemini-3.5-flash-lite',
    });
  });

  it('validates and persists non-sensitive AI settings atomically', async () => {
    await expectAsync(
      service.saveAiSettings({
        consent: { enabled: true, grantedAt: '2026-12-14T18:00:00.000Z' },
        model: 'deprecated-model' as never,
      }),
    ).toBeRejectedWithError('invalid-ai-model');

    const saved = await service.saveAiSettings({
      consent: { enabled: true, grantedAt: '2026-12-14T18:00:00.000Z' },
      model: 'gemini-4-hydrogen',
    });

    expect(saved).toEqual({
      consent: { enabled: true, grantedAt: '2026-12-14T18:00:00.000Z' },
      model: 'gemini-4-hydrogen',
    });
    expect(sqliteService.runAtomicBatch).toHaveBeenCalledWith([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_CONSENT_ENABLED, 'true'],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_CONSENT_GRANTED_AT, '2026-12-14T18:00:00.000Z'],
      },
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.AI_MODEL, 'gemini-4-hydrogen'],
      },
    ]);

    const disabled = await service.saveAiSettings({
      consent: { enabled: false, grantedAt: '2026-12-14T18:00:00.000Z' },
      model: 'gemini-3.5-flash-lite',
    });
    expect(disabled).toEqual({
      consent: { enabled: false, grantedAt: null },
      model: 'gemini-3.5-flash-lite',
    });
  });

  it('reads, validates, and saves app language preference', async () => {
    expect(await service.getAppLanguage()).toBeNull();

    querySpy.and.resolveTo({
      values: [{ key: APP_SETTING_KEY.APP_LANGUAGE, value: 'es' }],
    });
    expect(await service.getAppLanguage()).toBe('es');

    querySpy.and.resolveTo({
      values: [{ key: APP_SETTING_KEY.APP_LANGUAGE, value: 'fr' }],
    });
    expect(await service.getAppLanguage()).toBeNull();

    await expectAsync(service.saveAppLanguage('fr' as never)).toBeRejectedWithError('invalid-app-language');
    expect(await service.saveAppLanguage('es')).toBe('es');
    expect(sqliteService.runAtomicBatch).toHaveBeenCalledWith([
      {
        statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
        values: [APP_SETTING_KEY.APP_LANGUAGE, 'es'],
      },
    ]);
  });
});

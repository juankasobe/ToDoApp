import { Component, OnInit, inject } from '@angular/core';

import {
  AI_MODELS,
  AI_PROVIDER_ERROR_CODE,
  AiModelId,
  AiProviderPort,
  DEFAULT_AI_MODEL,
} from '../../core/ai/ai-provider.port';
import { SECRET_STORE_KEY, SecretStorePort } from '../../core/ai/secret-store.port';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { AppSettingsService } from '../../core/settings/app-settings.service';

export const AI_MODEL_LABEL_KEYS: Record<AiModelId, TranslationKey> = {
  'gemini-3.8-flash': 'aiSettings.model.flash38',
  'gemini-3.6-flash': 'aiSettings.model.flash36',
  'gemini-3.5-flash-lite': 'aiSettings.model.flashLite',
};

@Component({
  selector: 'app-ai-settings-card',
  templateUrl: './ai-settings-card.component.html',
  styleUrls: ['./ai-settings-card.component.scss'],
  standalone: false,
})
export class AiSettingsCardComponent implements OnInit {
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly secretStore = inject(SecretStorePort);
  private readonly aiProvider = inject(AiProviderPort);
  readonly i18n = inject(I18nService);

  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };
  readonly modelIds = AI_MODELS;

  aiConsentEnabled = false;
  selectedModel: AiModelId = DEFAULT_AI_MODEL;
  hasStoredKey = false;
  isHardwareBacked = false;
  apiKeyInput = '';
  isSavingSettings = false;
  isManagingKey = false;
  isTestingConnection = false;
  statusMessage = '';
  errorMessage = '';

  get keyStatusLabel(): string {
    if (!this.hasStoredKey) {
      return this.i18n.t('aiSettings.keyStatus.notConfigured');
    }

    return this.i18n.t(
      this.isHardwareBacked ? 'aiSettings.keyStatus.keystore' : 'aiSettings.keyStatus.browser',
    );
  }

  getModelLabel(model: AiModelId): string {
    return this.i18n.t(AI_MODEL_LABEL_KEYS[model]);
  }

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  async reload(): Promise<void> {
    try {
      const [settings, hasKey, isHardwareBacked] = await Promise.all([
        this.appSettingsService.getAiSettings(),
        this.secretStore.hasSecret(SECRET_STORE_KEY.AI_API_KEY),
        this.secretStore.isHardwareBacked(),
      ]);

      this.aiConsentEnabled = settings.consent.enabled && Boolean(settings.consent.grantedAt);
      this.selectedModel = settings.model;
      this.hasStoredKey = hasKey;
      this.isHardwareBacked = isHardwareBacked;
    } catch {
      this.errorMessage = this.i18n.t('aiSettings.error.load');
    }
  }

  async saveAiSettings(): Promise<void> {
    if (this.isSavingSettings) {
      return;
    }

    this.isSavingSettings = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      const saved = await this.appSettingsService.saveAiSettings({
        consent: {
          enabled: this.aiConsentEnabled,
          grantedAt: this.aiConsentEnabled ? new Date().toISOString() : null,
        },
        model: this.selectedModel,
      });

      this.aiConsentEnabled = saved.consent.enabled;
      this.selectedModel = saved.model;
      this.statusMessage = saved.consent.enabled
        ? this.i18n.t('aiSettings.status.enabled', { model: this.getModelLabel(saved.model) })
        : this.i18n.t('aiSettings.status.disabled');
    } catch {
      this.errorMessage = this.i18n.t('aiSettings.error.savePreferences');
    } finally {
      this.isSavingSettings = false;
    }
  }

  async saveApiKey(): Promise<void> {
    if (this.isManagingKey || this.isTestingConnection) {
      return;
    }

    const candidate = this.apiKeyInput.trim();
    if (!candidate) {
      this.statusMessage = '';
      this.errorMessage = this.i18n.t('aiSettings.error.emptyKey');
      return;
    }

    this.isManagingKey = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      await this.secretStore.setSecret(SECRET_STORE_KEY.AI_API_KEY, candidate);
      this.apiKeyInput = '';
      this.hasStoredKey = true;
      this.isHardwareBacked = await this.secretStore.isHardwareBacked();
      this.statusMessage = this.i18n.t(
        this.isHardwareBacked ? 'aiSettings.status.keySavedKeystore' : 'aiSettings.status.keySavedBrowser',
      );
    } catch {
      this.errorMessage = this.i18n.t('aiSettings.error.saveKey');
    } finally {
      this.isManagingKey = false;
    }
  }

  async removeApiKey(): Promise<void> {
    if (this.isManagingKey || this.isTestingConnection || !this.hasStoredKey) {
      return;
    }

    this.isManagingKey = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      await this.secretStore.deleteSecret(SECRET_STORE_KEY.AI_API_KEY);
      this.apiKeyInput = '';
      this.hasStoredKey = false;
      this.statusMessage = this.i18n.t('aiSettings.status.keyRemoved');
    } catch {
      this.errorMessage = this.i18n.t('aiSettings.error.removeKey');
    } finally {
      this.isManagingKey = false;
    }
  }

  async testConnection(): Promise<void> {
    if (this.isTestingConnection || this.isManagingKey) {
      return;
    }

    if (!this.hasStoredKey) {
      this.statusMessage = '';
      this.errorMessage = this.i18n.t('aiSettings.error.noKeyForTest');
      return;
    }

    this.isTestingConnection = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      await this.aiProvider.testConnection(this.selectedModel);
      this.statusMessage = this.i18n.t('aiSettings.status.connectionVerified', {
        model: this.getModelLabel(this.selectedModel),
      });
    } catch (error) {
      this.errorMessage = this.describeProviderError(error);
    } finally {
      this.isTestingConnection = false;
    }
  }

  private describeProviderError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';

    switch (code) {
      case AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED:
        return this.i18n.t('aiSettings.error.noKeyForTest');
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return this.i18n.t('aiSettings.error.offline');
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return this.i18n.t('aiSettings.error.invalidKey');
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return this.i18n.t('aiSettings.error.rateLimited');
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return this.i18n.t('aiSettings.error.timeout');
      default:
        return this.i18n.t('aiSettings.error.generic');
    }
  }
}

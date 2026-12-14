import { Component, OnInit, inject } from '@angular/core';

import {
  AI_MODELS,
  AI_PROVIDER_ERROR_CODE,
  AiModelId,
  AiProviderPort,
  DEFAULT_AI_MODEL,
} from '../../core/ai/ai-provider.port';
import { SECRET_STORE_KEY, SecretStorePort } from '../../core/ai/secret-store.port';
import { AppSettingsService } from '../../core/settings/app-settings.service';

export const AI_MODEL_LABELS: Record<AiModelId, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen (Recommended)',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite (Fast)',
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

  readonly selectPopoverOptions = {
    cssClass: 'doneday-select-popover',
  };
  readonly modelOptions = AI_MODELS.map((id) => ({
    id,
    label: AI_MODEL_LABELS[id],
  }));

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
      return 'Not configured';
    }

    return this.isHardwareBacked
      ? 'Stored in Android Keystore'
      : 'Stored in browser (not hardware-backed)';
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
      this.errorMessage = 'Could not load AI settings.';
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
        ? `AI assistant enabled (${AI_MODEL_LABELS[saved.model]}).`
        : 'AI assistant disabled.';
    } catch {
      this.errorMessage = 'Could not save AI preferences.';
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
      this.errorMessage = 'Enter your Gemini API key before saving.';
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
      this.statusMessage = this.isHardwareBacked
        ? 'Gemini API key saved in Android Keystore.'
        : 'Gemini API key saved in browser storage (not hardware-backed).';
    } catch {
      this.errorMessage = 'Could not save API key.';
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
      this.statusMessage = 'Gemini API key removed from secure storage.';
    } catch {
      this.errorMessage = 'Could not remove API key.';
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
      this.errorMessage = 'Save a Gemini API key before testing the connection.';
      return;
    }

    this.isTestingConnection = true;
    this.statusMessage = '';
    this.errorMessage = '';

    try {
      await this.aiProvider.testConnection(this.selectedModel);
      this.statusMessage = `Connection verified with ${AI_MODEL_LABELS[this.selectedModel]}.`;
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
        return 'Save a Gemini API key before testing the connection.';
      case AI_PROVIDER_ERROR_CODE.OFFLINE:
        return 'Device is offline. Connect to the internet to test Gemini.';
      case AI_PROVIDER_ERROR_CODE.INVALID_API_KEY:
        return 'Gemini rejected this API key. Check the key in Google AI Studio.';
      case AI_PROVIDER_ERROR_CODE.RATE_LIMITED:
        return 'Gemini rate limit reached. Try again in a moment.';
      case AI_PROVIDER_ERROR_CODE.TIMEOUT:
        return 'Connection to Gemini timed out. Try again.';
      default:
        return 'Could not connect to Gemini. Check your network and API key.';
    }
  }
}

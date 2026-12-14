import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { AI_PROVIDER_ERROR_CODE, AiProviderPort } from '../../core/ai/ai-provider.port';
import { SECRET_STORE_KEY, SecretStorePort } from '../../core/ai/secret-store.port';
import { AppSettingsService } from '../../core/settings/app-settings.service';
import { AiSettingsCardComponent } from './ai-settings-card.component';

describe('AiSettingsCardComponent', () => {
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let secretStore: jasmine.SpyObj<SecretStorePort>;
  let aiProvider: jasmine.SpyObj<AiProviderPort>;

  beforeEach(() => {
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', [
      'getAiSettings',
      'saveAiSettings',
    ]);
    secretStore = jasmine.createSpyObj<SecretStorePort>('SecretStorePort', [
      'setSecret',
      'getSecret',
      'deleteSecret',
      'hasSecret',
      'isHardwareBacked',
    ]);
    aiProvider = jasmine.createSpyObj<AiProviderPort>('AiProviderPort', ['testConnection']);

    appSettingsService.getAiSettings.and.resolveTo({
      consent: { enabled: false, grantedAt: null },
      model: 'gemini-4-hydrogen',
    });
    appSettingsService.saveAiSettings.and.callFake(async (settings) => settings);
    secretStore.hasSecret.and.resolveTo(false);
    secretStore.isHardwareBacked.and.resolveTo(true);
    secretStore.setSecret.and.resolveTo();
    secretStore.deleteSecret.and.resolveTo();
    aiProvider.testConnection.and.resolveTo();

    TestBed.configureTestingModule({
      declarations: [AiSettingsCardComponent],
      imports: [FormsModule, IonicModule.forRoot()],
      providers: [
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: SecretStorePort, useValue: secretStore },
        { provide: AiProviderPort, useValue: aiProvider },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
  });

  it('loads status without ever calling getSecret or displaying plaintext keys', async () => {
    secretStore.hasSecret.and.resolveTo(true);
    secretStore.isHardwareBacked.and.resolveTo(true);

    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();
    fixture.detectChanges();

    expect(secretStore.getSecret).not.toHaveBeenCalled();
    expect(component.apiKeyInput).toBe('');
    expect(component.keyStatusLabel).toBe('Stored in Android Keystore');
    expect(fixture.nativeElement.textContent).toContain('Stored in Android Keystore');
  });

  it('saves opt-in consent and selected model cleanly', async () => {
    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();

    component.aiConsentEnabled = true;
    component.selectedModel = 'gemini-3.5-flash-lite';
    await component.saveAiSettings();

    expect(appSettingsService.saveAiSettings).toHaveBeenCalledWith({
      consent: { enabled: true, grantedAt: jasmine.any(String) },
      model: 'gemini-3.5-flash-lite',
    });
    expect(component.statusMessage).toContain('AI assistant enabled');
  });

  it('stores API key via SecretStorePort, clears the input buffer immediately, and warns on non-hardware web fallback', async () => {
    secretStore.isHardwareBacked.and.resolveTo(false);
    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();

    component.apiKeyInput = '  AIzaTestSecretKeyValue12345  ';
    await component.saveApiKey();
    fixture.detectChanges();

    expect(secretStore.setSecret).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY, 'AIzaTestSecretKeyValue12345');
    expect(component.apiKeyInput).toBe('');
    expect(component.hasStoredKey).toBeTrue();
    expect(component.keyStatusLabel).toBe('Stored in browser (not hardware-backed)');
    expect(fixture.nativeElement.textContent).toContain('not hardware-backed');
  });

  it('tests connection safely and removes stored keys', async () => {
    secretStore.hasSecret.and.resolveTo(true);
    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();

    await component.testConnection();
    expect(aiProvider.testConnection).toHaveBeenCalledWith('gemini-4-hydrogen');
    expect(component.statusMessage).toContain('Connection verified');

    aiProvider.testConnection.and.rejectWith(new Error(AI_PROVIDER_ERROR_CODE.INVALID_API_KEY));
    await component.testConnection();
    expect(component.errorMessage).toContain('Gemini rejected this API key');

    await component.removeApiKey();
    expect(secretStore.deleteSecret).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY);
    expect(component.hasStoredKey).toBeFalse();
  });
});

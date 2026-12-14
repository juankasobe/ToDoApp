import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { IonicModule, ToastController } from '@ionic/angular';

import { AI_PROVIDER_ERROR_CODE, AiProviderPort } from '../../core/ai/ai-provider.port';
import { SECRET_STORE_KEY, SecretStorePort } from '../../core/ai/secret-store.port';
import { AppSettingsService } from '../../core/settings/app-settings.service';
import { AiSettingsCardComponent } from './ai-settings-card.component';

describe('AiSettingsCardComponent', () => {
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let secretStore: jasmine.SpyObj<SecretStorePort>;
  let aiProvider: jasmine.SpyObj<AiProviderPort>;
  let toastController: jasmine.SpyObj<ToastController>;
  let toastElement: jasmine.SpyObj<HTMLIonToastElement>;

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
    toastElement = jasmine.createSpyObj<HTMLIonToastElement>('HTMLIonToastElement', ['present']);
    toastElement.present.and.resolveTo();
    toastController = jasmine.createSpyObj<ToastController>('ToastController', ['create']);
    toastController.create.and.resolveTo(toastElement);

    appSettingsService.getAiSettings.and.resolveTo({
      consent: { enabled: false, grantedAt: null },
      model: 'gemini-3.8-flash',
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
        { provide: ToastController, useValue: toastController },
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

  it('saves opt-in consent and selected model cleanly with inline and toast feedback', async () => {
    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();

    component.aiConsentEnabled = true;
    component.selectedModel = 'gemini-3.5-flash-lite';
    await component.saveAiSettings();
    fixture.detectChanges();

    expect(appSettingsService.saveAiSettings).toHaveBeenCalledWith({
      consent: { enabled: true, grantedAt: jasmine.any(String) },
      model: 'gemini-3.5-flash-lite',
    });
    expect(component.feedbackSection).toBe('preferences');
    expect(component.statusMessage).toContain('AI assistant enabled');
    expect(fixture.nativeElement.querySelector('#ai-preferences-feedback')?.textContent).toContain('AI assistant enabled');
    expect(fixture.nativeElement.querySelector('#ai-key-feedback')).toBeNull();
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: component.statusMessage,
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
    expect(toastElement.present).toHaveBeenCalled();

    appSettingsService.saveAiSettings.and.rejectWith(new Error('save-failed'));
    await component.saveAiSettings();
    fixture.detectChanges();

    expect(component.errorMessage).toBe('Could not save AI preferences.');
    expect(fixture.nativeElement.querySelector('#ai-preferences-feedback')?.textContent).toContain('Could not save AI preferences.');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Could not save AI preferences.',
      cssClass: ['doneday-toast', 'doneday-toast-danger'],
    }));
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
    expect(component.feedbackSection).toBe('key');
    expect(fixture.nativeElement.querySelector('#ai-key-feedback')?.textContent).toContain('browser storage');
    expect(component.keyStatusLabel).toBe('Stored in browser (not hardware-backed)');
    expect(fixture.nativeElement.textContent).toContain('not hardware-backed');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: component.statusMessage,
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
  });

  it('tests connection safely and removes stored keys', async () => {
    secretStore.hasSecret.and.resolveTo(true);
    const fixture = TestBed.createComponent(AiSettingsCardComponent);
    const component = fixture.componentInstance;
    await component.reload();

    await component.testConnection();
    fixture.detectChanges();
    expect(aiProvider.testConnection).toHaveBeenCalledWith('gemini-3.8-flash');
    expect(component.statusMessage).toContain('Connection verified');
    expect(fixture.nativeElement.querySelector('#ai-key-feedback')?.textContent).toContain('Connection verified');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: component.statusMessage,
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));

    aiProvider.testConnection.and.rejectWith(new Error(AI_PROVIDER_ERROR_CODE.INVALID_API_KEY));
    await component.testConnection();
    expect(component.errorMessage).toContain('Gemini rejected this API key');
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: component.errorMessage,
      cssClass: ['doneday-toast', 'doneday-toast-danger'],
    }));

    await component.removeApiKey();
    expect(secretStore.deleteSecret).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY);
    expect(component.hasStoredKey).toBeFalse();
    expect(toastController.create).toHaveBeenCalledWith(jasmine.objectContaining({
      message: component.statusMessage,
      cssClass: ['doneday-toast', 'doneday-toast-success'],
    }));
  });
});

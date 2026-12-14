import { Injectable, InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { BehaviorSubject } from 'rxjs';

import {
  AppLanguage,
  DEFAULT_APP_LANGUAGE,
  TRANSLATIONS,
  TranslationKey,
} from './translations';

export const DEVICE_LANGUAGE_DETECTOR = new InjectionToken<() => AppLanguage>(
  'DEVICE_LANGUAGE_DETECTOR',
  {
    providedIn: 'root',
    factory: () => () => {
      if (!Capacitor.isNativePlatform() || typeof navigator === 'undefined') {
        return DEFAULT_APP_LANGUAGE;
      }

      return navigator.language?.toLowerCase().startsWith('es') ? 'es' : DEFAULT_APP_LANGUAGE;
    },
  },
);

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly detectDeviceLanguage = inject(DEVICE_LANGUAGE_DETECTOR);
  private readonly languageSubject = new BehaviorSubject<AppLanguage>(DEFAULT_APP_LANGUAGE);

  readonly language$ = this.languageSubject.asObservable();

  get language(): AppLanguage {
    return this.languageSubject.value;
  }

  detectInitialLanguage(): AppLanguage {
    return this.detectDeviceLanguage();
  }

  setLanguage(language: AppLanguage): void {
    if (this.languageSubject.value !== language) {
      this.languageSubject.next(language);
    }

    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  }

  t(key: TranslationKey, params?: Record<string, string | number>): string {
    const dictionary = TRANSLATIONS[this.languageSubject.value] ?? TRANSLATIONS[DEFAULT_APP_LANGUAGE];
    let text = dictionary[key] ?? TRANSLATIONS[DEFAULT_APP_LANGUAGE][key] ?? key;

    if (params) {
      for (const [paramKey, paramValue] of Object.entries(params)) {
        text = text.split(`{{${paramKey}}}`).join(String(paramValue));
      }
    }

    return text;
  }
}

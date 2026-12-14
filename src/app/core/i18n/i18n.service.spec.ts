import { TestBed } from '@angular/core/testing';

import { DEVICE_LANGUAGE_DETECTOR, I18nService } from './i18n.service';
import { TRANSLATIONS, TranslationKey } from './translations';

describe('I18nService', () => {
  it('defaults to English, interpolates parameters, and switches cleanly to Spanish', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: DEVICE_LANGUAGE_DETECTOR, useValue: () => 'en' }],
    });

    const service = TestBed.inject(I18nService);
    expect(service.language).toBe('en');
    expect(service.t('tasks.visibleProgress', { completed: 2, total: 5 })).toBe('Visible progress: 2 of 5 completed');

    service.setLanguage('es');

    expect(service.language).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(service.t('menu.settings')).toBe('Configuración');
    expect(service.t('tasks.visibleProgress', { completed: 2, total: 5 })).toBe(
      'Progreso visible: 2 de 5 completadas',
    );
    expect(service.detectInitialLanguage()).toBe('en');

    service.setLanguage('en');
  });

  it('keeps identical translation keys across English and Spanish dictionaries', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort() as TranslationKey[];
    const esKeys = Object.keys(TRANSLATIONS.es).sort() as TranslationKey[];

    expect(esKeys).toEqual(enKeys);
    for (const key of esKeys) {
      expect(TRANSLATIONS.es[key].trim().length).toBeGreaterThan(0);
    }
  });
});

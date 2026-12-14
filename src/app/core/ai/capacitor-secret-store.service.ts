import { inject, Injectable, InjectionToken } from '@angular/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';

import { SecretStoreKey, SecretStorePort } from './secret-store.port';

export interface SecureStorageAdapter {
  setItem(key: string, value: string): Promise<void>;
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
}

export const SECURE_STORAGE_ADAPTER = new InjectionToken<SecureStorageAdapter>('SECURE_STORAGE_ADAPTER', {
  providedIn: 'root',
  factory: () => ({
    setItem: (key, value) => SecureStorage.setItem(key, value),
    getItem: (key) => SecureStorage.getItem(key),
    removeItem: (key) => SecureStorage.removeItem(key),
  }),
});

export const NATIVE_PLATFORM_CHECKER = new InjectionToken<() => boolean>('NATIVE_PLATFORM_CHECKER', {
  providedIn: 'root',
  factory: () => () => Capacitor.isNativePlatform(),
});

/**
 * Capacitor-backed BYOK secret store.
 * Uses Android Keystore AES-GCM + private SharedPreferences on native Android,
 * and explicitly reports non-hardware-backed status on web runtimes.
 */
@Injectable({ providedIn: 'root' })
export class CapacitorSecretStoreService extends SecretStorePort {
  private readonly storage = inject(SECURE_STORAGE_ADAPTER);
  private readonly isNativePlatform = inject(NATIVE_PLATFORM_CHECKER);

  async setSecret(key: SecretStoreKey, value: string): Promise<void> {
    const trimmed = value.trim();
    if (!trimmed) {
      throw new Error('empty-secret');
    }

    await this.storage.setItem(key, trimmed);
  }

  async getSecret(key: SecretStoreKey): Promise<string | null> {
    const raw = await this.storage.getItem(key);
    if (typeof raw !== 'string') {
      return null;
    }

    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  async deleteSecret(key: SecretStoreKey): Promise<void> {
    await this.storage.removeItem(key);
  }

  async hasSecret(key: SecretStoreKey): Promise<boolean> {
    const value = await this.getSecret(key);
    return value !== null;
  }

  async isHardwareBacked(): Promise<boolean> {
    return this.isNativePlatform();
  }
}

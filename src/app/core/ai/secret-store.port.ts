export const SECRET_STORE_KEY = {
  AI_API_KEY: 'doneday.ai.api_key',
} as const;

export type SecretStoreKey = typeof SECRET_STORE_KEY[keyof typeof SECRET_STORE_KEY];

/**
 * Hardware-backed secret storage contract for BYOK credentials.
 * Implementations MUST persist secrets only in Android Keystore / OS secure storage
 * and MUST NEVER mirror secrets into SQLite, app_settings, or JSON backups.
 */
export abstract class SecretStorePort {
  abstract setSecret(key: SecretStoreKey, value: string): Promise<void>;
  abstract getSecret(key: SecretStoreKey): Promise<string | null>;
  abstract deleteSecret(key: SecretStoreKey): Promise<void>;
  abstract hasSecret(key: SecretStoreKey): Promise<boolean>;
  abstract isHardwareBacked(): Promise<boolean>;
}

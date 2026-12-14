import { TestBed } from '@angular/core/testing';

import {
  CapacitorSecretStoreService,
  NATIVE_PLATFORM_CHECKER,
  SECURE_STORAGE_ADAPTER,
  SecureStorageAdapter,
} from './capacitor-secret-store.service';
import { SECRET_STORE_KEY } from './secret-store.port';

describe('CapacitorSecretStoreService', () => {
  let service: CapacitorSecretStoreService;
  let storeMap: Map<string, string>;
  let adapter: jasmine.SpyObj<SecureStorageAdapter>;
  let nativeFlag: boolean;

  beforeEach(() => {
    storeMap = new Map<string, string>();
    nativeFlag = true;
    adapter = jasmine.createSpyObj<SecureStorageAdapter>('SecureStorageAdapter', [
      'setItem',
      'getItem',
      'removeItem',
    ]);
    adapter.setItem.and.callFake(async (key, value) => {
      storeMap.set(key, value);
    });
    adapter.getItem.and.callFake(async (key) => storeMap.get(key) ?? null);
    adapter.removeItem.and.callFake(async (key) => {
      storeMap.delete(key);
    });

    TestBed.configureTestingModule({
      providers: [
        CapacitorSecretStoreService,
        { provide: SECURE_STORAGE_ADAPTER, useValue: adapter },
        { provide: NATIVE_PLATFORM_CHECKER, useValue: () => nativeFlag },
      ],
    });

    service = TestBed.inject(CapacitorSecretStoreService);
  });

  it('stores, reads, checks, and removes trimmed secrets', async () => {
    expect(await service.hasSecret(SECRET_STORE_KEY.AI_API_KEY)).toBeFalse();
    expect(await service.getSecret(SECRET_STORE_KEY.AI_API_KEY)).toBeNull();

    await service.setSecret(SECRET_STORE_KEY.AI_API_KEY, '  test-gemini-secret  ');

    expect(adapter.setItem).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY, 'test-gemini-secret');
    expect(await service.hasSecret(SECRET_STORE_KEY.AI_API_KEY)).toBeTrue();
    expect(await service.getSecret(SECRET_STORE_KEY.AI_API_KEY)).toBe('test-gemini-secret');

    await service.deleteSecret(SECRET_STORE_KEY.AI_API_KEY);

    expect(adapter.removeItem).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY);
    expect(await service.hasSecret(SECRET_STORE_KEY.AI_API_KEY)).toBeFalse();
    expect(await service.getSecret(SECRET_STORE_KEY.AI_API_KEY)).toBeNull();
  });

  it('rejects empty or whitespace-only secrets without calling underlying storage', async () => {
    await expectAsync(service.setSecret(SECRET_STORE_KEY.AI_API_KEY, '   ')).toBeRejectedWithError('empty-secret');
    expect(adapter.setItem).not.toHaveBeenCalled();
  });

  it('reports hardware-backed status only on native runtimes', async () => {
    nativeFlag = true;
    expect(await service.isHardwareBacked()).toBeTrue();

    nativeFlag = false;
    expect(await service.isHardwareBacked()).toBeFalse();
  });
});

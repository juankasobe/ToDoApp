import { TestBed } from '@angular/core/testing';

import {
  BACKUP_FILE_GATEWAY,
  BackupFileGateway,
  BackupFileService,
} from './backup-file.service';

describe('BackupFileService', () => {
  let gateway: jasmine.SpyObj<BackupFileGateway>;
  let service: BackupFileService;

  beforeEach(() => {
    gateway = jasmine.createSpyObj<BackupFileGateway>('BackupFileGateway', [
      'isNativePlatform',
      'writeAndShareNative',
      'downloadWeb',
    ]);
    gateway.writeAndShareNative.and.resolveTo();

    TestBed.configureTestingModule({
      providers: [
        BackupFileService,
        { provide: BACKUP_FILE_GATEWAY, useValue: gateway },
      ],
    });
    service = TestBed.inject(BackupFileService);
  });

  it('writes and shares the backup file on native platforms', async () => {
    gateway.isNativePlatform.and.returnValue(true);

    const mode = await service.exportJsonFile('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');

    expect(mode).toBe('shared');
    expect(gateway.writeAndShareNative).toHaveBeenCalledWith('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');
    expect(gateway.downloadWeb).not.toHaveBeenCalled();
  });

  it('propagates native export failures without reporting success', async () => {
    gateway.isNativePlatform.and.returnValue(true);
    gateway.writeAndShareNative.and.rejectWith(new Error('share-cancelled'));

    await expectAsync(service.exportJsonFile('doneday-backup.json', '{}')).toBeRejectedWithError('share-cancelled');
  });

  it('triggers a web download on non-native platforms', async () => {
    gateway.isNativePlatform.and.returnValue(false);

    const mode = await service.exportJsonFile('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');

    expect(mode).toBe('downloaded');
    expect(gateway.downloadWeb).toHaveBeenCalledWith('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');
    expect(gateway.writeAndShareNative).not.toHaveBeenCalled();
  });
});

import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';

import { BACKUP_ERROR_CODE } from '../../core/backup/backup.model';
import { BackupService } from '../../core/backup/backup.service';
import { SettingsPage } from './settings.page';

describe('SettingsPage', () => {
  let backupService: jasmine.SpyObj<BackupService>;

  beforeEach(() => {
    backupService = jasmine.createSpyObj<BackupService>('BackupService', [
      'exportBackupJson',
      'parseBackup',
      'restoreFromJson',
    ]);

    TestBed.configureTestingModule({
      declarations: [SettingsPage],
      imports: [IonicModule.forRoot()],
      providers: [{ provide: BackupService, useValue: backupService }],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });
  });

  it('exports backup JSON with a dated filename and shows status feedback', async () => {
    backupService.exportBackupJson.and.resolveTo('{"schemaVersion":1}');
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const downloadSpy = spyOn(
      page as unknown as { downloadBackupFile: (filename: string, content: string) => void },
      'downloadBackupFile',
    );
    spyOn(page as unknown as { formatLocalDate: () => string }, 'formatLocalDate').and.returnValue('2026-12-14');

    await page.exportBackup();
    fixture.detectChanges();

    expect(downloadSpy).toHaveBeenCalledWith('doneday-backup-2026-12-14.json', '{"schemaVersion":1}');
    expect(page.errorMessage).toBe('');
    expect(page.statusMessage).toContain('doneday-backup-2026-12-14.json');
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('doneday-backup-2026-12-14.json');
  });

  it('shows an accessible alert if exporting backup fails', async () => {
    backupService.exportBackupJson.and.rejectWith(new Error('sqlite-failed'));
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    await page.exportBackup();
    fixture.detectChanges();

    expect(page.statusMessage).toBe('');
    expect(page.errorMessage).toContain('Could not export backup');
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not export backup');
  });

  it('shows an error without entering confirmation state when backup JSON is invalid', () => {
    backupService.parseBackup.and.throwError(BACKUP_ERROR_CODE.INVALID_JSON);
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{bad');
    fixture.detectChanges();

    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.errorMessage).toContain('Invalid JSON file');
    expect(fixture.nativeElement.querySelector('.settings-confirm')).toBeNull();
  });

  it('requires explicit confirmation before restoring a valid backup and leaves DB untouched on cancel', () => {
    backupService.parseBackup.and.returnValue({
      schemaVersion: 1,
      app: 'DoneDay',
      exportedAt: '2026-12-14T10:00:00.000Z',
      categories: [{ id: 'c1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' }],
      tasks: [
        {
          id: 't1',
          title: 'Report',
          completed: false,
          categoryId: 'c1',
          createdAt: '2026-12-14T09:00:00.000Z',
          priority: 'high',
          dueDate: '2026-12-15',
        },
      ],
      preferences: {},
    });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{"schemaVersion":1}');
    fixture.detectChanges();

    expect(backupService.restoreFromJson).not.toHaveBeenCalled();
    expect(page.pendingRestoreSummary).toEqual({
      categoriesCount: 1,
      tasksCount: 1,
      exportedAt: '2026-12-14T10:00:00.000Z',
    });
    expect(fixture.nativeElement.querySelector('.settings-confirm').textContent).toContain('1 categories and 1 tasks');

    page.cancelRestore();
    fixture.detectChanges();

    expect(backupService.restoreFromJson).not.toHaveBeenCalled();
    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.statusMessage).toContain('Restore cancelled');
  });

  it('restores backup atomically when confirmed and clears pending confirmation', async () => {
    backupService.parseBackup.and.returnValue({
      schemaVersion: 1,
      app: 'DoneDay',
      exportedAt: '2026-12-14T10:00:00.000Z',
      categories: [{ id: 'c1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' }],
      tasks: [],
      preferences: {},
    });
    backupService.restoreFromJson.and.resolveTo({ categoriesCount: 1, tasksCount: 0 });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;

    page.prepareRestoreFromJson('{"schemaVersion":1}');
    await page.confirmRestore();
    fixture.detectChanges();

    expect(backupService.restoreFromJson).toHaveBeenCalledWith('{"schemaVersion":1}');
    expect(page.pendingRestoreSummary).toBeNull();
    expect(page.errorMessage).toBe('');
    expect(page.statusMessage).toBe('Restored 1 categories and 0 tasks.');
  });
});

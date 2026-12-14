import { InjectionToken, Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type BackupExportMode = 'shared' | 'downloaded';

export interface BackupFileGateway {
  isNativePlatform(): boolean;
  writeAndShareNative(filename: string, content: string): Promise<void>;
  downloadWeb(filename: string, content: string): void;
}

export const BACKUP_FILE_GATEWAY = new InjectionToken<BackupFileGateway>(
  'BACKUP_FILE_GATEWAY',
  {
    providedIn: 'root',
    factory: () => ({
      isNativePlatform: () => Capacitor.isNativePlatform(),
      writeAndShareNative: async (filename: string, content: string) => {
        const writeResult = await Filesystem.writeFile({
          path: filename,
          data: content,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        const uri = writeResult.uri
          || (await Filesystem.getUri({ path: filename, directory: Directory.Cache })).uri;

        await Share.share({
          title: 'DoneDay Backup',
          text: 'DoneDay JSON backup',
          files: [uri],
          dialogTitle: 'Save or share DoneDay backup',
        });
      },
      downloadWeb: (filename: string, content: string) => {
        const blob = new Blob([content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
    }),
  },
);

@Injectable({ providedIn: 'root' })
export class BackupFileService {
  private readonly gateway = inject(BACKUP_FILE_GATEWAY);

  async exportJsonFile(filename: string, content: string): Promise<BackupExportMode> {
    if (this.gateway.isNativePlatform()) {
      await this.gateway.writeAndShareNative(filename, content);
      return 'shared';
    }

    this.gateway.downloadWeb(filename, content);
    return 'downloaded';
  }
}

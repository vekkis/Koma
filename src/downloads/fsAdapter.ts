import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { t } from '@/i18n';

export interface DownloadFsAdapter {
  isSupported(): boolean;
  ensureBookDir(bookId: string): Promise<string>;
  getBookFileUri(bookId: string, filename: string): string;
  fileExistsWithSize(uri: string): Promise<number>;
  downloadFile(
    url: string,
    destUri: string,
    headers: Record<string, string>,
    signal?: AbortSignal
  ): Promise<number>;
  writeJson(uri: string, data: unknown): Promise<void>;
  deleteBookDir(bookId: string): Promise<void>;
}

const DOWNLOADS_DIR_NAME = 'sivu-downloads';

function sanitizeSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function getDownloadsRoot(): Directory {
  return new Directory(Paths.document, DOWNLOADS_DIR_NAME);
}

function getBookDir(bookId: string): Directory {
  return new Directory(getDownloadsRoot(), sanitizeSegment(bookId));
}

export const expoDownloadFsAdapter: DownloadFsAdapter = {
  isSupported: () => Platform.OS !== 'web',

  async ensureBookDir(bookId: string): Promise<string> {
    const dir = getBookDir(bookId);
    dir.create({ intermediates: true, idempotent: true });
    return dir.uri;
  },

  getBookFileUri(bookId: string, filename: string): string {
    const file = new File(getBookDir(bookId), sanitizeSegment(filename));
    return file.uri;
  },

  async fileExistsWithSize(uri: string): Promise<number> {
    try {
      const file = new File(uri);
      if (!file.exists) return 0;
      return typeof file.size === 'number' && file.size > 0 ? file.size : 0;
    } catch {
      return 0;
    }
  },

  async downloadFile(
    url: string,
    destUri: string,
    headers: Record<string, string>,
    signal?: AbortSignal
  ): Promise<number> {
    const tempFile = new File(`${destUri}.part`);
    const destFile = new File(destUri);
    try {
      const downloaded = await File.downloadFileAsync(url, tempFile, {
        headers,
        idempotent: true,
        signal,
      });
      const size =
        typeof downloaded.size === 'number' && downloaded.size > 0
          ? downloaded.size
          : 0;
      if (size <= 0) {
        throw new Error(t('downloadError.emptyFile'));
      }
      if (destFile.exists) {
        destFile.delete();
      }
      await tempFile.move(destFile);
      return size;
    } catch (err) {
      try {
        if (tempFile.exists) {
          tempFile.delete();
        }
      } catch {
        // Ignore cleanup errors
      }
      throw err;
    }
  },

  async writeJson(uri: string, data: unknown): Promise<void> {
    const file = new File(uri);
    file.create({ intermediates: true, overwrite: true });
    await file.write(JSON.stringify(data));
  },

  async deleteBookDir(bookId: string): Promise<void> {
    try {
      const dir = getBookDir(bookId);
      if (dir.exists) {
        dir.delete();
      }
    } catch {
      // Ignore if directory already missing
    }
  },
};

import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto, PageDto } from '@/api/types';
import {
  DownloadManager,
  type DownloadStorageAdapter,
  formatDownloadError,
} from '@/downloads/downloadManager';
import type { DownloadFsAdapter } from '@/downloads/fsAdapter';
import {
  formatBytes,
  isBookFullyDownloaded,
  resolveBookCoverSource,
  resolvePageImageSource,
  resolvePageThumbnailSource,
} from '@/downloads/localFirst';

function makeBook(id = 'book-1'): BookDto {
  return {
    id,
    seriesId: 'series-1',
    seriesTitle: 'Bleach',
    libraryId: 'lib-1',
    name: 'Bleach v01',
    url: '/manga/bleach-01.cbz',
    number: 1,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 3000,
    size: '3 KB',
    media: {
      status: 'READY',
      mediaType: 'application/x-cbz',
      pagesCount: 3,
      comment: '',
    },
    metadata: {
      title: 'Bleach v01',
      summary: '',
      number: '1',
      numberSort: 1,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: null,
  };
}

const samplePages: PageDto[] = [
  { number: 1, fileName: '001.jpg', mediaType: 'image/jpeg', width: 1000, height: 1500 },
  { number: 2, fileName: '002.jpg', mediaType: 'image/jpeg', width: 1000, height: 1500 },
  { number: 3, fileName: '003.jpg', mediaType: 'image/jpeg', width: 1000, height: 1500 },
];

function createMemoryStorage(): DownloadStorageAdapter {
  const data: Record<string, string> = {};
  return {
    getItem: async (k) => data[k] ?? null,
    setItem: async (k, v) => {
      data[k] = v;
    },
  };
}

function createFakeFs(): DownloadFsAdapter & {
  files: Map<string, number>;
  downloadedUrls: string[];
  deletedBooks: string[];
} {
  const files = new Map<string, number>();
  const downloadedUrls: string[] = [];
  const deletedBooks: string[] = [];

  return {
    files,
    downloadedUrls,
    deletedBooks,
    isSupported: () => true,
    ensureBookDir: async (bookId) => `file:///docs/sivu-downloads/${bookId}`,
    getBookFileUri: (bookId, filename) =>
      `file:///docs/sivu-downloads/${bookId}/${filename}`,
    fileExistsWithSize: async (uri) => files.get(uri) ?? 0,
    downloadFile: async (url, destUri) => {
      downloadedUrls.push(url);
      const size = 1024;
      files.set(destUri, size);
      return size;
    },
    writeJson: async (uri, data) => {
      files.set(uri, JSON.stringify(data).length);
    },
    deleteBookDir: async (bookId) => {
      deletedBooks.push(bookId);
      const prefix = `file:///docs/sivu-downloads/${bookId}/`;
      for (const key of Array.from(files.keys())) {
        if (key.startsWith(prefix)) {
          files.delete(key);
        }
      }
    },
  };
}

function createMockClient(): KomgaClient {
  return {
    getAuthHeaders: () => ({ 'X-API-Key': 'secret' }),
    getBookPages: jest.fn(async () => samplePages),
    getBookThumbnail: (id: string) => ({
      uri: `https://komga.local/api/v1/books/${id}/thumbnail`,
      headers: { 'X-API-Key': 'secret' },
    }),
    getBookPageImage: (id: string, p: number) => ({
      uri: `https://komga.local/api/v1/books/${id}/pages/${p}`,
      headers: { 'X-API-Key': 'secret' },
    }),
    getBookPageThumbnail: (id: string, p: number) => ({
      uri: `https://komga.local/api/v1/books/${id}/pages/${p}/thumbnail`,
      headers: { 'X-API-Key': 'secret' },
    }),
  } as unknown as KomgaClient;
}

async function waitForStatus(
  manager: DownloadManager,
  bookId: string,
  status: string
): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const rec = manager.getBook(bookId);
    if (rec?.status === status) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('localFirst helpers', () => {
  test('prefers local file:// URIs with empty headers over remote URLs', () => {
    const client = createMockClient();
    const downloaded = {
      bookId: 'book-1',
      seriesId: 'series-1',
      seriesTitle: 'Bleach',
      bookTitle: 'Bleach v01',
      bookNumber: 1,
      pagesCount: 3,
      status: 'completed' as const,
      downloadedPages: 3,
      sizeBytes: 4096,
      coverUri: 'file:///docs/sivu-downloads/book-1/cover.img',
      pageUris: {
        1: 'file:///docs/sivu-downloads/book-1/page_0001.img',
      },
      bookSnapshot: makeBook(),
      pagesSnapshot: samplePages,
      downloadedAt: '2026-12-26T12:00:00Z',
    };

    expect(isBookFullyDownloaded(downloaded)).toBe(true);
    expect(resolvePageImageSource(client, 'book-1', 1, downloaded)).toEqual({
      uri: 'file:///docs/sivu-downloads/book-1/page_0001.img',
    });
    expect(resolvePageThumbnailSource(client, 'book-1', 1, downloaded)).toEqual({
      uri: 'file:///docs/sivu-downloads/book-1/page_0001.img',
    });
    expect(resolveBookCoverSource(client, 'book-1', downloaded)).toEqual({
      uri: 'file:///docs/sivu-downloads/book-1/cover.img',
    });

    // Falls back to Komga server for non-downloaded page
    expect(resolvePageImageSource(client, 'book-1', 2, downloaded)?.uri).toBe(
      'https://komga.local/api/v1/books/book-1/pages/2'
    );
    // Works with null client when fully offline
    expect(resolvePageImageSource(null, 'book-1', 1, downloaded)?.uri).toBe(
      'file:///docs/sivu-downloads/book-1/page_0001.img'
    );
    expect(resolvePageImageSource(null, 'book-1', 2, downloaded)).toBeNull();
  });

  test('formatBytes formats English units by default', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1024 * 1024 * 42.5)).toBe('42.5 MB');
    expect(formatBytes(1024 * 1024 * 1024 * 1.25)).toBe('1.25 GB');
  });
});

describe('DownloadManager', () => {
  test('downloads cover, all pages, metadata snapshots and tracks sizeBytes', async () => {
    const fs = createFakeFs();
    const storage = createMemoryStorage();
    const client = createMockClient();
    const manager = new DownloadManager({ fs, storage, getClient: () => client });

    const queued = await manager.enqueueBook(makeBook(), 'RIGHT_TO_LEFT');
    expect(queued).toBe(true);

    await waitForStatus(manager, 'book-1', 'completed');

    const rec = manager.getBook('book-1');
    expect(rec?.status).toBe('completed');
    expect(rec?.downloadedPages).toBe(3);
    expect(rec?.seriesReadingDirection).toBe('RIGHT_TO_LEFT');
    expect(rec?.coverUri).toBe('file:///docs/sivu-downloads/book-1/cover.img');
    expect(Object.keys(rec?.pageUris ?? {})).toHaveLength(3);
    // 1 cover (1024) + 3 pages (3 * 1024) = 4096 bytes
    expect(rec?.sizeBytes).toBe(4096);
    expect(manager.getSnapshot().completedCount).toBe(1);
    expect(manager.getSnapshot().totalBytes).toBe(4096);
  });

  test('resumes idempotently by skipping already-downloaded pages on disk', async () => {
    const fs = createFakeFs();
    const storage = createMemoryStorage();
    const client = createMockClient();
    const manager = new DownloadManager({ fs, storage, getClient: () => client });

    // Pre-populate cover and page 1 on disk
    fs.files.set('file:///docs/sivu-downloads/book-1/cover.img', 500);
    fs.files.set('file:///docs/sivu-downloads/book-1/page_0001.img', 1000);

    await manager.enqueueBook(makeBook());
    await waitForStatus(manager, 'book-1', 'completed');

    // Only pages 2 and 3 should have been fetched over the network
    expect(fs.downloadedUrls).toEqual([
      'https://komga.local/api/v1/books/book-1/pages/2',
      'https://komga.local/api/v1/books/book-1/pages/3',
    ]);
    const rec = manager.getBook('book-1');
    expect(rec?.sizeBytes).toBe(500 + 1000 + 1024 + 1024);
  });

  test('deletes book directory and removes record from snapshot', async () => {
    const fs = createFakeFs();
    const storage = createMemoryStorage();
    const client = createMockClient();
    const manager = new DownloadManager({ fs, storage, getClient: () => client });

    await manager.enqueueBook(makeBook());
    await waitForStatus(manager, 'book-1', 'completed');
    expect(manager.getSnapshot().completedCount).toBe(1);

    await manager.deleteBook('book-1');
    expect(fs.deletedBooks).toContain('book-1');
    expect(manager.getBook('book-1')).toBeNull();
    expect(manager.getSnapshot().completedCount).toBe(0);
    expect(manager.getSnapshot().totalBytes).toBe(0);
  });

  test('updateBookReadProgress updates snapshot in memory without emitting and persists on flushPersist', async () => {
    const fs = createFakeFs();
    const setItem = jest.fn(async () => undefined);
    const storage: DownloadStorageAdapter = {
      getItem: async () => null,
      setItem,
    };
    const client = createMockClient();
    const manager = new DownloadManager({ fs, storage, getClient: () => client });

    await manager.enqueueBook(makeBook());
    await waitForStatus(manager, 'book-1', 'completed');

    const listener = jest.fn();
    manager.subscribe(listener);
    listener.mockClear();
    setItem.mockClear();

    manager.updateBookReadProgress('book-1', 2, false, '2026-12-27T01:00:00Z');
    expect(listener).not.toHaveBeenCalled();
    expect(manager.getBook('book-1')?.bookSnapshot.readProgress?.page).toBe(2);

    await manager.flushPersist();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test('retries transient SocketException automatically and completes download', async () => {
    const fs = createFakeFs();
    const storage = createMemoryStorage();
    const client = createMockClient();
    let page2Attempts = 0;
    const origDownload = fs.downloadFile;
    fs.downloadFile = async (url, destUri, headers, signal) => {
      if (url.endsWith('/pages/2') && page2Attempts === 0) {
        page2Attempts += 1;
        throw new Error('java.net.SocketException: Software caused connection abort');
      }
      return origDownload(url, destUri, headers, signal);
    };

    const manager = new DownloadManager({
      fs,
      storage,
      getClient: () => client,
      retryDelayMs: 0,
      maxRetries: 3,
    });

    await manager.enqueueBook(makeBook());
    await waitForStatus(manager, 'book-1', 'completed');

    expect(page2Attempts).toBe(1);
    expect(manager.getBook('book-1')?.status).toBe('completed');
    expect(manager.getBook('book-1')?.downloadedPages).toBe(3);
  });

  test('retryAllFailed re-queues failed books and formatDownloadError translates Android errors', async () => {
    expect(
      formatDownloadError(
        new Error('Caused by: java.net.SocketException: Software caused connection abort')
      )
    ).toContain('Connection was interrupted');
    expect(
      formatDownloadError(
        new Error('java.net.UnknownHostException: Unable to resolve host "komga"')
      )
    ).toContain('Server not found');

    const fs = createFakeFs();
    const storage = createMemoryStorage();
    const client = createMockClient();
    let failAll = true;
    const origDownload = fs.downloadFile;
    fs.downloadFile = async (url, destUri, headers, signal) => {
      if (failAll) {
        throw new Error('java.net.UnknownHostException: Unable to resolve host "komga"');
      }
      return origDownload(url, destUri, headers, signal);
    };

    const manager = new DownloadManager({
      fs,
      storage,
      getClient: () => client,
      retryDelayMs: 0,
      maxRetries: 1,
    });

    await manager.enqueueBook(makeBook('book-a'));
    await manager.enqueueBook(makeBook('book-b'));
    await waitForStatus(manager, 'book-a', 'error');
    await waitForStatus(manager, 'book-b', 'error');
    expect(manager.getBook('book-a')?.errorMessage).toContain('Server not found');

    failAll = false;
    const retried = await manager.retryAllFailed();
    expect(retried).toBe(2);
    await waitForStatus(manager, 'book-a', 'completed');
    await waitForStatus(manager, 'book-b', 'completed');
    expect(manager.getSnapshot().completedCount).toBe(2);
  });
});

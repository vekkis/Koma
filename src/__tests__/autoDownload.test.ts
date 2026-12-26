import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto } from '@/api/types';
import {
  runAutoDownloadForSeries,
  selectUnreadBooksToDownload,
} from '@/downloads/autoDownload';
import type { DownloadManager } from '@/downloads/downloadManager';
import type { DownloadedBookRecord } from '@/downloads/types';
import { resolveEffectiveAutoDownloadCount } from '@/store/settingsStore';

function makeBook(id: string, num: number, completed = false): BookDto {
  return {
    id,
    seriesId: 'series-1',
    seriesTitle: 'Test Series',
    libraryId: 'lib-1',
    name: `Book ${num}`,
    url: `/books/${num}`,
    number: num,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 1000,
    size: '1 KB',
    media: {
      status: 'READY',
      mediaType: 'application/zip',
      pagesCount: 20,
      comment: '',
    },
    metadata: {
      title: `Book ${num}`,
      summary: '',
      number: String(num),
      numberSort: num,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: completed
      ? {
          page: 20,
          completed: true,
          readDate: '2026-01-02T00:00:00Z',
          created: '2026-01-02T00:00:00Z',
          lastModified: '2026-01-02T00:00:00Z',
        }
      : null,
  };
}

function makeDownloaded(
  bookId: string,
  status: DownloadedBookRecord['status']
): DownloadedBookRecord {
  return {
    bookId,
    seriesId: 'series-1',
    seriesTitle: 'Test Series',
    bookTitle: bookId,
    bookNumber: 1,
    pagesCount: 20,
    status,
    downloadedPages: 20,
    sizeBytes: 1000,
    coverUri: null,
    pageUris: {},
    bookSnapshot: makeBook(bookId, 1),
    pagesSnapshot: [],
    downloadedAt: '2026-01-02T00:00:00Z',
  };
}

describe('selectUnreadBooksToDownload', () => {
  const books = [
    makeBook('b1', 1, true),
    makeBook('b2', 2, false),
    makeBook('b3', 3, false),
    makeBook('b4', 4, false),
    makeBook('b5', 5, false),
    makeBook('b6', 6, false),
  ];

  test('returns empty array when count is 0', () => {
    expect(
      selectUnreadBooksToDownload(books, {
        count: 0,
        mode: 'buffer',
        downloadedBooks: {},
      })
    ).toEqual([]);
  });

  test('buffer mode keeps strict sliding window of next N unread books', () => {
    const selected = selectUnreadBooksToDownload(books, {
      count: 3,
      mode: 'buffer',
      downloadedBooks: {
        b2: makeDownloaded('b2', 'completed'),
        b3: makeDownloaded('b3', 'queued'),
      },
    });
    // Window is [b2, b3, b4]; b2 and b3 are handled, so only b4 is returned (not b5/b6)
    expect(selected.map((b) => b.id)).toEqual(['b4']);
  });

  test('buffer mode skips current book and earlier books when afterBookId is provided', () => {
    const selected = selectUnreadBooksToDownload(books, {
      count: 2,
      mode: 'buffer',
      afterBookId: 'b2',
      downloadedBooks: {},
    });
    expect(selected.map((b) => b.id)).toEqual(['b3', 'b4']);
  });

  test('nextNotDownloaded mode skips already downloaded books and fills full count', () => {
    const selected = selectUnreadBooksToDownload(books, {
      count: 3,
      mode: 'nextNotDownloaded',
      downloadedBooks: {
        b2: makeDownloaded('b2', 'completed'),
        b3: makeDownloaded('b3', 'downloading'),
      },
    });
    expect(selected.map((b) => b.id)).toEqual(['b4', 'b5', 'b6']);
  });

  test('re-selects books in error state so they can be retried', () => {
    const selected = selectUnreadBooksToDownload(books, {
      count: 2,
      mode: 'buffer',
      downloadedBooks: {
        b2: makeDownloaded('b2', 'error'),
      },
    });
    expect(selected.map((b) => b.id)).toEqual(['b2', 'b3']);
  });
});

describe('resolveEffectiveAutoDownloadCount', () => {
  test('inherits global default when no series override exists', () => {
    expect(
      resolveEffectiveAutoDownloadCount(
        { autoDownloadNextCount: 4, seriesOverrides: {} },
        's1'
      )
    ).toBe(4);
  });

  test('per-series override 0 disables auto download even when global is positive', () => {
    expect(
      resolveEffectiveAutoDownloadCount(
        {
          autoDownloadNextCount: 5,
          seriesOverrides: { s1: { autoDownloadNextCount: 0 } },
        },
        's1'
      )
    ).toBe(0);
  });

  test('per-series override replaces global default and clamps to 0..50', () => {
    expect(
      resolveEffectiveAutoDownloadCount(
        {
          autoDownloadNextCount: 0,
          seriesOverrides: { s1: { autoDownloadNextCount: 7 } },
        },
        's1'
      )
    ).toBe(7);
    expect(
      resolveEffectiveAutoDownloadCount(
        {
          autoDownloadNextCount: 0,
          seriesOverrides: { s1: { autoDownloadNextCount: 99 } },
        },
        's1'
      )
    ).toBe(50);
  });
});

describe('runAutoDownloadForSeries', () => {
  test('skips download when wifiOnly is true and device is not on wifi', async () => {
    const enqueueBooks = jest.fn(async () => 2);
    const getSeriesBooks = jest.fn();
    const fakeManager = {
      isSupported: () => true,
      getSnapshot: () => ({ books: {} }),
      enqueueBooks,
    } as unknown as DownloadManager;
    const fakeClient = { getSeriesBooks } as unknown as KomgaClient;

    const added = await runAutoDownloadForSeries({
      seriesId: 'series-1',
      count: 2,
      wifiOnly: true,
      client: fakeClient,
      downloadManager: fakeManager,
      checkWifi: async () => false,
    });

    expect(added).toBe(0);
    expect(getSeriesBooks).not.toHaveBeenCalled();
    expect(enqueueBooks).not.toHaveBeenCalled();
  });

  test('paginates getSeriesBooks across multiple pages to find unread books', async () => {
    const page0Books = [makeBook('b1', 1, true), makeBook('b2', 2, true)];
    const page1Books = [makeBook('b3', 3, false), makeBook('b4', 4, false)];

    const getSeriesBooks = jest.fn(async (_seriesId: string, page: number) => ({
      content: page === 0 ? page0Books : page1Books,
      last: page === 1,
      totalElements: 4,
      totalPages: 2,
      number: page,
      size: 200,
    }));

    const enqueueBooks = jest.fn(async (list: BookDto[]) => list.length);
    const fakeManager = {
      isSupported: () => true,
      getSnapshot: () => ({ books: {} }),
      enqueueBooks,
    } as unknown as DownloadManager;
    const fakeClient = { getSeriesBooks } as unknown as KomgaClient;

    const added = await runAutoDownloadForSeries({
      seriesId: 'series-1',
      count: 2,
      wifiOnly: true,
      client: fakeClient,
      downloadManager: fakeManager,
      checkWifi: async () => true,
    });

    expect(getSeriesBooks).toHaveBeenCalledTimes(2);
    expect(added).toBe(2);
    expect(enqueueBooks).toHaveBeenCalledWith(page1Books, undefined);
  });
});

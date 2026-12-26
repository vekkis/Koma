import NetInfo from '@react-native-community/netinfo';

import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto, ReadingDirection } from '@/api/types';
import type { DownloadManager } from './downloadManager';
import type { DownloadedBookRecord } from './types';

export type UnreadSelectionMode = 'buffer' | 'nextNotDownloaded';

export interface SelectUnreadBooksOptions {
  count: number;
  mode: UnreadSelectionMode;
  afterBookId?: string;
  downloadedBooks: Record<string, DownloadedBookRecord>;
}

const MAX_SERIES_PAGES = 20;
const SERIES_PAGE_SIZE = 200;

function isAlreadyHandled(
  downloadedBooks: Record<string, DownloadedBookRecord>,
  bookId: string
): boolean {
  const rec = downloadedBooks[bookId];
  if (!rec) return false;
  return (
    rec.status === 'completed' ||
    rec.status === 'downloading' ||
    rec.status === 'queued'
  );
}

/**
 * Selects unread (not completed) books from an ordered list of series books.
 *
 * - `buffer`: keeps a sliding window of the next `count` unread books downloaded,
 *   returning only the ones inside that window that aren't already downloaded/queued.
 * - `nextNotDownloaded`: skips already downloaded/queued unread books and picks the
 *   next `count` unread books that still need downloading.
 */
export function selectUnreadBooksToDownload(
  books: BookDto[],
  options: SelectUnreadBooksOptions
): BookDto[] {
  const limit = Math.max(0, Math.floor(options.count));
  if (limit === 0 || books.length === 0) return [];

  let startIndex = 0;
  if (options.afterBookId) {
    const idx = books.findIndex((b) => b.id === options.afterBookId);
    if (idx !== -1) {
      startIndex = idx + 1;
    }
  }

  const unreadCandidates = books
    .slice(startIndex)
    .filter((book) => !book.readProgress?.completed);

  if (options.mode === 'buffer') {
    return unreadCandidates
      .slice(0, limit)
      .filter((book) => !isAlreadyHandled(options.downloadedBooks, book.id));
  }

  return unreadCandidates
    .filter((book) => !isAlreadyHandled(options.downloadedBooks, book.id))
    .slice(0, limit);
}

export async function fetchAllSeriesBooks(
  client: KomgaClient,
  seriesId: string
): Promise<BookDto[]> {
  const all: BookDto[] = [];
  for (let page = 0; page < MAX_SERIES_PAGES; page++) {
    const res = await client.getSeriesBooks(seriesId, page, SERIES_PAGE_SIZE);
    if (!res.content || res.content.length === 0) break;
    all.push(...res.content);
    if (res.last) break;
  }
  return all;
}

async function defaultCheckWifi(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return state.type === 'wifi' || state.type === 'ethernet';
}

export interface RunAutoDownloadParams {
  seriesId: string;
  afterBookId?: string;
  count: number;
  wifiOnly: boolean;
  seriesReadingDirection?: ReadingDirection;
  client: KomgaClient | null;
  downloadManager: DownloadManager;
  books?: BookDto[];
  checkWifi?: () => Promise<boolean>;
}

export async function runAutoDownloadForSeries(
  params: RunAutoDownloadParams
): Promise<number> {
  const limit = Math.max(0, Math.floor(params.count));
  if (limit <= 0 || !params.client || !params.downloadManager.isSupported()) {
    return 0;
  }

  if (params.wifiOnly) {
    const check = params.checkWifi ?? defaultCheckWifi;
    const onWifi = await check().catch(() => false);
    if (!onWifi) return 0;
  }

  const allBooks =
    params.books && params.books.length > 0
      ? params.books
      : await fetchAllSeriesBooks(params.client, params.seriesId);

  const selected = selectUnreadBooksToDownload(allBooks, {
    count: limit,
    mode: 'buffer',
    afterBookId: params.afterBookId,
    downloadedBooks: params.downloadManager.getSnapshot().books,
  });

  if (selected.length === 0) return 0;
  return params.downloadManager.enqueueBooks(
    selected,
    params.seriesReadingDirection
  );
}

export interface DownloadNextUnreadParams {
  books: BookDto[];
  count: number;
  seriesReadingDirection?: ReadingDirection;
  downloadManager: DownloadManager;
}

export async function downloadNextUnreadFromSeries(
  params: DownloadNextUnreadParams
): Promise<number> {
  const selected = selectUnreadBooksToDownload(params.books, {
    count: params.count,
    mode: 'nextNotDownloaded',
    downloadedBooks: params.downloadManager.getSnapshot().books,
  });
  if (selected.length === 0) return 0;
  return params.downloadManager.enqueueBooks(
    selected,
    params.seriesReadingDirection
  );
}

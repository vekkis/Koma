import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto, ReadingDirection } from '@/api/types';
import { type DownloadFsAdapter, expoDownloadFsAdapter } from './fsAdapter';
import type { DownloadedBookRecord, DownloadSnapshot } from './types';

export const DOWNLOADS_STORAGE_KEY = '@koma/downloads_v1';
const PAGE_CONCURRENCY = 3;

export interface DownloadStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface DownloadManagerOptions {
  fs?: DownloadFsAdapter;
  storage?: DownloadStorageAdapter;
  getClient: () => KomgaClient | null;
  retryDelayMs?: number;
  maxRetries?: number;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 1000;
const PERSIST_EVERY_N_PAGES = 15;

export function formatDownloadError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (
    /Software caused connection abort|SocketException|ECONNRESET|Connection reset|Broken pipe/i.test(
      raw
    )
  ) {
    return 'Yhteys katkesi kesken latauksen (esim. näytön sammuessa). Jo ladatut sivut säilyvät.';
  }
  if (/UnknownHostException|Unable to resolve host|ENOTFOUND/i.test(raw)) {
    return 'Palvelinta ei löytynyt. Tarkista Wi-Fi- tai VPN-yhteys.';
  }
  if (/timeout|timed out|AbortError/i.test(raw)) {
    return 'Yhteys palvelimeen aikakatkaistiin. Yritä uudelleen.';
  }
  if (raw.includes('401') || raw.includes('403')) {
    return 'Kirjautuminen ei kelpaa (401/403). Tarkista tili asetuksista.';
  }
  return raw || 'Lataus epäonnistui. Tarkista verkkoyhteys.';
}

function isNonRetryableError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    if ('isAuthError' in err && (err as { isAuthError?: boolean }).isAuthError) {
      return true;
    }
    if ('name' in err && (err as { name?: string }).name === 'AbortError') {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : '';
  return msg === 'Cancelled' || msg.includes('401') || msg.includes('403');
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const defaultStorage: DownloadStorageAdapter = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};

function computeSnapshot(
  books: Record<string, DownloadedBookRecord>,
  activeDownloadId: string | null
): DownloadSnapshot {
  let totalBytes = 0;
  let completedCount = 0;
  for (const record of Object.values(books)) {
    totalBytes += record.sizeBytes || 0;
    if (record.status === 'completed') {
      completedCount += 1;
    }
  }
  return {
    books: { ...books },
    totalBytes,
    completedCount,
    activeDownloadId,
  };
}

function pageFilename(pageNumber: number): string {
  return `page_${String(pageNumber).padStart(4, '0')}.img`;
}

export class DownloadManager {
  private readonly fs: DownloadFsAdapter;
  private readonly storage: DownloadStorageAdapter;
  private readonly getClient: () => KomgaClient | null;
  private readonly retryDelayMs: number;
  private readonly maxRetries: number;

  private books: Record<string, DownloadedBookRecord> = {};
  private queue: string[] = [];
  private activeDownloadId: string | null = null;
  private isProcessing = false;
  private isHydrated = false;
  private cancelledIds = new Set<string>();
  private activeAbort: AbortController | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(snapshot: DownloadSnapshot) => void>();

  constructor(options: DownloadManagerOptions) {
    this.fs = options.fs ?? expoDownloadFsAdapter;
    this.storage = options.storage ?? defaultStorage;
    this.getClient = options.getClient;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  }

  private async retryAsync<T>(
    fn: () => Promise<T>,
    signal: AbortSignal,
    bookId: string
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      if (this.cancelledIds.has(bookId) || signal.aborted) {
        throw new Error('Cancelled');
      }
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (
          this.cancelledIds.has(bookId) ||
          signal.aborted ||
          isNonRetryableError(err) ||
          attempt === this.maxRetries - 1
        ) {
          throw err;
        }
        await sleep(this.retryDelayMs * Math.pow(2, attempt));
      }
    }
    throw lastError;
  }

  isSupported(): boolean {
    return this.fs.isSupported();
  }

  subscribe(listener: (snapshot: DownloadSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): DownloadSnapshot {
    return computeSnapshot(this.books, this.activeDownloadId);
  }

  getBook(bookId: string): DownloadedBookRecord | null {
    return this.books[bookId] ?? null;
  }

  /**
   * Keeps a downloaded book's cached readProgress snapshot up to date so
   * reopening it offline always resumes at the latest page read.
   * Updates in memory immediately without re-rendering subscribers on every
   * page turn, and debounces disk persistence.
   */
  updateBookReadProgress(
    bookId: string,
    page: number,
    completed: boolean,
    timestamp?: string
  ): void {
    const rec = this.books[bookId];
    if (!rec) return;
    const now = timestamp ?? new Date().toISOString();
    rec.bookSnapshot = {
      ...rec.bookSnapshot,
      readProgress: {
        page,
        completed,
        readDate: now,
        created: rec.bookSnapshot.readProgress?.created ?? now,
        lastModified: now,
      },
    };
    this.schedulePersist();
  }

  private schedulePersist(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persist();
    }, 1500);
  }

  async flushPersist(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
      await this.persist();
      this.emit();
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private async persist(): Promise<void> {
    try {
      await this.storage.setItem(DOWNLOADS_STORAGE_KEY, JSON.stringify(this.books));
    } catch {
      // Do not break downloads if index write transiently fails
    }
  }

  async hydrate(): Promise<void> {
    if (this.isHydrated) return;
    try {
      const raw = await this.storage.getItem(DOWNLOADS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, DownloadedBookRecord>;
        if (parsed && typeof parsed === 'object') {
          this.books = parsed;
          // Any interrupted download from a previous launch becomes resumable error/queued
          for (const rec of Object.values(this.books)) {
            if (rec.status === 'downloading' || rec.status === 'queued') {
              rec.status = 'error';
              rec.errorMessage = 'Lataus keskeytyi. Jatka painamalla.';
            }
          }
        }
      }
    } catch {
      this.books = {};
    }
    this.isHydrated = true;
    await this.persist();
    this.emit();
  }

  async enqueueBook(
    book: BookDto,
    seriesReadingDirection?: ReadingDirection
  ): Promise<boolean> {
    if (!this.fs.isSupported()) {
      return false;
    }

    const existing = this.books[book.id];
    if (
      existing &&
      (existing.status === 'completed' ||
        existing.status === 'downloading' ||
        existing.status === 'queued')
    ) {
      return false;
    }

    this.cancelledIds.delete(book.id);

    const record: DownloadedBookRecord = {
      bookId: book.id,
      seriesId: book.seriesId,
      seriesTitle: book.seriesTitle,
      bookTitle: book.metadata?.title || book.name,
      bookNumber: book.number,
      pagesCount: existing?.pagesSnapshot?.length || book.media?.pagesCount || 0,
      status: 'queued',
      downloadedPages: existing ? Object.keys(existing.pageUris).length : 0,
      sizeBytes: existing?.sizeBytes ?? 0,
      coverUri: existing?.coverUri ?? null,
      pageUris: existing?.pageUris ? { ...existing.pageUris } : {},
      seriesReadingDirection: seriesReadingDirection ?? existing?.seriesReadingDirection,
      bookSnapshot: book,
      pagesSnapshot: existing?.pagesSnapshot ?? [],
      downloadedAt: new Date().toISOString(),
      errorMessage: undefined,
    };

    this.books[book.id] = record;
    if (!this.queue.includes(book.id)) {
      this.queue.push(book.id);
    }

    await this.persist();
    this.emit();
    void this.processQueue();
    return true;
  }

  async enqueueBooks(
    books: BookDto[],
    seriesReadingDirection?: ReadingDirection
  ): Promise<number> {
    if (!this.fs.isSupported()) {
      return 0;
    }
    let added = 0;
    for (const book of books) {
      const ok = await this.enqueueBook(book, seriesReadingDirection);
      if (ok) added += 1;
    }
    return added;
  }

  async retryDownload(bookId: string): Promise<void> {
    const rec = this.books[bookId];
    if (!rec || rec.status !== 'error') return;
    this.cancelledIds.delete(bookId);
    rec.status = 'queued';
    rec.errorMessage = undefined;
    if (!this.queue.includes(bookId)) {
      this.queue.push(bookId);
    }
    await this.persist();
    this.emit();
    void this.processQueue();
  }

  async retryAllFailed(): Promise<number> {
    if (!this.fs.isSupported()) {
      return 0;
    }
    let count = 0;
    for (const rec of Object.values(this.books)) {
      if (rec.status === 'error') {
        this.cancelledIds.delete(rec.bookId);
        rec.status = 'queued';
        rec.errorMessage = undefined;
        if (!this.queue.includes(rec.bookId)) {
          this.queue.push(rec.bookId);
        }
        count += 1;
      }
    }
    if (count > 0) {
      await this.persist();
      this.emit();
      void this.processQueue();
    }
    return count;
  }

  async cancelDownload(bookId: string): Promise<void> {
    this.cancelledIds.add(bookId);
    this.queue = this.queue.filter((id) => id !== bookId);

    if (this.activeDownloadId === bookId && this.activeAbort) {
      this.activeAbort.abort();
    }

    delete this.books[bookId];
    await this.fs.deleteBookDir(bookId);
    await this.persist();
    this.emit();
  }

  async deleteBook(bookId: string): Promise<void> {
    this.cancelledIds.add(bookId);
    this.queue = this.queue.filter((id) => id !== bookId);

    if (this.activeDownloadId === bookId && this.activeAbort) {
      this.activeAbort.abort();
    }

    delete this.books[bookId];
    await this.fs.deleteBookDir(bookId);
    await this.persist();
    this.emit();
  }

  async deleteSeries(seriesId: string): Promise<void> {
    const ids = Object.values(this.books)
      .filter((rec) => rec.seriesId === seriesId)
      .map((rec) => rec.bookId);
    for (const id of ids) {
      await this.deleteBook(id);
    }
  }

  async clearAllDownloads(): Promise<void> {
    const ids = Object.keys(this.books);
    for (const id of ids) {
      await this.deleteBook(id);
    }
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const bookId = this.queue.shift()!;
        if (this.cancelledIds.has(bookId)) continue;
        const record = this.books[bookId];
        if (!record || record.status === 'completed') continue;

        this.activeDownloadId = bookId;
        record.status = 'downloading';
        record.errorMessage = undefined;
        const abortController = new AbortController();
        this.activeAbort = abortController;
        this.emit();

        try {
          await this.downloadSingleBook(record, abortController.signal);
        } catch (err) {
          if (this.cancelledIds.has(bookId)) {
            await this.fs.deleteBookDir(bookId);
            delete this.books[bookId];
          } else {
            record.status = 'error';
            record.errorMessage = formatDownloadError(err);
          }
          await this.persist();
          this.emit();
        } finally {
          this.activeAbort = null;
          this.activeDownloadId = null;
        }
      }
    } finally {
      this.isProcessing = false;
      this.activeDownloadId = null;
      this.emit();
    }
  }

  private async downloadSingleBook(
    record: DownloadedBookRecord,
    signal: AbortSignal
  ): Promise<void> {
    const client = this.getClient();
    if (!client) {
      throw new Error('Ei yhteyttä Komga-palvelimeen (kirjaudu ensin sisään).');
    }

    const { bookId } = record;
    const headers = client.getAuthHeaders();

    await this.fs.ensureBookDir(bookId);

    // 1. Fetch pages list if missing (with retries)
    let pages = record.pagesSnapshot;
    if (!pages || pages.length === 0) {
      pages = await this.retryAsync(() => client.getBookPages(bookId), signal, bookId);
      if (this.cancelledIds.has(bookId)) {
        throw new Error('Cancelled');
      }
      record.pagesSnapshot = pages;
      record.pagesCount = pages.length;
    }

    if (pages.length === 0) {
      throw new Error('Kirjasta ei löytynyt ladattavia sivuja.');
    }

    // 2. Download cover thumbnail (best-effort)
    let totalBytes = 0;
    const coverUri = this.fs.getBookFileUri(bookId, 'cover.img');
    const existingCoverSize = await this.fs.fileExistsWithSize(coverUri);
    if (existingCoverSize > 0) {
      record.coverUri = coverUri;
      totalBytes += existingCoverSize;
    } else {
      try {
        const coverSrc = client.getBookThumbnail(bookId);
        const bytes = await this.fs.downloadFile(coverSrc.uri, coverUri, headers, signal);
        if (bytes > 0) {
          record.coverUri = coverUri;
          totalBytes += bytes;
        }
      } catch {
        // Non-fatal if cover thumbnail fails
      }
    }

    // 3. Download pages with bounded concurrency and resumable disk check
    const pageUris: Record<number, string> = {};
    let downloadedCount = 0;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < pages.length) {
        if (this.cancelledIds.has(bookId) || signal.aborted) {
          throw new Error('Cancelled');
        }
        const idx = cursor++;
        const page = pages[idx];
        const destUri = this.fs.getBookFileUri(bookId, pageFilename(page.number));
        const existingSize = await this.fs.fileExistsWithSize(destUri);

        if (existingSize > 0) {
          pageUris[page.number] = destUri;
          totalBytes += existingSize;
          downloadedCount += 1;
        } else {
          const src = client.getBookPageImage(bookId, page.number);
          const bytes = await this.retryAsync(
            () => this.fs.downloadFile(src.uri, destUri, headers, signal),
            signal,
            bookId
          );
          if (this.cancelledIds.has(bookId) || signal.aborted) {
            throw new Error('Cancelled');
          }
          pageUris[page.number] = destUri;
          totalBytes += bytes;
          downloadedCount += 1;
        }

        record.pageUris = { ...pageUris };
        record.downloadedPages = downloadedCount;
        record.sizeBytes = totalBytes;
        if (downloadedCount % PERSIST_EVERY_N_PAGES === 0) {
          this.schedulePersist();
        }
        this.emit();
      }
    };

    const workers = Array.from(
      { length: Math.min(PAGE_CONCURRENCY, pages.length) },
      () => worker()
    );
    await Promise.all(workers);

    if (this.cancelledIds.has(bookId)) {
      throw new Error('Cancelled');
    }

    // 4. Save metadata snapshots to disk for offline durability
    await this.fs.writeJson(
      this.fs.getBookFileUri(bookId, 'book.json'),
      record.bookSnapshot
    );
    await this.fs.writeJson(
      this.fs.getBookFileUri(bookId, 'pages.json'),
      record.pagesSnapshot
    );

    record.status = 'completed';
    record.downloadedPages = pages.length;
    record.downloadedAt = new Date().toISOString();
    record.errorMessage = undefined;

    await this.persist();
    this.emit();
  }
}

interface DownloadStoreState extends DownloadSnapshot {
  setSnapshot: (snapshot: DownloadSnapshot) => void;
}

export const useDownloadStore = create<DownloadStoreState>((set) => ({
  books: {},
  totalBytes: 0,
  completedCount: 0,
  activeDownloadId: null,
  setSnapshot: (snapshot) => set(snapshot),
}));

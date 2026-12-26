import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { create } from 'zustand';

import type { KomgaClient } from '@/api/komgaClient';
import type { ReadProgressDto } from '@/api/types';
import {
  type PendingProgressItem,
  type SyncConflict,
  resolveProgressConflict,
} from './conflictResolver';

export const SYNC_QUEUE_STORAGE_KEY = '@koma/sync_queue_v1';
export const SYNC_CONFLICTS_STORAGE_KEY = '@koma/sync_conflicts_v1';
export const DEFAULT_DEBOUNCE_MS = 600;
const MAX_BACKOFF_MS = 30_000;

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

export interface SyncStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface SyncSnapshot {
  status: SyncStatus;
  pendingCount: number;
  pendingMap: Record<string, PendingProgressItem>;
  conflicts: Record<string, SyncConflict>;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface EnqueueProgressInput {
  bookId: string;
  page: number;
  completed: boolean;
  baseServerLastModified: string | null;
}

export interface ProgressSyncManagerOptions {
  storage?: SyncStorageAdapter;
  getClient: () => KomgaClient | null;
  isOnline?: () => Promise<boolean>;
  debounceMs?: number;
  onProgressSynced?: (bookId: string, page: number, completed: boolean, lastModified: string | null) => void;
  onConflictDetected?: (conflict: SyncConflict) => void;
  onAuthError?: (message: string) => void;
}

const defaultStorage: SyncStorageAdapter = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};

async function defaultIsOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    if (state.isConnected === false) return false;
    if (state.isInternetReachable === false) return false;
    return true;
  } catch {
    return true;
  }
}

function isAuthError(err: unknown): boolean {
  return Boolean(
    err && typeof err === 'object' && 'isAuthError' in err && (err as { isAuthError: boolean }).isAuthError
  );
}

function isNetworkError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'isNetworkError' in err &&
      (err as { isNetworkError: boolean }).isNetworkError
  );
}

/**
 * Manages debounced outbound page-level progress sync, persistent offline queueing
 * with per-book coalescing, and 3-way conflict detection across devices.
 */
export class ProgressSyncManager {
  private readonly storage: SyncStorageAdapter;
  private readonly getClient: () => KomgaClient | null;
  private readonly isOnlineFn: () => Promise<boolean>;
  private readonly debounceMs: number;
  private readonly onProgressSynced?: ProgressSyncManagerOptions['onProgressSynced'];
  private readonly onConflictDetected?: ProgressSyncManagerOptions['onConflictDetected'];
  private readonly onAuthError?: ProgressSyncManagerOptions['onAuthError'];

  private pendingMap: Record<string, PendingProgressItem> = {};
  private conflicts: Record<string, SyncConflict> = {};
  private lastSyncedByBook: Record<
    string,
    { page: number; completed: boolean; serverLastModified: string | null }
  > = {};
  private status: SyncStatus = 'synced';
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;
  private isHydrated = false;
  private openBookId: string | null = null;
  private inFlightFlush: Promise<void> | null = null;
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<(snapshot: SyncSnapshot) => void>();

  constructor(options: ProgressSyncManagerOptions) {
    this.storage = options.storage ?? defaultStorage;
    this.getClient = options.getClient;
    this.isOnlineFn = options.isOnline ?? defaultIsOnline;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.onProgressSynced = options.onProgressSynced;
    this.onConflictDetected = options.onConflictDetected;
    this.onAuthError = options.onAuthError;
  }

  subscribe(listener: (snapshot: SyncSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): SyncSnapshot {
    return {
      status: this.status,
      pendingCount: Object.keys(this.pendingMap).length,
      pendingMap: { ...this.pendingMap },
      conflicts: { ...this.conflicts },
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private async persist(): Promise<void> {
    try {
      await Promise.all([
        this.storage.setItem(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(this.pendingMap)),
        this.storage.setItem(SYNC_CONFLICTS_STORAGE_KEY, JSON.stringify(this.conflicts)),
      ]);
    } catch {
      // Persistence failure should not crash reader interactions
    }
  }

  async hydrate(): Promise<void> {
    if (this.isHydrated) return;
    try {
      const [rawQueue, rawConflicts] = await Promise.all([
        this.storage.getItem(SYNC_QUEUE_STORAGE_KEY),
        this.storage.getItem(SYNC_CONFLICTS_STORAGE_KEY),
      ]);
      if (rawQueue) {
        const parsed = JSON.parse(rawQueue) as Record<string, PendingProgressItem>;
        if (parsed && typeof parsed === 'object') {
          for (const rec of Object.values(parsed)) {
            // Any item persisted from a previous session should verify against server first
            rec.wasOffline = true;
          }
          this.pendingMap = parsed;
        }
      }
      if (rawConflicts) {
        const parsed = JSON.parse(rawConflicts) as Record<string, SyncConflict>;
        if (parsed && typeof parsed === 'object') {
          this.conflicts = parsed;
        }
      }
    } catch {
      // Start fresh if stored JSON is corrupted
    }
    this.isHydrated = true;
    const online = await this.isOnlineFn();
    if (!online && Object.keys(this.pendingMap).length > 0) {
      this.status = 'offline';
    }
    this.emit();
  }

  setOpenBookId(bookId: string | null): void {
    this.openBookId = bookId;
  }

  getOpenBookId(): string | null {
    return this.openBookId;
  }

  getPendingForBook(bookId: string): PendingProgressItem | null {
    return this.pendingMap[bookId] ?? null;
  }

  getConflictForBook(bookId: string): SyncConflict | null {
    return this.conflicts[bookId] ?? null;
  }

  /**
   * Records the latest server progress known for a book so subsequent checks
   * can distinguish our own writes from genuine updates made on another device.
   */
  recordKnownServerState(
    bookId: string,
    progress: ReadProgressDto | null | undefined
  ): void {
    if (!progress) return;
    this.lastSyncedByBook[bookId] = {
      page: progress.page,
      completed: progress.completed,
      serverLastModified: progress.lastModified,
    };
  }

  setOfflineState(online: boolean): void {
    if (!online) {
      this.status = Object.keys(this.pendingMap).length > 0 ? 'offline' : 'offline';
      this.emit();
    } else if (this.status === 'offline') {
      this.status = Object.keys(this.pendingMap).length > 0 ? 'syncing' : 'synced';
      this.emit();
    }
  }

  /**
   * Queues a page progress update for a book. Coalesces rapid page turns
   * into a single pending entry and flushes after the debounce delay.
   */
  async enqueueProgress(input: EnqueueProgressInput): Promise<void> {
    const existing = this.pendingMap[input.bookId];
    const item: PendingProgressItem = {
      bookId: input.bookId,
      page: input.page,
      completed: input.completed,
      clientUpdatedAt: new Date().toISOString(),
      // Keep the earliest known server base timestamp while updates are coalesced
      baseServerLastModified: existing
        ? existing.baseServerLastModified
        : input.baseServerLastModified,
      retryCount: existing ? existing.retryCount : 0,
      wasOffline: existing?.wasOffline ?? this.status === 'offline',
    };

    this.pendingMap[input.bookId] = item;
    // Clear any stale conflict if user explicitly keeps turning pages? No, keep conflict
    // until explicitly resolved so we don't silently drop a multi-device warning.
    this.clearTimer(this.debounceTimers, input.bookId);

    await this.persist();
    this.emit();

    const timer = setTimeout(() => {
      this.debounceTimers.delete(input.bookId);
      void this.flushBookNow(input.bookId, {
        isBookOpen: this.openBookId === input.bookId,
      });
    }, this.debounceMs);

    this.debounceTimers.set(input.bookId, timer);
  }

  /**
   * Updates the known server baseline timestamp for an open book after a successful
   * external refresh (e.g. user jumped to server page).
   */
  clearBookPending(bookId: string): void {
    this.clearTimer(this.debounceTimers, bookId);
    this.clearTimer(this.retryTimers, bookId);
    if (this.pendingMap[bookId]) {
      delete this.pendingMap[bookId];
    }
    if (this.conflicts[bookId]) {
      delete this.conflicts[bookId];
    }
    void this.persist();
    this.updateIdleStatus();
    this.emit();
  }

  private clearTimer(
    map: Map<string, ReturnType<typeof setTimeout>>,
    bookId: string
  ): void {
    const timer = map.get(bookId);
    if (timer) {
      clearTimeout(timer);
      map.delete(bookId);
    }
  }

  private updateIdleStatus(): void {
    if (Object.keys(this.pendingMap).length === 0) {
      this.status = 'synced';
      this.lastError = null;
    }
  }

  /**
   * Flushes a single book's pending progress immediately.
   * Performs a 3-way conflict check against the server when retrying after offline
   * or when explicitly requested.
   */
  async flushBookNow(
    bookId: string,
    opts?: { isBookOpen?: boolean; forcePush?: boolean; checkConflict?: boolean }
  ): Promise<void> {
    this.clearTimer(this.debounceTimers, bookId);
    this.clearTimer(this.retryTimers, bookId);

    const pending = this.pendingMap[bookId];
    if (!pending) {
      return;
    }

    const client = this.getClient();
    if (!client) {
      this.status = 'offline';
      this.emit();
      return;
    }

    const online = await this.isOnlineFn();
    if (!online) {
      pending.wasOffline = true;
      await this.persist();
      this.status = 'offline';
      this.emit();
      return;
    }

    this.status = 'syncing';
    this.emit();

    const shouldCheckConflict =
      !opts?.forcePush &&
      (opts?.checkConflict || Boolean(pending.wasOffline) || pending.retryCount > 0);

    try {
      if (shouldCheckConflict) {
        const freshBook = await client.getBook(bookId);
        const decision = resolveProgressConflict(
          pending,
          freshBook.readProgress,
          opts?.isBookOpen ?? this.openBookId === bookId,
          this.lastSyncedByBook[bookId]
        );

        if (decision.action === 'accept_server') {
          this.lastSyncedByBook[bookId] = {
            page: decision.serverPage,
            completed: decision.serverCompleted,
            serverLastModified: decision.serverLastModified,
          };
          delete this.pendingMap[bookId];
          delete this.conflicts[bookId];
          this.lastSyncedAt = new Date().toISOString();
          await this.persist();
          this.updateIdleStatus();
          this.emit();
          this.onProgressSynced?.(
            bookId,
            decision.serverPage,
            decision.serverCompleted,
            decision.serverLastModified
          );
          return;
        }

        if (decision.action === 'prompt_user') {
          const conflict: SyncConflict = {
            bookId,
            localPage: decision.localPage,
            localCompleted: decision.localCompleted,
            serverPage: decision.serverPage,
            serverCompleted: decision.serverCompleted,
            serverLastModified: decision.serverLastModified,
            detectedAt: new Date().toISOString(),
          };
          this.conflicts[bookId] = conflict;
          this.lastError = null;
          await this.persist();
          this.status = 'synced';
          this.emit();
          this.onConflictDetected?.(conflict);
          return;
        }
      }

      // Safe to push local update to Komga
      await client.updateReadProgress(bookId, {
        page: pending.page,
        completed: pending.completed,
      });

      // Only delete if no newer update arrived while PATCH was in flight
      const latest = this.pendingMap[bookId];
      const pushedPage = pending.page;
      const pushedCompleted = pending.completed;
      this.lastSyncedByBook[bookId] = {
        page: pushedPage,
        completed: pushedCompleted,
        serverLastModified: null,
      };
      if (latest && latest.clientUpdatedAt === pending.clientUpdatedAt) {
        delete this.pendingMap[bookId];
        delete this.conflicts[bookId];
      } else if (latest) {
        // Newer update arrived during request; reset retry & offline flags
        latest.retryCount = 0;
        latest.wasOffline = false;
      }

      this.lastSyncedAt = new Date().toISOString();
      this.lastError = null;
      await this.persist();
      this.updateIdleStatus();
      this.emit();
      this.onProgressSynced?.(bookId, pushedPage, pushedCompleted, this.lastSyncedAt);
    } catch (err) {
      if (isAuthError(err)) {
        const message =
          err instanceof Error
            ? err.message
            : 'Kirjautumistiedot vanhentuivat synkronoinnin aikana.';
        this.status = 'error';
        this.lastError = message;
        await this.persist();
        this.emit();
        this.onAuthError?.(message);
        return;
      }

      const current = this.pendingMap[bookId];
      if (current) {
        current.retryCount += 1;
        if (isNetworkError(err)) {
          current.wasOffline = true;
        }
        await this.persist();

        const backoffMs = Math.min(
          1000 * Math.pow(2, Math.min(current.retryCount, 5)),
          MAX_BACKOFF_MS
        );
        const timer = setTimeout(() => {
          this.retryTimers.delete(bookId);
          void this.flushBookNow(bookId, {
            isBookOpen: this.openBookId === bookId,
            checkConflict: true,
          });
        }, backoffMs);
        this.retryTimers.set(bookId, timer);
      }

      this.status = isNetworkError(err) ? 'offline' : 'error';
      this.lastError =
        err instanceof Error ? err.message : 'Synkronointi epäonnistui.';
      this.emit();
    }
  }

  /**
   * Flushes all queued books (e.g. when network returns or app comes to foreground).
   * Always performs conflict checks against the server before pushing queued offline updates.
   */
  async flushAllPending(): Promise<void> {
    if (this.inFlightFlush) {
      return this.inFlightFlush;
    }

    const bookIds = Object.keys(this.pendingMap);
    if (bookIds.length === 0) {
      const online = await this.isOnlineFn();
      this.status = online ? 'synced' : 'offline';
      this.emit();
      return;
    }

    const online = await this.isOnlineFn();
    if (!online) {
      this.status = 'offline';
      this.emit();
      return;
    }

    const task = (async () => {
      for (const bookId of bookIds) {
        // Skip unresolved conflicts until the user chooses
        if (this.conflicts[bookId]) continue;
        const item = this.pendingMap[bookId];
        if (!item) continue;
        await this.flushBookNow(bookId, {
          isBookOpen: this.openBookId === bookId,
          checkConflict: Boolean(item.wasOffline) || item.retryCount > 0,
        });
        if (this.status === 'error' && this.lastError?.includes('401')) {
          break;
        }
      }
    })();

    this.inFlightFlush = task;
    try {
      await task;
    } finally {
      this.inFlightFlush = null;
    }
  }

  /**
   * Resolves a detected multi-device conflict according to the user's explicit choice.
   */
  async resolveConflictChoice(
    bookId: string,
    choice: 'use_local' | 'use_server'
  ): Promise<void> {
    const conflict = this.conflicts[bookId];
    if (!conflict) {
      return;
    }

    delete this.conflicts[bookId];

    if (choice === 'use_server') {
      this.lastSyncedByBook[bookId] = {
        page: conflict.serverPage,
        completed: conflict.serverCompleted,
        serverLastModified: conflict.serverLastModified,
      };
      delete this.pendingMap[bookId];
      this.clearTimer(this.debounceTimers, bookId);
      this.clearTimer(this.retryTimers, bookId);
      await this.persist();
      this.updateIdleStatus();
      this.emit();
      this.onProgressSynced?.(
        bookId,
        conflict.serverPage,
        conflict.serverCompleted,
        conflict.serverLastModified
      );
      return;
    }

    // use_local: ensure pending entry exists with local values and force-push
    this.pendingMap[bookId] = {
      bookId,
      page: conflict.localPage,
      completed: conflict.localCompleted,
      clientUpdatedAt: new Date().toISOString(),
      baseServerLastModified: conflict.serverLastModified,
      retryCount: 0,
      wasOffline: false,
    };
    await this.persist();
    await this.flushBookNow(bookId, { forcePush: true });
  }

  /**
   * Checks a freshly fetched book's server progress against an open reader session.
   * Ignores our own in-flight or previously synced writes so single-device reading
   * never triggers false conflict banners.
   */
  detectRemoteProgressChange(params: {
    bookId: string;
    currentLocalPage: number;
    currentLocalCompleted: boolean;
    lastKnownServerLastModified: string | null;
    serverPage: number;
    serverCompleted: boolean;
    serverLastModified: string;
  }): SyncConflict | null {
    if (
      !params.serverLastModified ||
      params.serverLastModified === params.lastKnownServerLastModified
    ) {
      return null;
    }

    // Ignore while a normal online update from this device is in flight
    const pending = this.pendingMap[params.bookId];
    if (pending && !pending.wasOffline) {
      return null;
    }

    // Ignore echo of the exact progress THIS device last synced to Komga
    const lastSynced = this.lastSyncedByBook[params.bookId];
    if (
      lastSynced &&
      params.serverPage === lastSynced.page &&
      params.serverCompleted === lastSynced.completed
    ) {
      lastSynced.serverLastModified = params.serverLastModified;
      return null;
    }

    if (
      params.serverPage === params.currentLocalPage &&
      params.serverCompleted === params.currentLocalCompleted
    ) {
      this.lastSyncedByBook[params.bookId] = {
        page: params.serverPage,
        completed: params.serverCompleted,
        serverLastModified: params.serverLastModified,
      };
      return null;
    }

    const conflict: SyncConflict = {
      bookId: params.bookId,
      localPage: params.currentLocalPage,
      localCompleted: params.currentLocalCompleted,
      serverPage: params.serverPage,
      serverCompleted: params.serverCompleted,
      serverLastModified: params.serverLastModified,
      detectedAt: new Date().toISOString(),
    };

    this.conflicts[params.bookId] = conflict;
    void this.persist();
    this.emit();
    this.onConflictDetected?.(conflict);
    return conflict;
  }

  async clearAll(): Promise<void> {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    for (const timer of this.retryTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    this.retryTimers.clear();
    this.pendingMap = {};
    this.conflicts = {};
    this.status = 'synced';
    this.lastError = null;
    await this.persist();
    this.emit();
  }

  dispose(): void {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    for (const timer of this.retryTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    this.retryTimers.clear();
    this.listeners.clear();
  }
}

interface SyncStoreState extends SyncSnapshot {
  setSnapshot: (snapshot: SyncSnapshot) => void;
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  status: 'synced',
  pendingCount: 0,
  pendingMap: {},
  conflicts: {},
  lastSyncedAt: null,
  lastError: null,
  setSnapshot: (snapshot) => set(snapshot),
}));

import { KomgaApiError, type KomgaClient } from '@/api/komgaClient';
import type { BookDto } from '@/api/types';
import {
  ProgressSyncManager,
  type SyncStorageAdapter,
} from '@/sync/progressSyncManager';

function createMemoryStorage(): SyncStorageAdapter & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

function makeBook(page: number, lastModified: string, completed = false): BookDto {
  return {
    id: 'book-1',
    seriesId: 'series-1',
    seriesTitle: 'Test Series',
    libraryId: 'lib-1',
    name: 'Book 1',
    url: '/books/1.cbz',
    number: 1,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 1000,
    size: '1 KB',
    media: { status: 'READY', mediaType: 'application/x-cbz', pagesCount: 30, comment: '' },
    metadata: {
      title: 'Chapter 1',
      summary: '',
      number: '1',
      numberSort: 1,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: {
      page,
      completed,
      readDate: lastModified,
      created: lastModified,
      lastModified,
    },
  };
}

describe('ProgressSyncManager', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('debounces and coalesces rapid page turns into a single PATCH', async () => {
    const storage = createMemoryStorage();
    const updateReadProgress = jest.fn(async () => undefined);
    const mockClient = {
      updateReadProgress,
      getBook: jest.fn(async () => makeBook(10, '2026-12-26T10:00:00Z')),
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => true,
      debounceMs: 600,
    });

    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 11,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 12,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 14,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });

    expect(updateReadProgress).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(600);

    expect(updateReadProgress).toHaveBeenCalledTimes(1);
    expect(updateReadProgress).toHaveBeenCalledWith('book-1', {
      page: 14,
      completed: false,
    });
    expect(manager.getSnapshot().pendingCount).toBe(0);
    expect(manager.getSnapshot().status).toBe('synced');
    manager.dispose();
  });

  test('queues updates offline and flushes with conflict check when back online', async () => {
    const storage = createMemoryStorage();
    let online = false;
    const updateReadProgress = jest.fn(async () => undefined);
    const getBook = jest.fn(async () => makeBook(10, '2026-12-26T10:00:00Z'));

    const mockClient = {
      updateReadProgress,
      getBook,
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => online,
      debounceMs: 600,
    });

    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 15,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    await manager.flushBookNow('book-1');

    expect(updateReadProgress).not.toHaveBeenCalled();
    expect(manager.getSnapshot().status).toBe('offline');
    expect(manager.getSnapshot().pendingCount).toBe(1);

    // Come back online
    online = true;
    await manager.flushAllPending();

    expect(getBook).toHaveBeenCalledWith('book-1');
    expect(updateReadProgress).toHaveBeenCalledWith('book-1', {
      page: 15,
      completed: false,
    });
    expect(manager.getSnapshot().pendingCount).toBe(0);
    expect(manager.getSnapshot().status).toBe('synced');
    manager.dispose();
  });

  test('detects multi-device conflict when server moved while offline and resolves choice', async () => {
    const storage = createMemoryStorage();
    let online = false;
    const updateReadProgress = jest.fn(async () => undefined);
    const getBook = jest.fn(async () => makeBook(22, '2026-12-26T12:30:00Z'));
    const onConflictDetected = jest.fn();

    const mockClient = {
      updateReadProgress,
      getBook,
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => online,
      onConflictDetected,
    });

    manager.setOpenBookId('book-1');
    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 16,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    // Attempt flush while still offline so item is marked offline
    await manager.flushBookNow('book-1');

    online = true;
    await manager.flushAllPending();

    expect(updateReadProgress).not.toHaveBeenCalled();
    expect(onConflictDetected).toHaveBeenCalledTimes(1);
    expect(manager.getConflictForBook('book-1')?.serverPage).toBe(22);

    // User chooses to keep local page 16 -> force pushes to server
    await manager.resolveConflictChoice('book-1', 'use_local');
    expect(updateReadProgress).toHaveBeenCalledWith('book-1', {
      page: 16,
      completed: false,
    });
    expect(manager.getConflictForBook('book-1')).toBeNull();
    expect(manager.getSnapshot().pendingCount).toBe(0);
    manager.dispose();
  });

  test('preserves queue on 401 auth error and triggers onAuthError', async () => {
    const storage = createMemoryStorage();
    const onAuthError = jest.fn();
    const mockClient = {
      updateReadProgress: jest.fn(async () => {
        throw new KomgaApiError('Unauthorized', 401);
      }),
      getBook: jest.fn(async () => makeBook(5, '2026-12-26T10:00:00Z')),
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => true,
      onAuthError,
    });

    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 8,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    await manager.flushBookNow('book-1');

    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(manager.getSnapshot().status).toBe('error');
    expect(manager.getSnapshot().pendingCount).toBe(1);
    manager.dispose();
  });

  test('single-device sequential page turns produce zero conflicts even when server echoes lastModified', async () => {
    const storage = createMemoryStorage();
    let serverPage = 10;
    let serverLastModified = '2026-12-26T10:00:00Z';
    const onConflictDetected = jest.fn();

    const updateReadProgress = jest.fn(async (_id: string, body: { page?: number }) => {
      serverPage = body.page ?? serverPage;
      serverLastModified = `2026-12-26T10:00:0${serverPage}Z`;
    });
    const getBook = jest.fn(async () => makeBook(serverPage, serverLastModified));

    const mockClient = {
      updateReadProgress,
      getBook,
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => true,
      debounceMs: 600,
      onConflictDetected,
    });

    manager.setOpenBookId('book-1');
    manager.recordKnownServerState('book-1', makeBook(10, '2026-12-26T10:00:00Z').readProgress);

    for (const p of [11, 12, 13]) {
      await manager.enqueueProgress({
        bookId: 'book-1',
        page: p,
        completed: false,
        // Intentionally pass stale initial baseServerLastModified just like a reader session
        baseServerLastModified: '2026-12-26T10:00:00Z',
      });
      await jest.advanceTimersByTimeAsync(600);
      await manager.flushAllPending();

      const conflict = manager.detectRemoteProgressChange({
        bookId: 'book-1',
        currentLocalPage: p,
        currentLocalCompleted: false,
        lastKnownServerLastModified: '2026-12-26T10:00:00Z',
        serverPage,
        serverCompleted: false,
        serverLastModified,
      });
      expect(conflict).toBeNull();
    }

    expect(onConflictDetected).not.toHaveBeenCalled();
    expect(manager.getConflictForBook('book-1')).toBeNull();
    manager.dispose();
  });

  test('detectRemoteProgressChange ignores in-flight online update on same device', async () => {
    const storage = createMemoryStorage();
    const onConflictDetected = jest.fn();
    const mockClient = {
      updateReadProgress: jest.fn(async () => undefined),
      getBook: jest.fn(async () => makeBook(11, '2026-12-26T10:00:05Z')),
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => true,
      onConflictDetected,
    });

    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 12,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });

    const conflict = manager.detectRemoteProgressChange({
      bookId: 'book-1',
      currentLocalPage: 12,
      currentLocalCompleted: false,
      lastKnownServerLastModified: '2026-12-26T10:00:00Z',
      serverPage: 11,
      serverCompleted: false,
      serverLastModified: '2026-12-26T10:00:05Z',
    });

    expect(conflict).toBeNull();
    expect(onConflictDetected).not.toHaveBeenCalled();
    manager.dispose();
  });

  test('offline reading followed by reconnect pushes cleanly when server still has our last synced page', async () => {
    const storage = createMemoryStorage();
    let online = false;
    const onConflictDetected = jest.fn();
    const updateReadProgress = jest.fn(async () => undefined);
    const getBook = jest.fn(async () => makeBook(10, '2026-12-26T10:05:00Z'));

    const mockClient = {
      updateReadProgress,
      getBook,
    } as unknown as KomgaClient;

    const manager = new ProgressSyncManager({
      storage,
      getClient: () => mockClient,
      isOnline: async () => online,
      onConflictDetected,
    });

    manager.setOpenBookId('book-1');
    manager.recordKnownServerState('book-1', makeBook(10, '2026-12-26T10:00:00Z').readProgress);

    await manager.enqueueProgress({
      bookId: 'book-1',
      page: 15,
      completed: false,
      baseServerLastModified: '2026-12-26T10:00:00Z',
    });
    await manager.flushBookNow('book-1');
    expect(manager.getSnapshot().status).toBe('offline');

    online = true;
    await manager.flushAllPending();

    expect(onConflictDetected).not.toHaveBeenCalled();
    expect(updateReadProgress).toHaveBeenCalledWith('book-1', {
      page: 15,
      completed: false,
    });
    manager.dispose();
  });
});

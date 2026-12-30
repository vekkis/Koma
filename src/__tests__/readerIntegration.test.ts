type EffectRecord = {
  deps: unknown[] | undefined;
  fn: () => void | (() => void);
  cleanup: (() => void) | undefined;
};

type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; ref: { current: unknown } }
  | { kind: 'memo'; value: unknown; deps: unknown[] | undefined }
  | { kind: 'effect'; record: EffectRecord };

interface MountedInstance {
  slots: HookSlot[];
  hookCursor: number;
  isRendering: boolean;
  isBatching: boolean;
  needsRerender: boolean;
  pendingEffects: Array<{ slot: Extract<HookSlot, { kind: 'effect' }> }>;
  renderFn: () => void;
}

const mockHarnessState: { activeInstance: MountedInstance | null } = {
  activeInstance: null,
};

function mockDepsEqual(prev?: unknown[], next?: unknown[]): boolean {
  if (!prev || !next || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return false;
  }
  return true;
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');

  const getSlot = <T extends HookSlot>(init: () => T): T => {
    const inst = mockHarnessState.activeInstance;
    if (!inst) {
      throw new Error('Hook called outside mounted test harness');
    }
    const idx = inst.hookCursor;
    inst.hookCursor += 1;
    if (idx >= inst.slots.length) {
      const created = init();
      inst.slots.push(created);
      return created;
    }
    return inst.slots[idx] as T;
  };

  return {
    ...actual,
    useState: (initial: unknown) => {
      const inst = mockHarnessState.activeInstance;
      const slot = getSlot(() => ({
        kind: 'state',
        value:
          typeof initial === 'function'
            ? (initial as CallableFunction)()
            : initial,
      }));
      const setState = (updater: unknown) => {
        const nextVal =
          typeof updater === 'function'
            ? (updater as CallableFunction)(slot.value)
            : updater;
        if (!Object.is(slot.value, nextVal)) {
          slot.value = nextVal;
          if (inst) {
            if (inst.isRendering || inst.isBatching) {
              inst.needsRerender = true;
            } else {
              inst.renderFn();
            }
          }
        }
      };
      return [slot.value, setState];
    },
    useRef: (initial: unknown) => {
      const slot = getSlot(() => ({ kind: 'ref', ref: { current: initial } }));
      return slot.ref;
    },
    useMemo: (factory: () => unknown, deps?: unknown[]) => {
      const slot = getSlot(() => ({
        kind: 'memo',
        value: factory(),
        deps,
      }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = factory();
        slot.deps = deps;
      }
      return slot.value;
    },
    useCallback: (fn: unknown, deps?: unknown[]) => {
      const slot = getSlot(() => ({
        kind: 'memo',
        value: fn,
        deps,
      }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = fn;
        slot.deps = deps;
      }
      return slot.value;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const inst = mockHarnessState.activeInstance;
      const slot = getSlot<Extract<HookSlot, { kind: 'effect' }>>(() => ({
        kind: 'effect',
        record: { deps: undefined, fn, cleanup: undefined },
      }));
      const shouldRun =
        !slot.record.deps || !deps || !mockDepsEqual(slot.record.deps, deps);
      if (shouldRun && inst) {
        slot.record.fn = fn;
        slot.record.deps = deps;
        inst.pendingEffects.push({ slot });
      }
    },
    useSyncExternalStore: (
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => unknown
    ) => {
      const inst = mockHarnessState.activeInstance;
      const slot = getSlot<Extract<HookSlot, { kind: 'effect' }>>(() => ({
        kind: 'effect',
        record: {
          deps: undefined,
          fn: () =>
            subscribe(() => {
              if (inst && !inst.isRendering) {
                inst.renderFn();
              }
            }),
          cleanup: undefined,
        },
      }));
      if (inst && !slot.record.deps) {
        slot.record.deps = [subscribe];
        inst.pendingEffects.push({ slot });
      }
      return getSnapshot();
    },
    useDebugValue: () => undefined,
  };
});

const mockSetHidden = jest.fn();
jest.mock('expo-navigation-bar', () => ({
  NavigationBar: {
    setHidden: (hidden: boolean) => mockSetHidden(hidden),
  },
}));

const mockRouter = {
  replace: jest.fn(),
  back: jest.fn(),
};
let mockRouteParams: { bookId: string; readlistId?: string } = {
  bookId: 'book-a',
};
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockRouteParams,
  useRouter: () => mockRouter,
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: 'StatusBar',
}));

let mockAppStateListener: ((state: string) => void) | null = null;
const mockAppStateRemove = jest.fn();
let mockWindowDims = { width: 400, height: 800, scale: 2, fontScale: 1 };

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    addEventListener: jest.fn((_event: string, cb: (s: string) => void) => {
      mockAppStateListener = cb;
      return { remove: mockAppStateRemove };
    }),
  },
  StyleSheet: {
    create: <T extends Record<string, unknown>>(s: T) => s,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  useWindowDimensions: () => mockWindowDims,
  View: 'View',
}));

jest.mock('@/components/StateViews', () => ({
  ErrorView: 'ErrorView',
  LoadingView: 'LoadingView',
}));

const mockRunAutoDownloadForSeries = jest.fn(async (_params: unknown) => 0);
jest.mock('@/downloads/autoDownload', () => ({
  runAutoDownloadForSeries: (params: unknown) =>
    mockRunAutoDownloadForSeries(params),
}));

const mockUpdateBookReadProgress = jest.fn();
const mockFlushPersist = jest.fn(async () => undefined);
jest.mock('@/downloads/downloadService', () => ({
  downloadManager: {
    updateBookReadProgress: (...args: unknown[]) =>
      mockUpdateBookReadProgress(...args),
    flushPersist: () => mockFlushPersist(),
  },
}));

const mockClearPrefetchCacheForBook = jest.fn();
const mockPrefetchLocalPages = jest.fn(async (_opts: unknown) => []);
const mockPrefetchSurroundingPages = jest.fn(async (_opts: unknown) => []);
jest.mock('@/reader/prefetchManager', () => ({
  clearPrefetchCacheForBook: (bookId: string) =>
    mockClearPrefetchCacheForBook(bookId),
  prefetchLocalPages: (opts: unknown) => mockPrefetchLocalPages(opts),
  prefetchSurroundingPages: (opts: unknown) =>
    mockPrefetchSurroundingPages(opts),
}));

jest.mock('@/sync/syncService', () => ({
  progressSyncManager: {
    setOpenBookId: jest.fn(),
    getPendingForBook: jest.fn(() => null),
    recordKnownServerState: jest.fn(),
    enqueueProgress: jest.fn(async () => undefined),
    flushBookNow: jest.fn(async () => undefined),
    detectRemoteProgressChange: jest.fn(() => null),
    resolveConflictChoice: jest.fn(async () => undefined),
  },
  queryClient: {
    fetchQuery: jest.fn(),
    invalidateQueries: jest.fn(async () => undefined),
  },
}));

const mockPagedHandle = {
  goToPage: jest.fn(),
  stepSpread: jest.fn(),
};
const mockWebtoonHandle = {
  goToPage: jest.fn(),
  scrollBy: jest.fn(),
};
const mockContinuousHandle = {
  goToBookPage: jest.fn(),
  scrollBy: jest.fn(),
};

jest.mock('@/reader/components/BookPageTurnReader', () => ({
  BookPageTurnReader: 'BookPageTurnReader',
}));
jest.mock('@/reader/components/PagedReader', () => ({
  PagedReader: 'PagedReader',
}));
jest.mock('@/reader/components/WebtoonReader', () => ({
  WebtoonReader: 'WebtoonReader',
}));
jest.mock('@/reader/components/ContinuousReader', () => ({
  ContinuousReader: 'ContinuousReader',
}));
jest.mock('@/reader/components/ReaderHud', () => ({
  ReaderHud: 'ReaderHud',
}));
jest.mock('@/reader/components/ReaderSettingsSheet', () => ({
  ReaderSettingsSheet: 'ReaderSettingsSheet',
}));

let mockClient: Record<string, jest.Mock> | null = null;
let mockBookQueryResult: {
  data?: BookDto;
  isLoading: boolean;
  error?: unknown;
  refetch: jest.Mock;
} = { isLoading: false, refetch: jest.fn() };
let mockBookPagesQueryResult: {
  data?: PageDto[];
  isLoading: boolean;
  refetch: jest.Mock;
} = { isLoading: false, refetch: jest.fn() };
let mockSeriesQueryResult: { data?: SeriesDto } = {};

jest.mock('@/hooks/useKomgaQueries', () => ({
  useKomgaClient: () => mockClient,
  useBook: () => mockBookQueryResult,
  useBookPages: () => mockBookPagesQueryResult,
  useSeries: () => mockSeriesQueryResult,
}));

import React from 'react';

import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto, PageDto, SeriesDto } from '@/api/types';
import ReaderScreen, {
  resolveAdjacentBooks,
  resolveOfflineAdjacentBooks,
} from '@/app/reader/[bookId]';
import { useDownloadStore } from '@/downloads/downloadManager';
import type { DownloadedBookRecord } from '@/downloads/types';
import { useSettingsStore } from '@/store/settingsStore';
import { useSyncStore } from '@/sync/progressSyncManager';

const {
  progressSyncManager: mockProgressSyncManager,
  queryClient: mockQueryClient,
} = jest.requireMock('@/sync/syncService') as {
  progressSyncManager: {
    setOpenBookId: jest.Mock;
    getPendingForBook: jest.Mock;
    recordKnownServerState: jest.Mock;
    enqueueProgress: jest.Mock;
    flushBookNow: jest.Mock;
    detectRemoteProgressChange: jest.Mock;
    resolveConflictChoice: jest.Mock;
  };
  queryClient: {
    fetchQuery: jest.Mock;
    invalidateQueries: jest.Mock;
  };
};

const activeUnmounts: Array<() => void> = [];

function makeBook(
  id: string,
  number: number,
  options?: {
    seriesId?: string;
    pagesCount?: number;
    numberSort?: number;
    lastModified?: string | null;
    readPage?: number;
    completed?: boolean;
  }
): BookDto {
  const pagesCount = options?.pagesCount ?? 20;
  return {
    id,
    seriesId: options?.seriesId ?? 'series-1',
    seriesTitle: 'Test Series',
    libraryId: 'lib-1',
    name: `Vol. ${number}`,
    url: `/books/${id}`,
    number,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 1000,
    size: '1 KB',
    media: {
      status: 'READY',
      mediaType: 'application/zip',
      pagesCount,
      comment: '',
    },
    metadata: {
      title: `Book ${number}`,
      summary: '',
      number: String(number),
      numberSort: options?.numberSort ?? number,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress:
      options?.lastModified !== null &&
      (options?.lastModified !== undefined ||
        options?.readPage !== undefined ||
        options?.completed !== undefined)
        ? {
            page: options?.readPage ?? 1,
            completed: options?.completed ?? false,
            readDate: options?.lastModified ?? '2026-01-01T00:00:00Z',
            created: options?.lastModified ?? '2026-01-01T00:00:00Z',
            lastModified: options?.lastModified ?? '2026-01-01T00:00:00Z',
          }
        : null,
  };
}

function makePages(count: number): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `${String(idx + 1).padStart(3, '0')}.jpg`,
    mediaType: 'image/jpeg',
    width: 1000,
    height: 1500,
  }));
}

function makeDownloadedBook(
  book: BookDto,
  pages: PageDto[],
  status: DownloadedBookRecord['status'] = 'completed'
): DownloadedBookRecord {
  const pageUris: Record<number, string> = {};
  for (const p of pages) {
    pageUris[p.number] = `file:///books/${book.id}/page_${p.number}.img`;
  }
  return {
    bookId: book.id,
    seriesId: book.seriesId,
    seriesTitle: book.seriesTitle,
    bookTitle: book.metadata.title,
    bookNumber: book.number,
    pagesCount: pages.length,
    status,
    downloadedPages: status === 'completed' ? pages.length : 0,
    sizeBytes: 5000,
    coverUri: null,
    pageUris,
    seriesReadingDirection: 'LEFT_TO_RIGHT',
    bookSnapshot: book,
    pagesSnapshot: pages,
    downloadedAt: '2026-01-01T00:00:00Z',
  };
}

function mountReaderScreen() {
  let latestTree: React.ReactElement<Record<string, unknown>> | null = null;
  const instance: MountedInstance = {
    slots: [],
    hookCursor: 0,
    isRendering: false,
    isBatching: false,
    needsRerender: false,
    pendingEffects: [],
    renderFn: () => {
      runRender();
    },
  };

  function flushEffects() {
    let guard = 0;
    while (instance.pendingEffects.length > 0 && guard < 25) {
      guard += 1;
      const batch = instance.pendingEffects.splice(0, instance.pendingEffects.length);
      instance.isBatching = true;
      try {
        for (const next of batch) {
          if (next.slot.record.cleanup) {
            next.slot.record.cleanup();
          }
          const cleanup = next.slot.record.fn();
          next.slot.record.cleanup =
            typeof cleanup === 'function' ? cleanup : undefined;
        }
      } finally {
        instance.isBatching = false;
      }
      if (instance.needsRerender) {
        instance.needsRerender = false;
        runRender();
      }
    }
  }

  function attachRefs(node: unknown) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) attachRefs(item);
      return;
    }
    const el = node as React.ReactElement<Record<string, unknown>> & {
      ref?: { current: unknown } | null;
    };
    const targetRef =
      (el.props?.ref as { current: unknown } | undefined) ?? el.ref;
    if (targetRef && typeof targetRef === 'object') {
      if (el.type === 'PagedReader') targetRef.current = mockPagedHandle;
      if (el.type === 'WebtoonReader') targetRef.current = mockWebtoonHandle;
      if (el.type === 'ContinuousReader') targetRef.current = mockContinuousHandle;
    }
    if (el.props && 'children' in el.props) {
      attachRefs(el.props.children);
    }
  }

  function runRender() {
    instance.hookCursor = 0;
    instance.isRendering = true;
    mockHarnessState.activeInstance = instance;
    try {
      latestTree = ReaderScreen() as React.ReactElement<Record<string, unknown>>;
    } finally {
      instance.isRendering = false;
      mockHarnessState.activeInstance = null;
    }
    attachRefs(latestTree);
    flushEffects();
    return latestTree;
  }

  runRender();

  const handle = {
    rerender: () => runRender(),
    tree: () => latestTree!,
    unmount: () => {
      for (const slot of instance.slots) {
        if (slot.kind === 'effect' && slot.record.cleanup) {
          slot.record.cleanup();
          slot.record.cleanup = undefined;
        }
      }
    },
  };
  activeUnmounts.push(handle.unmount);
  return handle;
}

function findByType(
  node: unknown,
  typeName: string
): React.ReactElement<Record<string, unknown>> | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findByType(item, typeName);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (el.type === typeName) return el;
  if (el.props && 'children' in el.props) {
    return findByType(el.props.children, typeName);
  }
  return undefined;
}

async function flushMicrotasks() {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

describe('Offline & online adjacent book resolution', () => {
  test('resolveOfflineAdjacentBooks sorts by numberSort and filters by seriesId & completed status', () => {
    const b1 = makeBook('b1', 1, { numberSort: 1 });
    const b2 = makeBook('b2', 2, { numberSort: 2 });
    const b3 = makeBook('b3', 3, { numberSort: 3 });
    const bIncomplete = makeBook('b2b', 2, { numberSort: 2.5 });
    const bOtherSeries = makeBook('other', 1, {
      seriesId: 'series-2',
      numberSort: 1,
    });

    const books: Record<string, DownloadedBookRecord> = {
      b3: makeDownloadedBook(b3, makePages(5), 'completed'),
      b1: makeDownloadedBook(b1, makePages(5), 'completed'),
      b2b: makeDownloadedBook(bIncomplete, makePages(5), 'error'),
      b2: makeDownloadedBook(b2, makePages(5), 'completed'),
      other: makeDownloadedBook(bOtherSeries, makePages(5), 'completed'),
    };

    expect(resolveOfflineAdjacentBooks(books, b1)).toEqual({
      prevBook: null,
      nextBook: b2,
    });
    expect(resolveOfflineAdjacentBooks(books, b2)).toEqual({
      prevBook: b1,
      nextBook: b3,
    });
    expect(resolveOfflineAdjacentBooks(books, b3)).toEqual({
      prevBook: b2,
      nextBook: null,
    });

    // When current book itself is not downloaded, compares numberSort
    const bOnlineMid = makeBook('b-mid', 2, { numberSort: 1.5 });
    expect(resolveOfflineAdjacentBooks(books, bOnlineMid)).toEqual({
      prevBook: b1,
      nextBook: b2,
    });
  });

  test('resolveAdjacentBooks handles offline fallback, network errors, authoritative 404 null, and readlists', async () => {
    const b1 = makeBook('b1', 1);
    const b2 = makeBook('b2', 2);
    const downloadedBooks = {
      b1: makeDownloadedBook(b1, makePages(3), 'completed'),
      b2: makeDownloadedBook(b2, makePages(3), 'completed'),
    };

    // Offline (client = null) in series -> uses downloaded books
    await expect(
      resolveAdjacentBooks({ client: null, book: b1, downloadedBooks })
    ).resolves.toEqual({ prevBook: null, nextBook: b2 });

    // Offline (client = null) in readlist -> does NOT fall back to series downloads
    await expect(
      resolveAdjacentBooks({
        client: null,
        book: b1,
        readlistId: 'rl-1',
        downloadedBooks,
      })
    ).resolves.toEqual({ prevBook: null, nextBook: null });

    // Online network failure -> falls back to downloaded books
    const failingClient = {
      getPreviousBook: jest.fn(async () => {
        throw new Error('Network error');
      }),
      getNextBook: jest.fn(async () => {
        throw new Error('Network error');
      }),
    } as unknown as KomgaClient;
    await expect(
      resolveAdjacentBooks({
        client: failingClient,
        book: b1,
        downloadedBooks,
      })
    ).resolves.toEqual({ prevBook: null, nextBook: b2 });

    // Server returns 404 null -> respects authoritative end of series
    const endClient = {
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async () => null),
    } as unknown as KomgaClient;
    await expect(
      resolveAdjacentBooks({
        client: endClient,
        book: b1,
        downloadedBooks,
      })
    ).resolves.toEqual({ prevBook: null, nextBook: null });
  });
});

describe('ReaderScreen integration (R1, R2, R3)', () => {
  afterEach(() => {
    while (activeUnmounts.length > 0) {
      activeUnmounts.pop()?.();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockAppStateListener = null;
    mockRouteParams = { bookId: 'book-a' };
    mockWindowDims = { width: 400, height: 800, scale: 2, fontScale: 1 };

    useSettingsStore.setState({
      defaultDirection: 'LTR',
      spreadMode: 'auto',
      separateCover: true,
      fitMode: 'contain',
      continuousScroll: false,
      backgroundTheme: 'oled',
      brightnessDim: 0,
      tapZoneLayout: 'standard',
      prefetchWifiCount: 5,
      prefetchCellularCount: 2,
      autoDownloadNextCount: 2,
      autoDownloadWifiOnly: true,
      seriesOverrides: {},
    });

    useDownloadStore.setState({
      books: {},
      totalBytes: 0,
      completedCount: 0,
      activeDownloadId: null,
    });

    useSyncStore.setState({
      status: 'synced',
      pendingCount: 0,
      pendingMap: {},
      conflicts: {},
      lastSyncedAt: null,
      lastError: null,
    });

    mockSeriesQueryResult = {
      data: {
        id: 'series-1',
        libraryId: 'lib-1',
        name: 'Test Series',
        url: '/series/series-1',
        created: '2026-01-01T00:00:00Z',
        lastModified: '2026-01-01T00:00:00Z',
        fileLastModified: '2026-01-01T00:00:00Z',
        booksCount: 3,
        booksReadCount: 0,
        booksUnreadCount: 3,
        booksInProgressCount: 0,
        metadata: {
          status: 'ONGOING',
          title: 'Test Series',
          titleSort: 'Test Series',
          summary: '',
          readingDirection: 'LEFT_TO_RIGHT',
          publisher: '',
          ageRating: null,
          language: 'en',
          genres: [],
          tags: [],
          totalBookCount: 3,
        },
      },
    };
  });

  test('R1 & R2: measures root onLayout viewport for landscape taps and updates NavigationBar.setHidden with HUD/settings state', async () => {
    const bookA = makeBook('book-a', 1, {
      pagesCount: 10,
      lastModified: '2026-01-01T01:00:00Z',
      readPage: 2,
    });
    const pagesA = makePages(10);

    mockClient = {
      getBook: jest.fn(async () => bookA),
      getBookPages: jest.fn(async () => pagesA),
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async () => null),
    };
    mockBookQueryResult = {
      data: bookA,
      isLoading: false,
      refetch: jest.fn(),
    };
    mockBookPagesQueryResult = {
      data: pagesA,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountReaderScreen();
    await flushMicrotasks();

    // Initially hidden when hudVisible=false and settingsOpen=false
    expect(mockSetHidden).toHaveBeenLastCalledWith(true);

    // Measure landscape viewport via root onLayout (even if windowDims reports stale portrait)
    const rootView = mounted.tree();
    (
      rootView.props.onLayout as (e: {
        nativeEvent: { layout: { width: number; height: number } };
      }) => void
    )({
      nativeEvent: { layout: { width: 920, height: 420 } },
    });

    const pagedEl = findByType(mounted.tree(), 'PagedReader')!;
    expect(pagedEl).toBeDefined();
    expect(pagedEl.props.width).toBe(920);
    expect(pagedEl.props.height).toBe(420);

    // Side tap at right edge in 920x420 landscape -> 'next' -> stepSpread(1)
    (pagedEl.props.onTap as (x: number, y: number) => void)(860, 210);
    expect(mockPagedHandle.stepSpread).toHaveBeenCalledWith(1);

    // Center tap toggles HUD -> NavigationBar.setHidden(false)
    (pagedEl.props.onTap as (x: number, y: number) => void)(460, 210);
    expect(mockSetHidden).toHaveBeenLastCalledWith(false);

    // Opening settings sheet keeps NavigationBar visible even if HUD toggles off
    const hudEl = findByType(mounted.tree(), 'ReaderHud')!;
    (hudEl.props.onOpenSettings as () => void)();
    expect(mockSetHidden).toHaveBeenLastCalledWith(false);

    (pagedEl.props.onTap as (x: number, y: number) => void)(460, 210);
    expect(mockSetHidden).toHaveBeenLastCalledWith(false);

    // Closing settings while HUD is hidden hides NavigationBar again
    const sheetEl = findByType(mounted.tree(), 'ReaderSettingsSheet')!;
    (sheetEl.props.onClose as () => void)();
    expect(mockSetHidden).toHaveBeenLastCalledWith(true);

    mounted.unmount();
    expect(mockSetHidden).toHaveBeenLastCalledWith(false);
  });

  test('R3: routes ContinuousReader across LTR/RTL/WEBTOON, preloads & pre-warms Book B, isolates baseServerLastModified, marks Book A completed, handles backscroll, and flushes all touched books', async () => {
    const bookA = makeBook('book-a', 1, {
      pagesCount: 20,
      lastModified: '2026-01-01T10:00:00Z',
      readPage: 16,
    });
    const bookB = makeBook('book-b', 2, {
      pagesCount: 15,
      lastModified: '2026-01-02T12:00:00Z',
      readPage: 1,
    });
    const pagesA = makePages(20);
    const pagesB = makePages(15);

    useSettingsStore.setState({ continuousScroll: true });

    mockClient = {
      getBook: jest.fn(async (id: string) => (id === 'book-a' ? bookA : bookB)),
      getBookPages: jest.fn(async (id: string) =>
        id === 'book-a' ? pagesA : pagesB
      ),
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookB : null
      ),
    };
    mockQueryClient.fetchQuery.mockImplementation(
      async (opts: { queryFn: () => Promise<PageDto[]> }) => opts.queryFn()
    );
    mockBookQueryResult = {
      data: bookA,
      isLoading: false,
      refetch: jest.fn(),
    };
    mockBookPagesQueryResult = {
      data: pagesA,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountReaderScreen();
    await flushMicrotasks();

    // Root onLayout sets landscape dims
    (
      mounted.tree().props.onLayout as (e: {
        nativeEvent: { layout: { width: number; height: number } };
      }) => void
    )({
      nativeEvent: { layout: { width: 840, height: 400 } },
    });

    // Verify ContinuousReader renders with direction & preloaded Book B
    let continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl).toBeDefined();
    expect(continuousEl.props.width).toBe(840);
    expect(continuousEl.props.height).toBe(400);
    expect(continuousEl.props.direction).toBe('LTR');
    expect(
      (continuousEl.props.segments as Array<{ book: BookDto }>).map(
        (s) => s.book.id
      )
    ).toEqual(['book-a', 'book-b']);
    expect(mockProgressSyncManager.recordKnownServerState).toHaveBeenCalledWith(
      'book-b',
      bookB.readProgress
    );

    // Within <= 4 pages of Book A's end -> pre-warms Book B pages 1..ahead (currentPage: 0)
    expect(mockPrefetchSurroundingPages).toHaveBeenCalledWith(
      expect.objectContaining({
        bookId: 'book-b',
        currentPage: 0,
        totalPages: 15,
      })
    );

    // Verify ContinuousReader also renders when direction is RTL or WEBTOON
    useSettingsStore.getState().setSeriesOverride('series-1', {
      readingDirection: 'WEBTOON',
    });
    mounted.rerender();
    continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl).toBeDefined();
    expect(continuousEl.props.direction).toBe('WEBTOON');

    // Landscape/WEBTOON tap routes to continuousRef.scrollBy(Math.round(height * 0.75))
    (continuousEl.props.onTap as (c: { x: number; y: number }) => void)({
      x: 420,
      y: 380,
    });
    expect(mockContinuousHandle.scrollBy).toHaveBeenCalledWith(300);

    // Restore LTR and cross from Book A into Book B page 1
    useSettingsStore.getState().setSeriesOverride('series-1', {
      readingDirection: 'LTR',
    });
    mounted.rerender();
    continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;

    mockProgressSyncManager.enqueueProgress.mockClear();
    mockProgressSyncManager.flushBookNow.mockClear();
    mockUpdateBookReadProgress.mockClear();
    mockRunAutoDownloadForSeries.mockClear();

    (
      continuousEl.props.onPositionChange as (pos: {
        bookId: string;
        pageNumber: number;
      }) => void
    )({ bookId: 'book-b', pageNumber: 1 });
    await flushMicrotasks();

    // Book A marked completed using Book A's baseServerLastModified
    expect(mockUpdateBookReadProgress).toHaveBeenCalledWith('book-a', 20, true);
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-a',
      page: 20,
      completed: true,
      baseServerLastModified: '2026-01-01T10:00:00Z',
    });
    expect(mockProgressSyncManager.flushBookNow).toHaveBeenCalledWith(
      'book-a',
      { isBookOpen: false }
    );

    // Active book switched to Book B using Book B's isolated baseServerLastModified
    expect(mockProgressSyncManager.setOpenBookId).toHaveBeenLastCalledWith(
      'book-b'
    );
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-b',
      page: 1,
      completed: false,
      baseServerLastModified: '2026-01-02T12:00:00Z',
    });
    expect(mockRunAutoDownloadForSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId: 'series-1',
        afterBookId: 'book-b',
      })
    );

    // ReaderHud reflects Book B context
    let hudEl = findByType(mounted.tree(), 'ReaderHud')!;
    expect(hudEl.props.bookId).toBe('book-b');
    expect(hudEl.props.title).toBe('Book 2');
    expect(hudEl.props.currentPage).toBe(1);
    expect(hudEl.props.totalPages).toBe(15);
    expect(hudEl.props.hasPreviousBook).toBe(true);
    expect(hudEl.props.hasNextBook).toBe(false);

    // ReaderHud seek uses continuousRef.goToBookPage('book-b', 5, false)
    (hudEl.props.onSeekPage as (p: number) => void)(5);
    expect(mockContinuousHandle.goToBookPage).toHaveBeenCalledWith(
      'book-b',
      5,
      false
    );

    // ReaderHud onPreviousBook jumps in-stream to Book A via goToBookPage (no router.replace!)
    (hudEl.props.onPreviousBook as () => void)();
    expect(mockContinuousHandle.goToBookPage).toHaveBeenCalledWith(
      'book-a',
      1,
      true
    );
    expect(mockRouter.replace).not.toHaveBeenCalled();

    // Scrolling back up into Book A switches activeBook back to Book A
    (
      continuousEl.props.onPositionChange as (pos: {
        bookId: string;
        pageNumber: number;
      }) => void
    )({ bookId: 'book-a', pageNumber: 19 });
    await flushMicrotasks();
    hudEl = findByType(mounted.tree(), 'ReaderHud')!;
    expect(hudEl.props.bookId).toBe('book-a');
    expect(hudEl.props.currentPage).toBe(19);

    // AppState background flushes ALL touched segment books (book-a and book-b)
    mockProgressSyncManager.flushBookNow.mockClear();
    mockAppStateListener?.('background');
    await flushMicrotasks();
    expect(mockFlushPersist).toHaveBeenCalled();
    expect(mockProgressSyncManager.flushBookNow).toHaveBeenCalledWith(
      'book-a',
      { isBookOpen: false }
    );
    expect(mockProgressSyncManager.flushBookNow).toHaveBeenCalledWith(
      'book-b',
      { isBookOpen: false }
    );

    // Unmount clears prefetch caches for all loaded segments
    mounted.unmount();
    expect(mockClearPrefetchCacheForBook).toHaveBeenCalledWith('book-a');
    expect(mockClearPrefetchCacheForBook).toHaveBeenCalledWith('book-b');
  });

  test('R3: preserves (activeBook.id, currentPage) when toggling continuousScroll OFF/ON mid-read and resolves offline next-book locally', async () => {
    const bookA = makeBook('book-a', 1, { pagesCount: 10, readPage: 7 });
    const bookB = makeBook('book-b', 2, { pagesCount: 12, readPage: 1 });
    const pagesA = makePages(10);
    const pagesB = makePages(12);

    const dlA = makeDownloadedBook(bookA, pagesA, 'completed');
    const dlB = makeDownloadedBook(bookB, pagesB, 'completed');

    useDownloadStore.setState({
      books: { 'book-a': dlA, 'book-b': dlB },
      totalBytes: 10_000,
      completedCount: 2,
      activeDownloadId: null,
    });

    // Offline (client = null) + continuousScroll ON
    mockClient = null;
    useSettingsStore.setState({ continuousScroll: true });
    mockBookQueryResult = { data: undefined, isLoading: false, refetch: jest.fn() };
    mockBookPagesQueryResult = {
      data: undefined,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountReaderScreen();
    await flushMicrotasks();

    // Offline Book A at page 7 triggers preload of downloaded Book B (no network fetch!)
    let continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl).toBeDefined();
    expect(
      (continuousEl.props.segments as Array<{ book: BookDto }>).map(
        (s) => s.book.id
      )
    ).toEqual(['book-a', 'book-b']);
    expect(mockQueryClient.fetchQuery).not.toHaveBeenCalled();
    expect(mockPrefetchLocalPages).toHaveBeenCalledWith(
      expect.objectContaining({
        bookId: 'book-b',
        currentPage: 0,
        totalPages: 12,
      })
    );

    // Move into Book B page 4
    (
      continuousEl.props.onPositionChange as (pos: {
        bookId: string;
        pageNumber: number;
      }) => void
    )({ bookId: 'book-b', pageNumber: 4 });
    await flushMicrotasks();

    // Toggle continuousScroll OFF mid-read -> PagedReader mounts at (book-b, page 4)
    useSettingsStore.getState().setContinuousScroll(false);
    mounted.rerender();

    const pagedEl = findByType(mounted.tree(), 'PagedReader')!;
    expect(pagedEl).toBeDefined();
    expect(pagedEl.props.bookId).toBe('book-b');
    expect(pagedEl.props.initialPage).toBe(4);

    // Toggle continuousScroll back ON -> ContinuousReader remounts anchored at (book-b, page 4)
    useSettingsStore.getState().setContinuousScroll(true);
    mounted.rerender();

    continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl).toBeDefined();
    expect(continuousEl.props.initialBookId).toBe('book-b');
    expect(continuousEl.props.initialPage).toBe(4);

    // Back button flushes touched books and navigates back
    const hudEl = findByType(mounted.tree(), 'ReaderHud')!;
    (hudEl.props.onBack as () => void)();
    await flushMicrotasks();
    expect(mockProgressSyncManager.flushBookNow).toHaveBeenCalledWith(
      'book-a',
      { isBookOpen: false }
    );
    expect(mockProgressSyncManager.flushBookNow).toHaveBeenCalledWith(
      'book-b',
      { isBookOpen: false }
    );
    expect(mockRouter.back).toHaveBeenCalled();

    mounted.unmount();
  });

  test('R3: handles next-book fetch error + onRetryNextBook and guards 0-page appended books safely', async () => {
    const bookA = makeBook('book-a', 1, { pagesCount: 10, readPage: 6 });
    const bookBEmpty = makeBook('book-b-empty', 2, { pagesCount: 0 });
    const bookC = makeBook('book-c', 3, { pagesCount: 10 });
    const pagesA = makePages(10);
    const pagesC = makePages(10);

    useSettingsStore.setState({ continuousScroll: true });

    let shouldFailNextPages = true;
    mockClient = {
      getBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookA : id === 'book-b-empty' ? bookBEmpty : bookC
      ),
      getBookPages: jest.fn(async (id: string) => {
        if (id === 'book-a') return pagesA;
        if (id === 'book-b-empty') {
          if (shouldFailNextPages) {
            throw new Error('Connection lost');
          }
          return [];
        }
        return pagesC;
      }),
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookBEmpty : id === 'book-b-empty' ? bookC : null
      ),
    };
    mockQueryClient.fetchQuery.mockImplementation(
      async (opts: { queryFn: () => Promise<PageDto[]> }) => opts.queryFn()
    );
    mockBookQueryResult = {
      data: bookA,
      isLoading: false,
      refetch: jest.fn(),
    };
    mockBookPagesQueryResult = {
      data: pagesA,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountReaderScreen();
    await flushMicrotasks();

    let continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl.props.nextBookError).toBe('Connection lost');
    expect(
      (continuousEl.props.segments as Array<{ book: BookDto }>).map(
        (s) => s.book.id
      )
    ).toEqual(['book-a']);

    // Retry loads 0-page book safely without crashing or infinite looping
    shouldFailNextPages = false;
    (continuousEl.props.onRetryNextBook as () => void)();
    await flushMicrotasks();

    continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(continuousEl.props.nextBookError).toBeNull();
    expect(
      (continuousEl.props.segments as Array<{ book: BookDto }>).map(
        (s) => s.book.id
      )
    ).toEqual(['book-a', 'book-b-empty']);

    // Scrolling onto 0-page middle book resets ReaderHud currentPage to 0 and preloads Book C
    (
      continuousEl.props.onPositionChange as (pos: {
        bookId: string;
        pageNumber: number;
      }) => void
    )({ bookId: 'book-b-empty', pageNumber: 1 });
    await flushMicrotasks();

    const hudEl = findByType(mounted.tree(), 'ReaderHud')!;
    expect(hudEl.props.bookId).toBe('book-b-empty');
    expect(hudEl.props.currentPage).toBe(0);
    expect(hudEl.props.totalPages).toBe(0);

    continuousEl = findByType(mounted.tree(), 'ContinuousReader')!;
    expect(
      (continuousEl.props.segments as Array<{ book: BookDto }>).map(
        (s) => s.book.id
      )
    ).toEqual(['book-a', 'book-b-empty', 'book-c']);

    mounted.unmount();
  });
});

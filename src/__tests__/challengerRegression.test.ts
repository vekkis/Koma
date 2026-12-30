/**
 * Challenger regression & boundary probes for R1, R2, and R3.
 */

type EffectRecord = {
  deps: unknown[] | undefined;
  fn: () => void | (() => void);
  cleanup: (() => void) | undefined;
};

type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; ref: { current: unknown } }
  | { kind: 'memo'; value: unknown; deps: unknown[] | undefined }
  | { kind: 'effect'; record: EffectRecord }
  | { kind: 'imperative'; deps: unknown[] | undefined; value: unknown };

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
    useImperativeHandle: (
      ref: ((val: unknown) => void) | { current: unknown } | null,
      create: () => unknown,
      deps?: unknown[]
    ) => {
      const slot = getSlot<Extract<HookSlot, { kind: 'imperative' }>>(() => ({
        kind: 'imperative',
        deps: undefined,
        value: undefined,
      }));
      if (!deps || !slot.deps || !mockDepsEqual(slot.deps, deps)) {
        const handle = create();
        slot.value = handle;
        slot.deps = deps;
        if (typeof ref === 'function') {
          ref(handle);
        } else if (ref && typeof ref === 'object') {
          ref.current = handle;
        }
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
    memo: (comp: unknown) => comp,
    forwardRef: (comp: unknown) => comp,
  };
});

const mockCapturedTapConfigs: Array<Record<string, unknown>> = [];
const mockCapturedPanConfigs: Array<Record<string, unknown>> = [];

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: 'GestureDetector',
  useTapGesture: (config: Record<string, unknown>) => {
    mockCapturedTapConfigs.push(config);
    return { kind: 'tap', config };
  },
  usePanGesture: (config: Record<string, unknown>) => {
    mockCapturedPanConfigs.push(config);
    return { kind: 'pan', config };
  },
  usePinchGesture: (config: Record<string, unknown>) => ({
    kind: 'pinch',
    config,
  }),
  useExclusiveGestures: (...gestures: unknown[]) => ({
    kind: 'exclusive',
    gestures,
  }),
  useSimultaneousGestures: (...gestures: unknown[]) => ({
    kind: 'simultaneous',
    gestures,
  }),
}));

jest.mock('react-native-reanimated', () => {
  const mockReact = require('react');
  return {
    __esModule: true,
    default: { View: 'AnimatedView' },
    useSharedValue: (val: unknown) => {
      const ref = mockReact.useRef({ value: val });
      return ref.current;
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (val: unknown) => val,
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));

jest.mock('expo-image', () => ({
  Image: 'ExpoImage',
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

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

let mockWindowDims = { width: 400, height: 800, scale: 2, fontScale: 1 };
let mockSafeInsets = { top: 28, right: 0, bottom: 48, left: 0 };
const mockScrollToIndexSpy = jest.fn();
const mockScrollToOffsetSpy = jest.fn();

jest.mock('react-native-safe-area-context', () => {
  const mockReact = require('react');
  return {
    SafeAreaProvider: ({
      children,
      initialMetrics,
    }: {
      children?: React.ReactNode;
      initialMetrics?: unknown;
    }) => mockReact.createElement('SafeAreaProvider', { initialMetrics }, children),
    useSafeAreaInsets: () => mockSafeInsets,
  };
});

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  FlatList: 'FlatList',
  Modal: 'Modal',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Switch: 'Switch',
  Text: 'Text',
  View: 'View',
  ActivityIndicator: 'ActivityIndicator',
  Animated: {
    Value: function (this: { _v: number }, v: number) {
      this._v = v;
    },
    timing: () => ({ start: jest.fn() }),
    View: 'AnimatedView',
  },
  PanResponder: {
    create: () => ({ panHandlers: {} }),
  },
  StyleSheet: {
    create: <T extends Record<string, unknown>>(s: T) => s,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    flatten: (style: unknown) => {
      if (!style) return {};
      if (!Array.isArray(style)) return style;
      return Object.assign({}, ...style.filter(Boolean));
    },
  },
  useWindowDimensions: () => mockWindowDims,
}));

jest.mock('@/components/StateViews', () => ({
  ErrorView: 'ErrorView',
  LoadingView: 'LoadingView',
}));

jest.mock('@/components/SyncStatusBadge', () => ({
  SyncStatusBadge: 'SyncStatusBadge',
}));

jest.mock('@/downloads/autoDownload', () => ({
  runAutoDownloadForSeries: jest.fn(async () => 0),
}));

jest.mock('@/downloads/downloadService', () => ({
  downloadManager: {
    updateBookReadProgress: jest.fn(),
    flushPersist: jest.fn(async () => undefined),
  },
}));

jest.mock('@/reader/prefetchManager', () => ({
  clearPrefetchCacheForBook: jest.fn(),
  prefetchLocalPages: jest.fn(async () => []),
  prefetchSurroundingPages: jest.fn(async () => []),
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

import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { BookDto, PageDto, SeriesDto } from '@/api/types';
import ReaderScreen, {
  resolveOfflineAdjacentBooks,
} from '@/app/reader/[bookId]';
import { useDownloadStore } from '@/downloads/downloadManager';
import type { DownloadedBookRecord } from '@/downloads/types';
import {
  ContinuousReader,
  type ContinuousReaderHandle,
  type ContinuousReaderProps,
} from '@/reader/components/ContinuousReader';
import { PagedReader, type PagedReaderHandle } from '@/reader/components/PagedReader';
import { ReaderHud } from '@/reader/components/ReaderHud';
import {
  ReaderSettingsSheet,
  ReaderSettingsSheetContent,
} from '@/reader/components/ReaderSettingsSheet';
import { ZoomablePage } from '@/reader/components/ZoomablePage';
import {
  buildContinuousStream,
  computeStreamPageHeight,
  type ContinuousBookSegment,
  findStreamIndexForBookPage,
  resolveActiveStreamPosition,
  shouldPreloadNextBook,
} from '@/reader/continuousStream';
import { buildSpreads, findSpreadIndexForPage } from '@/reader/spreadEngine';
import {
  clampTapCoordinates,
  isLandscapeViewport,
  resolveTapAction,
  tapActionToSpreadDelta,
} from '@/reader/tapZones';
import { type EffectiveReaderPrefs, useSettingsStore } from '@/store/settingsStore';
import { useSyncStore } from '@/sync/progressSyncManager';
import {
  createOrientationInsetCache,
  getBottomInsetPadding,
  getTabBarMetrics,
  resolveOrientationInsets,
} from '@/theme/safeArea';

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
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

function mountFn<TProps>(
  renderFn: (props: TProps) => React.ReactElement<Record<string, unknown>>,
  initialProps: TProps
) {
  let latestProps = initialProps;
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
    if (el.type === 'FlatList') {
      const targetRef =
        (el.props?.ref as { current: unknown } | undefined) ?? el.ref;
      if (targetRef && typeof targetRef === 'object') {
        targetRef.current = {
          scrollToIndex: mockScrollToIndexSpy,
          scrollToOffset: mockScrollToOffsetSpy,
        };
      }
    }
    if (el.props && 'children' in el.props) {
      attachRefs(el.props.children);
    }
  }

  function runRender(nextProps?: TProps) {
    if (nextProps !== undefined) {
      latestProps = nextProps;
    }
    instance.hookCursor = 0;
    instance.isRendering = true;
    mockHarnessState.activeInstance = instance;
    try {
      latestTree = renderFn(latestProps);
    } finally {
      instance.isRendering = false;
      mockHarnessState.activeInstance = null;
    }
    attachRefs(latestTree);
    flushEffects();
    return latestTree;
  }

  runRender(initialProps);

  const handle = {
    instance,
    rerender: (nextProps?: TProps) => runRender(nextProps),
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
  typeName: unknown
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

function findAllByType(
  node: unknown,
  typeName: unknown,
  acc: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) findAllByType(item, typeName, acc);
    return acc;
  }
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (el.type === typeName) acc.push(el);
  if (el.props && 'children' in el.props) {
    findAllByType(el.props.children, typeName, acc);
  }
  return acc;
}

async function flushMicrotasks() {
  for (let i = 0; i < 16; i += 1) {
    await Promise.resolve();
  }
}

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
  const pagesCount = options?.pagesCount ?? 10;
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

function makePages(
  count: number,
  width: number | null = 1000,
  height: number | null = 1500
): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `${String(idx + 1).padStart(3, '0')}.jpg`,
    mediaType: 'image/jpeg',
    width,
    height,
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

describe('Challenger R1 boundary probes', () => {
  afterEach(() => {
    while (activeUnmounts.length > 0) {
      activeUnmounts.pop()?.();
    }
  });

  beforeEach(() => {
    mockCapturedTapConfigs.length = 0;
    mockCapturedPanConfigs.length = 0;
    mockScrollToIndexSpy.mockClear();
    mockScrollToOffsetSpy.mockClear();
  });

  test('extreme landscape aspect ratios & subpixel/negative/out-of-bounds tap coordinates', () => {
    // 8:1 extreme landscape foldable/ultrawide viewport
    expect(isLandscapeViewport(2400, 300)).toBe(true);
    expect(isLandscapeViewport(2400, 0)).toBe(false);
    expect(isLandscapeViewport(Number.NaN, 300)).toBe(false);

    expect(
      resolveTapAction({
        x: 671.9999, // just under 0.28 * 2400 = 672
        y: 150,
        width: 2400,
        height: 300,
        direction: 'LTR',
        layout: 'standard',
      })
    ).toBe('prev');

    expect(
      resolveTapAction({
        x: 672, // exact boundary 0.28
        y: 150,
        width: 2400,
        height: 300,
        direction: 'LTR',
        layout: 'standard',
      })
    ).toBe('toggleHud');

    expect(
      resolveTapAction({
        x: 1728.0001, // just over 0.72 * 2400 = 1728
        y: 150,
        width: 2400,
        height: 300,
        direction: 'RTL',
        layout: 'standard',
      })
    ).toBe('prev');

    // Negative and out-of-bounds coordinates clamp cleanly
    expect(clampTapCoordinates(-25.5, -100, 2400, 300)).toEqual({ x: 0, y: 0 });
    expect(clampTapCoordinates(9999, 9999, 2400, 300)).toEqual({
      x: 2400,
      y: 300,
    });

    expect(
      resolveTapAction({
        x: -12,
        y: 150,
        width: 2400,
        height: 300,
        direction: 'LTR',
        layout: 'standard',
      })
    ).toBe('prev');

    expect(
      resolveTapAction({
        x: 5000,
        y: 150,
        width: 2400,
        height: 300,
        direction: 'LTR',
        layout: 'standard',
      })
    ).toBe('next');

    // Non-finite coordinates safely fall back to toggleHud
    expect(
      resolveTapAction({
        x: Number.NaN,
        y: 150,
        width: 2400,
        height: 300,
        direction: 'LTR',
        layout: 'standard',
      })
    ).toBe('toggleHud');
    expect(
      resolveTapAction({
        x: Number.POSITIVE_INFINITY,
        y: 150,
        width: 2400,
        height: 300,
        direction: 'RTL',
        layout: 'l-shaped',
      })
    ).toBe('toggleHud');
  });

  test('portrait <-> landscape spread transitions with wide pages and rapid stepSpread at boundaries', () => {
    const pages: PageDto[] = [
      ...makePages(5, 800, 1200),
      { number: 6, fileName: '006.jpg', mediaType: 'image/jpeg', width: 2000, height: 1000 }, // wide spread
      ...makePages(4, 800, 1200).map((p, idx) => ({ ...p, number: 7 + idx })),
    ];

    const singleSpreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const doubleSpreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });

    expect(singleSpreads).toHaveLength(10);
    // Double: [1], [2,3], [4,5], [6(wide)], [7,8], [9,10] -> 6 spreads
    expect(doubleSpreads).toHaveLength(6);
    expect(findSpreadIndexForPage(doubleSpreads, 6)).toBe(3);

    const onSpreadChange = jest.fn();
    const onReachedEnd = jest.fn();
    const handleRef: React.RefObject<PagedReaderHandle | null> = { current: null };

    const mounted = mountFn(
      (props) =>
        (PagedReader as unknown as (
          p: typeof props,
          r?: React.Ref<PagedReaderHandle>
        ) => React.ReactElement<Record<string, unknown>>)(props, handleRef),
      {
        client: null,
        bookId: 'b-rapid',
        spreads: singleSpreads,
        initialPage: 1,
        direction: 'LTR' as const,
        width: 400,
        height: 800,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onSpreadChange,
        onTap: jest.fn(),
        onReachedEnd,
      }
    );

    // Rapid backward stepSpread at spread 0 clamps cleanly
    for (let i = 0; i < 5; i += 1) {
      handleRef.current!.stepSpread(-1);
    }
    expect(onSpreadChange).not.toHaveBeenCalled();
    expect(onReachedEnd).not.toHaveBeenCalled();

    // Jump to last spread and rapidly step forward past end
    handleRef.current!.goToPage(10, false);
    onSpreadChange.mockClear();
    for (let i = 0; i < 4; i += 1) {
      handleRef.current!.stepSpread(tapActionToSpreadDelta('next') as -1 | 1);
    }
    expect(onReachedEnd).toHaveBeenCalledTimes(4);
    expect(onSpreadChange).not.toHaveBeenCalled();

    // Rotate from portrait page 10 (index 9) -> landscape double spread (index 5)
    mounted.rerender({
      client: null,
      bookId: 'b-rapid',
      spreads: doubleSpreads,
      initialPage: 1,
      direction: 'LTR' as const,
      width: 1100,
      height: 700,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      onSpreadChange,
      onTap: jest.fn(),
      onReachedEnd,
    });

    onReachedEnd.mockClear();
    handleRef.current!.stepSpread(-1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(doubleSpreads[4], 4);
    handleRef.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(doubleSpreads[5], 5);
    handleRef.current!.stepSpread(1);
    expect(onReachedEnd).toHaveBeenCalledTimes(1);
  });

  test('BUG PROBE R1: zooming on spread 0, turning to spread 1 via stepSpread, and returning to spread 0 keeps ZoomablePage panGesture synchronized with PagedReader scrollEnabled', () => {
    const pages = makePages(3);
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const handleRef: React.RefObject<PagedReaderHandle | null> = { current: null };

    const mountedPaged = mountFn(
      (props) =>
        (PagedReader as unknown as (
          p: typeof props,
          r?: React.Ref<PagedReaderHandle>
        ) => React.ReactElement<Record<string, unknown>>)(props, handleRef),
      {
        client: null,
        bookId: 'b-zoom-nav',
        spreads,
        initialPage: 1,
        direction: 'LTR' as const,
        width: 920,
        height: 420,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onSpreadChange: jest.fn(),
        onTap: jest.fn(),
      }
    );

    const renderItem = mountedPaged.tree().props.renderItem as (info: {
      item: (typeof spreads)[0];
    }) => React.ReactElement<Record<string, unknown>>;

    // Mount spread 0's ZoomablePage child
    const spread0El = renderItem({ item: spreads[0] });
    const mountedZoom0 = mountFn(
      (props) =>
        (ZoomablePage as unknown as (
          p: typeof props
        ) => React.ReactElement<Record<string, unknown>>)(props),
      spread0El.props as unknown as Parameters<typeof ZoomablePage>[0]
    );

    // Double-tap zoom in on spread 0
    const doubleTap0 = mockCapturedTapConfigs.find((c) => c.numberOfTaps === 2)!;
    (doubleTap0.onActivate as (e: { x: number; y: number }) => void)({
      x: 460,
      y: 210,
    });
    expect(mountedPaged.tree().props.scrollEnabled).toBe(false);
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(
      true
    );

    // Side-tap forward -> stepSpread(1) moves to spread 1 and unlocks FlatList scrollEnabled
    handleRef.current!.stepSpread(1);
    expect(mountedPaged.tree().props.scrollEnabled).toBe(true);

    // Side-tap backward -> stepSpread(-1) returns to spread 0 while spread 0 stays mounted
    handleRef.current!.stepSpread(-1);
    const returnedSpread0El = renderItem({ item: spreads[0] });
    mountedZoom0.rerender(
      returnedSpread0El.props as unknown as Parameters<typeof ZoomablePage>[0]
    );

    const panEnabledOnSpread0 = Boolean(
      mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled
    );
    const parentScrollEnabled = Boolean(mountedPaged.tree().props.scrollEnabled);

    // Invariant: FlatList horizontal scroll and ZoomablePage single-finger pan must never both be active at once
    expect(panEnabledOnSpread0 && parentScrollEnabled).toBe(false);
  });
});

describe('Challenger R2 inset edge cases', () => {
  afterEach(() => {
    while (activeUnmounts.length > 0) {
      activeUnmounts.pop()?.();
    }
  });

  test('3-button nav portrait/landscape left/right vs gesture nav and orientation cache isolation', () => {
    expect(getTabBarMetrics({ top: 28, right: 0, bottom: 48, left: 0 })).toEqual({
      height: 106,
      paddingBottom: 48,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 0,
    });
    expect(getTabBarMetrics({ top: 24, right: 0, bottom: 0, left: 48 })).toEqual({
      height: 64,
      paddingBottom: 6,
      paddingTop: 6,
      paddingLeft: 48,
      paddingRight: 0,
    });
    expect(getTabBarMetrics({ top: 24, right: 48, bottom: 0, left: 0 })).toEqual({
      height: 64,
      paddingBottom: 6,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 48,
    });
    expect(getTabBarMetrics({ top: 28, right: 0, bottom: 24, left: 0 })).toEqual({
      height: 82,
      paddingBottom: 24,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 0,
    });

    // Portrait 48dp bottom cache must never leak into landscape
    const cache = createOrientationInsetCache();
    resolveOrientationInsets({ top: 28, right: 0, bottom: 48, left: 0 }, false, cache);
    const landscapeFirstFrame = resolveOrientationInsets(
      { top: 0, right: 0, bottom: 0, left: 0 },
      true,
      cache
    );
    expect(landscapeFirstFrame.bottom).toBe(0);

    // Modal first-frame fallback when inner useSafeAreaInsets returns all zeros
    mockWindowDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
    mockSafeInsets = { top: 28, right: 0, bottom: 48, left: 0 };
    const sheetOuter = mountFn(
      (props) =>
        (ReaderSettingsSheet as unknown as (
          p: typeof props
        ) => React.ReactElement<Record<string, unknown>>)(props),
      {
        visible: true,
        seriesId: 's1',
        prefs: {
          direction: 'LTR',
          spreadMode: 'auto',
          separateCover: true,
          fitMode: 'contain',
          pageTurnAnimation: 'slide',
          continuousScroll: false,
          backgroundTheme: 'oled',
          brightnessDim: 0,
          tapZoneLayout: 'standard',
          hasSeriesOverride: false,
        } satisfies EffectiveReaderPrefs,
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      }
    );
    const modal = findByType(sheetOuter.tree(), Modal)!;
    const provider = findByType(modal, SafeAreaProvider)!;
    expect(provider.props.initialMetrics).toEqual({
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 28, right: 0, bottom: 48, left: 0 },
    });

    mockSafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
    const sheetInner = mountFn(
      (props) =>
        (ReaderSettingsSheetContent as unknown as (
          p: typeof props
        ) => React.ReactElement<Record<string, unknown>>)(props),
      {
        prefs: {
          direction: 'LTR',
          spreadMode: 'auto',
          separateCover: true,
          fitMode: 'contain',
          pageTurnAnimation: 'slide',
          continuousScroll: false,
          backgroundTheme: 'oled',
          brightnessDim: 0,
          tapZoneLayout: 'standard',
          hasSeriesOverride: false,
        },
        fallbackInsets: { top: 28, right: 0, bottom: 48, left: 0 },
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      }
    );
    const sheetView = findAllByType(sheetInner.tree(), 'View').find(
      (v) => v.props.style && (v.props.style as Array<Record<string, unknown>>)[1]?.paddingBottom !== undefined
    )!;
    expect((sheetView.props.style as Array<Record<string, unknown>>)[1].paddingBottom).toBe(
      getBottomInsetPadding({ top: 28, right: 0, bottom: 48, left: 0 }, 20, 12)
    );
  });

  test('BUG PROBE R2: landscape display cutout (left=48) + hidden->visible gesture bar transition must preserve cached bottom=24', () => {
    const cache = createOrientationInsetCache();

    // 1. Landscape with notch on left (48) and gesture bar on bottom (24)
    const initial = resolveOrientationInsets(
      { top: 24, right: 0, bottom: 24, left: 48 },
      true,
      cache
    );
    expect(initial).toEqual({ top: 24, right: 0, bottom: 24, left: 48 });

    // 2. NavigationBar.setHidden(true) hides bottom gesture bar while notch cutout (left=48) remains
    resolveOrientationInsets(
      { top: 24, right: 0, bottom: 0, left: 48 },
      true,
      cache
    );

    // 3. NavigationBar.setHidden(false) reveals HUD on first frame before bottom=24 arrives
    const firstVisibleFrame = resolveOrientationInsets(
      { top: 24, right: 0, bottom: 0, left: 48 },
      true,
      cache
    );
    expect(firstVisibleFrame.bottom).toBe(24);
    expect(firstVisibleFrame.left).toBe(48);

    // Verify ReaderHud bottomBar retains bottom clearance across hidden -> visible transition
    mockWindowDims = { width: 844, height: 390, scale: 3, fontScale: 1 };
    mockSafeInsets = { top: 24, right: 0, bottom: 24, left: 48 };
    const hud = mountFn(
      (props) =>
        (ReaderHud as unknown as (
          p: typeof props
        ) => React.ReactElement<Record<string, unknown>>)(props),
      {
        visible: true,
        client: null,
        bookId: 'b1',
        title: 'Vol. 1',
        seriesTitle: 'Series',
        currentPage: 1,
        totalPages: 10,
        isRtl: false,
        hasPreviousBook: false,
        hasNextBook: false,
        conflict: null,
        onBack: jest.fn(),
        onOpenSettings: jest.fn(),
        onSeekPage: jest.fn(),
        onPreviousBook: jest.fn(),
        onNextBook: jest.fn(),
        onResolveConflict: jest.fn(),
      }
    );

    // Hide nav bar while cutout left=48 stays
    mockSafeInsets = { top: 24, right: 0, bottom: 0, left: 48 };
    hud.rerender({
      visible: false,
      client: null,
      bookId: 'b1',
      title: 'Vol. 1',
      seriesTitle: 'Series',
      currentPage: 1,
      totalPages: 10,
      isRtl: false,
      hasPreviousBook: false,
      hasNextBook: false,
      conflict: null,
      onBack: jest.fn(),
      onOpenSettings: jest.fn(),
      onSeekPage: jest.fn(),
      onPreviousBook: jest.fn(),
      onNextBook: jest.fn(),
      onResolveConflict: jest.fn(),
    });

    // Show HUD again before bottom=24 arrives
    hud.rerender({
      visible: true,
      client: null,
      bookId: 'b1',
      title: 'Vol. 1',
      seriesTitle: 'Series',
      currentPage: 1,
      totalPages: 10,
      isRtl: false,
      hasPreviousBook: false,
      hasNextBook: false,
      conflict: null,
      onBack: jest.fn(),
      onOpenSettings: jest.fn(),
      onSeekPage: jest.fn(),
      onPreviousBook: jest.fn(),
      onNextBook: jest.fn(),
      onResolveConflict: jest.fn(),
    });

    const bottomBar = findAllByType(hud.tree(), 'View').find((v) => {
      const s = v.props.style as Array<Record<string, unknown>> | undefined;
      return Array.isArray(s) && s[1]?.paddingBottom !== undefined;
    })!;
    expect((bottomBar.props.style as Array<Record<string, unknown>>)[1].paddingBottom).toBe(
      34
    );
  });
});

describe('Challenger R3 continuous stream & state-machine probes', () => {
  afterEach(() => {
    while (activeUnmounts.length > 0) {
      activeUnmounts.pop()?.();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { bookId: 'book-a' };
    mockWindowDims = { width: 400, height: 800, scale: 2, fontScale: 1 };
    mockSafeInsets = { top: 28, right: 0, bottom: 48, left: 0 };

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
      autoDownloadNextCount: 0,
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

  test('1-page books, missing/0/NaN image dimensions, and 6-book / 240-page stream stress', () => {
    expect(computeStreamPageHeight({ width: 0, height: 1500 }, 400)).toBe(580);
    expect(computeStreamPageHeight({ width: 1000, height: 0 }, 400)).toBe(580);
    expect(
      computeStreamPageHeight({ width: Number.NaN, height: Number.POSITIVE_INFINITY }, 400)
    ).toBe(580);

    // 1-page book triggers preload immediately
    const onePageSeg: ContinuousBookSegment = {
      book: makeBook('b1', 1, { pagesCount: 1 }),
      pages: makePages(1),
      downloadedBook: null,
    };
    const onePageStream = buildContinuousStream([onePageSeg], {
      width: 400,
      hasNextBook: true,
    });
    expect(
      shouldPreloadNextBook({
        items: onePageStream.items,
        activeBookId: 'b1',
        currentPage: 1,
        totalPages: 1,
      })
    ).toBe(true);

    // 6-book / 240-page stream stress check
    const segments: ContinuousBookSegment[] = Array.from(
      { length: 6 },
      (_, bIdx) => ({
        book: makeBook(`book-${bIdx + 1}`, bIdx + 1, { pagesCount: 40 }),
        pages: makePages(40, bIdx % 2 === 0 ? 1000 : null, bIdx % 2 === 0 ? 1500 : null),
        downloadedBook: null,
      })
    );
    const built = buildContinuousStream(segments, {
      width: 420,
      hasNextBook: false,
      isReadlist: false,
    });

    // 240 pages + 5 dividers + 1 end footer = 246 items
    expect(built.items).toHaveLength(246);
    for (let i = 1; i < built.offsets.length; i += 1) {
      expect(built.offsets[i]).toBe(built.offsets[i - 1] + built.heights[i - 1]);
    }
    const lastIdx = built.items.length - 1;
    expect(built.totalHeight).toBe(
      built.offsets[lastIdx] + built.heights[lastIdx]
    );
    expect(findStreamIndexForBookPage(built.items, 'book-6', 40)).toBe(244);
    expect(findStreamIndexForBookPage(built.items, 'book-1', 1)).toBe(0);
    expect(
      resolveActiveStreamPosition([
        { item: built.items[244], index: 244, isViewable: true },
      ])
    ).toEqual({ bookId: 'book-6', pageNumber: 40 });
  });

  test('offline multi-book series with decimal bookNumber (1.5) and unsorted keys in useDownloadStore.books', () => {
    const b1 = makeBook('b1', 1, { numberSort: 1 });
    const b15 = makeBook('b1_5', 1.5, { numberSort: 1.5 });
    const b2 = makeBook('b2', 2, { numberSort: 2 });
    const b3 = makeBook('b3', 3, { numberSort: 3 });

    // Missing numberSort on b1_5 snapshot -> falls back to book.number (1.5)
    b15.metadata.numberSort = Number.NaN;

    const unsortedBooks: Record<string, DownloadedBookRecord> = {
      b3: makeDownloadedBook(b3, makePages(3), 'completed'),
      b1_5: makeDownloadedBook(b15, makePages(3), 'completed'),
      b1: makeDownloadedBook(b1, makePages(3), 'completed'),
      b2: makeDownloadedBook(b2, makePages(3), 'completed'),
    };

    expect(resolveOfflineAdjacentBooks(unsortedBooks, b1)).toEqual({
      prevBook: null,
      nextBook: b15,
    });
    expect(resolveOfflineAdjacentBooks(unsortedBooks, b15)).toEqual({
      prevBook: b1,
      nextBook: b2,
    });
    expect(resolveOfflineAdjacentBooks(unsortedBooks, b2)).toEqual({
      prevBook: b15,
      nextBook: b3,
    });
    expect(resolveOfflineAdjacentBooks(unsortedBooks, b3)).toEqual({
      prevBook: b2,
      nextBook: null,
    });
  });

  test('legacy @sivu/settings_v1 hydration with missing or malformed continuousScroll', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: {
          defaultDirection: 'WEBTOON',
          continuousScroll: 'invalid-string',
          seriesOverrides: null,
        },
        version: 0,
      })
    );

    await useSettingsStore.persist.rehydrate();
    const state = useSettingsStore.getState();
    expect(state.defaultDirection).toBe('WEBTOON');
    expect(state.continuousScroll).toBe(false);
    expect(state.seriesOverrides).toEqual({});
  });

  test('rapid preload deduplication, Book A -> Book B -> Book A -> Book B completion & baseServerLastModified isolation', async () => {
    const bookA = makeBook('book-a', 1, {
      pagesCount: 10,
      lastModified: '2026-01-01T08:00:00Z',
      readPage: 7,
    });
    const bookB = makeBook('book-b', 2, {
      pagesCount: 10,
      lastModified: '2026-01-02T09:00:00Z',
      readPage: 1,
    });
    const pagesA = makePages(10);
    const pagesB = makePages(10);

    useSettingsStore.setState({ continuousScroll: true });

    let resolveBookBPages!: (pages: PageDto[]) => void;
    const bookBPagesPromise = new Promise<PageDto[]>((res) => {
      resolveBookBPages = res;
    });

    mockClient = {
      getBook: jest.fn(async (id: string) => (id === 'book-a' ? bookA : bookB)),
      getBookPages: jest.fn((id: string) =>
        id === 'book-a' ? Promise.resolve(pagesA) : bookBPagesPromise
      ),
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookB : null
      ),
    };
    mockQueryClient.fetchQuery.mockImplementation(
      async (opts: { queryFn: () => Promise<PageDto[]> }) => opts.queryFn()
    );
    mockBookQueryResult = { data: bookA, isLoading: false, refetch: jest.fn() };
    mockBookPagesQueryResult = {
      data: pagesA,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountFn(() => ReaderScreen() as React.ReactElement<Record<string, unknown>>, {});
    await flushMicrotasks();

    // While Book B pages fetch is pending, rapid page advances on Book A must NOT trigger duplicate fetchQuery calls
    const continuousEl = findByType(mounted.tree(), ContinuousReader)!;
    const onPos = continuousEl.props.onPositionChange as (pos: {
      bookId: string;
      pageNumber: number;
    }) => void;
    onPos({ bookId: 'book-a', pageNumber: 8 });
    onPos({ bookId: 'book-a', pageNumber: 9 });
    onPos({ bookId: 'book-a', pageNumber: 10 });
    await flushMicrotasks();
    expect(mockQueryClient.fetchQuery).toHaveBeenCalledTimes(1);

    // Resolve Book B pages and read latest onPositionChange callback (mirroring ContinuousReader.onPositionChangeRef)
    resolveBookBPages(pagesB);
    await flushMicrotasks();

    const latestOnPos = findByType(mounted.tree(), ContinuousReader)!.props
      .onPositionChange as (pos: { bookId: string; pageNumber: number }) => void;

    // Cross Book A -> Book B -> scroll back up to Book A -> cross back to Book B
    mockProgressSyncManager.enqueueProgress.mockClear();
    latestOnPos({ bookId: 'book-b', pageNumber: 1 });
    await flushMicrotasks();
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-a',
      page: 10,
      completed: true,
      baseServerLastModified: '2026-01-01T08:00:00Z',
    });
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-b',
      page: 1,
      completed: false,
      baseServerLastModified: '2026-01-02T09:00:00Z',
    });

    latestOnPos({ bookId: 'book-a', pageNumber: 9 });
    await flushMicrotasks();
    expect(findByType(mounted.tree(), ReaderHud)!.props.bookId).toBe('book-a');

    mockProgressSyncManager.enqueueProgress.mockClear();
    latestOnPos({ bookId: 'book-b', pageNumber: 2 });
    await flushMicrotasks();
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-a',
      page: 10,
      completed: true,
      baseServerLastModified: '2026-01-01T08:00:00Z',
    });
    expect(mockProgressSyncManager.enqueueProgress).toHaveBeenCalledWith({
      bookId: 'book-b',
      page: 2,
      completed: false,
      baseServerLastModified: '2026-01-02T09:00:00Z',
    });
  });

  test('BUG PROBE R3a: ContinuousReader preserves initialPage when segments start empty and populate on next render', () => {
    const segB1: ContinuousBookSegment = {
      book: makeBook('b1', 1, { pagesCount: 10 }),
      pages: makePages(10),
      downloadedBook: null,
    };
    const ref = { current: null } as React.RefObject<ContinuousReaderHandle | null>;

    const baseProps: ContinuousReaderProps = {
      segments: [],
      initialBookId: 'b1',
      initialPage: 6,
      width: 400,
      height: 800,
      isDarkTheme: true,
      hasNextBook: false,
      onPositionChange: jest.fn(),
      onTap: jest.fn(),
    };

    const mounted = mountFn(
      (props) =>
        (ContinuousReader as unknown as (
          p: ContinuousReaderProps,
          r?: React.Ref<ContinuousReaderHandle>
        ) => React.ReactElement<Record<string, unknown>>)(props, ref),
      baseProps
    );

    mounted.rerender({
      ...baseProps,
      segments: [segB1],
    });

    const flatList = findByType(mounted.tree(), 'FlatList')!;
    expect(flatList.props.initialScrollIndex).toBe(5);
  });

  test('BUG PROBE R3b: 0-page middle book B between Book A and Book C must not leave stale currentPage or block preloading Book C', async () => {
    const bookA = makeBook('book-a', 1, { pagesCount: 10, readPage: 8 });
    const bookBEmpty = makeBook('book-b-empty', 2, { pagesCount: 0 });
    const bookC = makeBook('book-c', 3, { pagesCount: 10 });
    const pagesA = makePages(10);
    const pagesC = makePages(10);

    useSettingsStore.setState({ continuousScroll: true });

    mockClient = {
      getBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookA : id === 'book-b-empty' ? bookBEmpty : bookC
      ),
      getBookPages: jest.fn(async (id: string) =>
        id === 'book-a' ? pagesA : id === 'book-b-empty' ? [] : pagesC
      ),
      getPreviousBook: jest.fn(async () => null),
      getNextBook: jest.fn(async (id: string) =>
        id === 'book-a' ? bookBEmpty : id === 'book-b-empty' ? bookC : null
      ),
    };
    mockQueryClient.fetchQuery.mockImplementation(
      async (opts: { queryFn: () => Promise<PageDto[]> }) => opts.queryFn()
    );
    mockBookQueryResult = { data: bookA, isLoading: false, refetch: jest.fn() };
    mockBookPagesQueryResult = {
      data: pagesA,
      isLoading: false,
      refetch: jest.fn(),
    };

    const mounted = mountFn(() => ReaderScreen() as React.ReactElement<Record<string, unknown>>, {});
    await flushMicrotasks();

    // Scroll onto divider for 0-page Book B
    const continuousEl = findByType(mounted.tree(), ContinuousReader)!;
    (
      continuousEl.props.onPositionChange as (pos: {
        bookId: string;
        pageNumber: number;
      }) => void
    )({ bookId: 'book-b-empty', pageNumber: 1 });
    await flushMicrotasks();

    // 1. HUD must not show stale Book A page (8) when active book is 0-page Book B
    const hud = findByType(mounted.tree(), ReaderHud)!;
    expect(hud.props.bookId).toBe('book-b-empty');
    expect(hud.props.currentPage).toBeLessThanOrEqual(1);

    // 2. Book C after 0-page Book B must be preloaded into segments
    const updatedSegments = findByType(mounted.tree(), ContinuousReader)!.props
      .segments as Array<{ book: BookDto }>;
    expect(updatedSegments.map((s) => s.book.id)).toContain('book-c');
  });
});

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
      return init();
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

const mockSafeAreaInsets = jest.fn(() => ({
  top: 28,
  right: 0,
  bottom: 48,
  left: 0,
}));

const mockResponsiveLayout = jest.fn(() => ({
  width: 390,
  height: 844,
  isTablet: false,
  isLandscape: false,
  isTabletLandscape: false,
  gridColumns: 3,
  horizontalPadding: 14,
  gridGap: 10,
  cardWidth: 114,
  railWidth: 0,
}));

let mockWindowDims = { width: 920, height: 420, scale: 2, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindowDims,
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'SafeAreaProvider',
  useSafeAreaInsets: () => mockSafeAreaInsets(),
}));

jest.mock('@/hooks/useResponsiveLayout', () => ({
  useResponsiveLayout: () => mockResponsiveLayout(),
}));

jest.mock('expo-navigation-bar', () => ({
  NavigationBar: {
    setHidden: jest.fn(),
  },
}));

const mockRouter = {
  replace: jest.fn(),
  back: jest.fn(),
  push: jest.fn(),
};

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ bookId: 'book-a' }),
  useRouter: () => mockRouter,
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: 'StatusBar',
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'ExpoImage',
}));

jest.mock('@/components/SyncStatusBadge', () => ({
  SyncStatusBadge: 'SyncStatusBadge',
}));

jest.mock('@/components/StateViews', () => ({
  ErrorView: 'ErrorView',
  LoadingView: 'LoadingView',
}));

jest.mock('@/downloads/autoDownload', () => ({
  runAutoDownloadForSeries: jest.fn(async () => 0),
}));

jest.mock('@/downloads/downloadService', () => ({
  downloadManager: {
    updateBookReadProgress: jest.fn(),
    flushPersist: jest.fn(async () => undefined),
    clearAllDownloads: jest.fn(async () => undefined),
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
    flushAllPending: jest.fn(async () => undefined),
    detectRemoteProgressChange: jest.fn(() => null),
    resolveConflictChoice: jest.fn(async () => undefined),
  },
  queryClient: {
    fetchQuery: jest.fn(),
    invalidateQueries: jest.fn(async () => undefined),
    clear: jest.fn(),
  },
}));

jest.mock('@/updater/githubUpdater', () => ({
  getCurrentAppVersion: () => '1.0.5',
}));

jest.mock('@/updater/updateStore', () => ({
  useUpdateStore: () => ({
    status: 'idle',
    availableRelease: null,
    errorMessage: null,
    progress: 0,
    checkForUpdates: jest.fn(),
    downloadAndInstall: jest.fn(),
  }),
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

let mockBookResult: {
  data?: BookDto;
  isLoading: boolean;
  error?: unknown;
  refetch: jest.Mock;
} = { isLoading: false, refetch: jest.fn() };
let mockPagesResult: {
  data?: PageDto[];
  isLoading: boolean;
  refetch: jest.Mock;
} = { isLoading: false, refetch: jest.fn() };
let mockSeriesResult: { data?: SeriesDto } = {};

jest.mock('@/hooks/useKomgaQueries', () => ({
  useKomgaClient: () => null,
  useBook: () => mockBookResult,
  useBookPages: () => mockPagesResult,
  useSeries: () => mockSeriesResult,
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { ScrollView, StyleSheet, Switch } from 'react-native';

import type { BookDto, PageDto, SeriesDto } from '@/api/types';
import SettingsScreen from '@/app/(tabs)/settings';
import LoginScreen from '@/app/login';
import ReaderScreen from '@/app/reader/[bookId]';
import { useDownloadStore } from '@/downloads/downloadManager';
import { setI18nLanguage } from '@/i18n';
import { useSettingsStore } from '@/store/settingsStore';

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const activeUnmounts: Array<() => void> = [];

function makeBook(id: string, number: number, pagesCount = 10): BookDto {
  return {
    id,
    seriesId: 'series-1',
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
      numberSort: number,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: null,
  };
}

function makePages(count: number): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `${idx + 1}.jpg`,
    mediaType: 'image/jpeg',
    width: 1000,
    height: 1500,
  }));
}

function mountComponent(renderFn: () => React.ReactNode) {
  let latestTree: React.ReactElement<Record<string, unknown>> | null = null;
  const instance: MountedInstance = {
    slots: [],
    hookCursor: 0,
    isRendering: false,
    isBatching: false,
    needsRerender: false,
    pendingEffects: [],
    renderFn: () => runRender(),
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
      latestTree = renderFn() as React.ReactElement<Record<string, unknown>>;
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

function collectElements(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  acc: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, acc);
    return acc;
  }
  if (!React.isValidElement(node)) return acc;
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (predicate(el)) acc.push(el);
  if (el.props?.children !== undefined) {
    collectElements(el.props.children as React.ReactNode, predicate, acc);
  }
  return acc;
}

function collectText(node: React.ReactNode, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: React.ReactNode }>;
    if (el.props?.children !== undefined) {
      collectText(el.props.children, out);
    }
  }
  return out;
}

describe('Black-box acceptance checklist (R1-R3)', () => {
  afterEach(() => {
    setI18nLanguage('en');
    while (activeUnmounts.length > 0) {
      activeUnmounts.pop()?.();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    setI18nLanguage('en');
    mockWindowDims = { width: 920, height: 420, scale: 2, fontScale: 1 };
    mockSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });
    mockResponsiveLayout.mockReturnValue({
      width: 390,
      height: 844,
      isTablet: false,
      isLandscape: false,
      isTabletLandscape: false,
      gridColumns: 3,
      horizontalPadding: 14,
      gridGap: 10,
      cardWidth: 114,
      railWidth: 0,
    });

    useSettingsStore.setState({
      language: 'en',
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

    mockSeriesResult = {
      data: {
        id: 'series-1',
        libraryId: 'lib-1',
        name: 'Test Series',
        url: '/series/series-1',
        created: '2026-01-01T00:00:00Z',
        lastModified: '2026-01-01T00:00:00Z',
        fileLastModified: '2026-01-01T00:00:00Z',
        booksCount: 1,
        booksReadCount: 0,
        booksUnreadCount: 1,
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
          totalBookCount: 1,
        },
      },
    };
  });

  test('R1: landscape left & right side taps turn pages in both LTR and RTL and scroll in ContinuousReader', () => {
    const book = makeBook('book-a', 1, 10);
    const pages = makePages(10);
    mockBookResult = { data: book, isLoading: false, refetch: jest.fn() };
    mockPagesResult = { data: pages, isLoading: false, refetch: jest.fn() };

    const mounted = mountComponent(() => ReaderScreen());
    (
      mounted.tree().props.onLayout as (e: {
        nativeEvent: { layout: { width: number; height: number } };
      }) => void
    )({
      nativeEvent: { layout: { width: 920, height: 420 } },
    });

    // LTR landscape: left -> -1, right -> +1
    let paged = collectElements(
      mounted.tree(),
      (el) => el.type === 'PagedReader'
    )[0];
    (paged.props.onTap as (x: number, y: number) => void)(80, 210);
    (paged.props.onTap as (x: number, y: number) => void)(840, 210);
    expect(mockPagedHandle.stepSpread).toHaveBeenNthCalledWith(1, -1);
    expect(mockPagedHandle.stepSpread).toHaveBeenNthCalledWith(2, 1);

    // RTL landscape: left -> +1, right -> -1
    mockPagedHandle.stepSpread.mockClear();
    useSettingsStore.getState().setSeriesOverride('series-1', {
      readingDirection: 'RTL',
    });
    mounted.rerender();

    paged = collectElements(
      mounted.tree(),
      (el) => el.type === 'PagedReader'
    )[0];
    (paged.props.onTap as (x: number, y: number) => void)(80, 210);
    (paged.props.onTap as (x: number, y: number) => void)(840, 210);
    expect(mockPagedHandle.stepSpread).toHaveBeenNthCalledWith(1, 1);
    expect(mockPagedHandle.stepSpread).toHaveBeenNthCalledWith(2, -1);

    // ContinuousReader in landscape RTL: left -> scrollBy(+315), right -> scrollBy(-315)
    useSettingsStore.getState().setContinuousScroll(true);
    mounted.rerender();

    const continuous = collectElements(
      mounted.tree(),
      (el) => el.type === 'ContinuousReader'
    )[0];
    expect(continuous).toBeDefined();
    (continuous.props.onTap as (coords: { x: number; y: number }) => void)({
      x: 80,
      y: 210,
    });
    (continuous.props.onTap as (coords: { x: number; y: number }) => void)({
      x: 840,
      y: 210,
    });
    expect(mockContinuousHandle.scrollBy).toHaveBeenNthCalledWith(1, 315);
    expect(mockContinuousHandle.scrollBy).toHaveBeenNthCalledWith(2, -315);
  });

  test('R2: SettingsScreen and LoginScreen apply bottom and landscape horizontal safe-area clearance', () => {
    mockSafeAreaInsets.mockReturnValue({
      top: 24,
      right: 48,
      bottom: 48,
      left: 16,
    });
    mockResponsiveLayout.mockReturnValue({
      width: 844,
      height: 390,
      isTablet: false,
      isLandscape: true,
      isTabletLandscape: false,
      gridColumns: 4,
      horizontalPadding: 14,
      gridGap: 10,
      cardWidth: 190,
      railWidth: 0,
    });

    const settingsMounted = mountComponent(() => SettingsScreen());
    const settingsScroll = collectElements(
      settingsMounted.tree(),
      (el) => el.type === ScrollView
    )[0];
    expect(
      StyleSheet.flatten(
        settingsScroll.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 16,
      paddingRight: 48,
      paddingBottom: 68,
    });

    const loginMounted = mountComponent(() => LoginScreen());
    const loginScroll = collectElements(
      loginMounted.tree(),
      (el) => el.type === ScrollView
    )[0];
    expect(
      StyleSheet.flatten(
        loginScroll.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 18,
      paddingRight: 48,
      paddingBottom: 80,
    });
  });

  test('R3 & English default UI: SettingsScreen renders English "Continuous scrolling" option, persists toggle, and contains no Finnish strings', () => {
    const mounted = mountComponent(() => SettingsScreen());
    const texts = collectText(mounted.tree());

    expect(texts).toContain('Continuous scrolling');
    expect(texts).toContain(
      'Scroll smoothly through pages and continue seamlessly into the next book'
    );

    const joined = texts.join('\n');
    expect(joined).not.toMatch(
      /Jatkuva vieritys|Seuraava kirja|Sarjan loppu|Lukulistan loppu|Yritä uudelleen/i
    );

    // Second Switch on SettingsScreen is Continuous scrolling (after separateCover)
    const switches = collectElements(
      mounted.tree(),
      (el) => el.type === Switch
    );
    expect(switches.length).toBeGreaterThanOrEqual(2);
    const continuousSwitch = switches[1];
    expect(continuousSwitch.props.value).toBe(false);

    (continuousSwitch.props.onValueChange as (v: boolean) => void)(true);
    expect(useSettingsStore.getState().continuousScroll).toBe(true);
    expect(mockedStorage.setItem).toHaveBeenCalled();
    const persisted = JSON.parse(
      mockedStorage.setItem.mock.calls.at(-1)?.[1] ?? '{}'
    );
    expect(persisted.state.continuousScroll).toBe(true);
  });

  test('R3 & i18n switching: SettingsScreen renders Finnish "Jatkuva vieritys" when language is switched to fi', () => {
    const mounted = mountComponent(() => SettingsScreen());
    expect(collectText(mounted.tree())).toContain('Continuous scrolling');

    useSettingsStore.getState().setLanguage('fi');
    mounted.rerender();

    const fiTexts = collectText(mounted.tree());
    expect(fiTexts).toContain('Jatkuva vieritys');
    expect(fiTexts).toContain(
      'Vieritä sivuja yhtäjaksoisesti kirjan läpi ja jatka saumattomasti seuraavaan kirjaan'
    );

    useSettingsStore.getState().setLanguage('en');
    mounted.rerender();
    expect(collectText(mounted.tree())).toContain('Continuous scrolling');
  });
});

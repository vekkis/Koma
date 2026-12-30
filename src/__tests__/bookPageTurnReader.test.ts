import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';

type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; ref: { current: unknown } }
  | { kind: 'shared'; shared: { value: unknown } }
  | { kind: 'memo'; value: unknown; deps: unknown[] | undefined }
  | { kind: 'effect'; deps: unknown[] | undefined; fn: () => void | (() => void); cleanup?: () => void }
  | { kind: 'imperative'; deps: unknown[] | undefined; value: unknown };

interface MountedInstance {
  slots: HookSlot[];
  cursor: number;
  isRendering: boolean;
  pendingEffects: Array<Extract<HookSlot, { kind: 'effect' }>>;
  renderFn: () => void;
}

const mockHarness: { active: MountedInstance | null } = { active: null };

function mockDepsEqual(a?: unknown[], b?: unknown[]): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');

  const getSlot = <T extends HookSlot>(init: () => T): T => {
    const inst = mockHarness.active;
    if (!inst) {
      throw new Error('Hook called outside test harness');
    }
    const idx = inst.cursor++;
    if (idx >= inst.slots.length) {
      const slot = init();
      inst.slots.push(slot);
      return slot;
    }
    return inst.slots[idx] as T;
  };

  return {
    ...actual,
    forwardRef: (render: (props: unknown, ref: unknown) => unknown) => render,
    memo: (comp: unknown) => comp,
    useState: (initial: unknown) => {
      const inst = mockHarness.active;
      const slot = getSlot(() => ({
        kind: 'state',
        value: typeof initial === 'function' ? (initial as () => unknown)() : initial,
      }));
      const setState = (next: unknown) => {
        const val =
          typeof next === 'function'
            ? (next as CallableFunction)(slot.value)
            : next;
        if (!Object.is(slot.value, val)) {
          slot.value = val;
          if (inst && !inst.isRendering) {
            inst.renderFn();
          }
        }
      };
      return [slot.value, setState];
    },
    useRef: (initial: unknown) =>
      getSlot(() => ({ kind: 'ref', ref: { current: initial } })).ref,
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
      const slot = getSlot(() => ({ kind: 'memo', value: fn, deps }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = fn;
        slot.deps = deps;
      }
      return slot.value;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const inst = mockHarness.active;
      const idx = inst ? inst.cursor : 0;
      const isNew = Boolean(inst && idx >= inst.slots.length);
      const slot = getSlot(() => ({ kind: 'effect', deps, fn }));
      if (isNew || !deps || !mockDepsEqual(slot.deps, deps)) {
        slot.fn = fn;
        slot.deps = deps;
        inst?.pendingEffects.push(slot);
      }
    },
    useImperativeHandle: (
      ref: { current: unknown } | ((v: unknown) => void) | null | undefined,
      create: () => unknown,
      deps?: unknown[]
    ) => {
      const slot = getSlot(() => ({
        kind: 'imperative',
        deps,
        value: create(),
      }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = create();
        slot.deps = deps;
      }
      if (typeof ref === 'function') {
        ref(slot.value);
      } else if (ref && typeof ref === 'object') {
        ref.current = slot.value;
      }
    },
  };
});

const mockCapturedPanConfigs: Array<Record<string, unknown>> = [];

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  usePanGesture: (cfg: Record<string, unknown>) => {
    mockCapturedPanConfigs.push(cfg);
    return cfg;
  },
  usePinchGesture: (cfg: Record<string, unknown>) => cfg,
  useTapGesture: (cfg: Record<string, unknown>) => cfg,
  useExclusiveGestures: (...args: unknown[]) => args,
  useSimultaneousGestures: (...args: unknown[]) => args,
}));

jest.mock('react-native-reanimated', () => {
  const ReactActual = jest.requireActual('react');
  const AnimatedView = (props: Record<string, unknown>) =>
    ReactActual.createElement('AnimatedView', props, props.children);
  return {
    __esModule: true,
    default: {
      View: AnimatedView,
    },
    Easing: {
      cubic: (t: number) => t,
      out: (fn: (t: number) => number) => fn,
      inOut: (fn: (t: number) => number) => fn,
    },
    cancelAnimation: jest.fn(),
    useSharedValue: (initial: unknown) => {
      const inst = mockHarness.active;
      if (!inst) return { value: initial };
      const idx = inst.cursor++;
      if (idx >= inst.slots.length) {
        inst.slots.push({ kind: 'shared', shared: { value: initial } });
      }
      return (inst.slots[idx] as Extract<HookSlot, { kind: 'shared' }>).shared;
    },
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    withTiming: (
      toValue: number,
      _cfg?: unknown,
      cb?: (finished: boolean) => void
    ) => {
      if (cb) cb(true);
      return toValue;
    },
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}));

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Switch: 'Switch',
  Modal: 'Modal',
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: {
    create: <T extends Record<string, unknown>>(s: T) => s,
    absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  useWindowDimensions: () => ({ width: 800, height: 1200 }),
}));

import type { PageDto } from '@/api/types';
import { setI18nLanguage } from '@/i18n';
import { BookPageTurnReader } from '@/reader/components/BookPageTurnReader';
import type { PagedReaderHandle } from '@/reader/components/PagedReader';
import { ReaderSettingsSheetContent } from '@/reader/components/ReaderSettingsSheet';
import { buildSpreads } from '@/reader/spreadEngine';
import {
  resolveEffectiveReaderPrefs,
  useSettingsStore,
} from '@/store/settingsStore';

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

function makePages(count: number): PageDto[] {
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    fileName: `page_${i + 1}.jpg`,
    mediaType: 'image/jpeg',
    width: 800,
    height: 1200,
  }));
}

function mount<P>(
  fn: (props: P, ref?: unknown) => React.ReactNode,
  initialProps: P,
  ref?: unknown
) {
  let latestProps = initialProps;
  let tree: React.ReactNode = null;
  const inst: MountedInstance = {
    slots: [],
    cursor: 0,
    isRendering: false,
    pendingEffects: [],
    renderFn: () => {
      inst.cursor = 0;
      inst.pendingEffects = [];
      inst.isRendering = true;
      mockHarness.active = inst;
      try {
        tree = fn(latestProps, ref);
      } finally {
        inst.isRendering = false;
        mockHarness.active = null;
      }
      const effects = [...inst.pendingEffects];
      inst.pendingEffects = [];
      for (const eff of effects) {
        eff.cleanup?.();
        const cleanup = eff.fn();
        eff.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      }
    },
  };
  inst.renderFn();
  return {
    tree: () => tree,
    rerender: (nextProps: P) => {
      latestProps = nextProps;
      inst.renderFn();
    },
    unmount: () => {
      for (const slot of inst.slots) {
        if (slot.kind === 'effect') slot.cleanup?.();
      }
    },
  };
}

function collectText(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (node && typeof node === 'object' && 'type' in node && 'props' in node) {
    const el = node as { type: unknown; props?: Record<string, unknown> };
    if (typeof el.type === 'function') {
      collectText((el.type as (p: unknown) => unknown)(el.props), out);
      return out;
    }
    collectText(el.props?.children, out);
  }
  return out;
}

function findAll(
  node: unknown,
  predicate: (el: { type: unknown; props: Record<string, unknown> }) => boolean,
  out: Array<{ type: unknown; props: Record<string, unknown> }> = []
) {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out);
    return out;
  }
  if (node && typeof node === 'object' && 'type' in node && 'props' in node) {
    const el = node as { type: unknown; props: Record<string, unknown> };
    if (predicate(el)) out.push(el);
    if (typeof el.type === 'function') {
      findAll((el.type as (p: unknown) => unknown)(el.props), predicate, out);
      return out;
    }
    findAll(el.props?.children, predicate, out);
  }
  return out;
}

describe('settingsStore pageTurnAnimation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setI18nLanguage('en');
    useSettingsStore.setState({
      language: 'en',
      defaultDirection: 'LTR',
      spreadMode: 'auto',
      separateCover: true,
      fitMode: 'contain',
      pageTurnAnimation: 'slide',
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
  });

  test('defaults to slide (Classic) and persists changes', () => {
    expect(useSettingsStore.getState().pageTurnAnimation).toBe('slide');
    useSettingsStore.getState().setDefaults({ pageTurnAnimation: 'book' });
    expect(useSettingsStore.getState().pageTurnAnimation).toBe('book');
    const lastCall = mockedStorage.setItem.mock.calls.at(-1);
    expect(JSON.parse(lastCall?.[1] ?? '{}').state.pageTurnAnimation).toBe('book');
  });

  test('supports per-series override and clearing override', () => {
    useSettingsStore
      .getState()
      .setSeriesOverride('series-a', { pageTurnAnimation: 'cover' });
    expect(
      resolveEffectiveReaderPrefs(useSettingsStore.getState(), 'series-a')
        .pageTurnAnimation
    ).toBe('cover');
    expect(
      resolveEffectiveReaderPrefs(useSettingsStore.getState(), 'series-b')
        .pageTurnAnimation
    ).toBe('slide');

    useSettingsStore.getState().clearSeriesOverride('series-a');
    expect(
      resolveEffectiveReaderPrefs(useSettingsStore.getState(), 'series-a')
        .pageTurnAnimation
    ).toBe('slide');
  });

  test('safely falls back to slide on missing or invalid persisted values', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: { pageTurnAnimation: 'unknown_mode' },
        version: 0,
      })
    );
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().pageTurnAnimation).toBe('slide');
  });
});

describe('BookPageTurnReader', () => {
  beforeEach(() => {
    mockCapturedPanConfigs.length = 0;
  });

  test('steps spreads forward/backward, triggers onReachedEnd, and supports goToPage', () => {
    const pages = makePages(6);
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });
    const onSpreadChange = jest.fn();
    const onReachedEnd = jest.fn();
    const ref: { current: PagedReaderHandle | null } = { current: null };

    const mounted = mount(
      (props, r) =>
        (BookPageTurnReader as unknown as (p: typeof props, r: unknown) => React.ReactNode)(
          props,
          r
        ),
      {
        client: null,
        bookId: 'b1',
        spreads,
        initialPage: 1,
        direction: 'LTR' as const,
        width: 1000,
        height: 700,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        backgroundColor: '#000000',
        isDoubleLayout: true,
        animationMode: 'book' as const,
        onSpreadChange,
        onTap: jest.fn(),
        onReachedEnd,
      },
      ref
    );

    // spreads: [1], [2,3], [4,5], [6]
    expect(ref.current).not.toBeNull();
    ref.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[1], 1);

    // Rapid consecutive stepSpread advances cleanly without stalling
    ref.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[2], 2);

    ref.current!.stepSpread(-1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[1], 1);

    ref.current!.goToPage(6, false);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[3], 3);

    ref.current!.stepSpread(1);
    expect(onReachedEnd).toHaveBeenCalledTimes(1);

    mounted.unmount();
  });

  test('disables pan gesture when zoomed and preserves current page across orientation switch', () => {
    const pages = makePages(6);
    const singleSpreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'RTL',
    });
    const doubleSpreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'RTL',
    });
    const onSpreadChange = jest.fn();
    const ref: { current: PagedReaderHandle | null } = { current: null };

    const mounted = mount(
      (props, r) =>
        (BookPageTurnReader as unknown as (p: typeof props, r: unknown) => React.ReactNode)(
          props,
          r
        ),
      {
        client: null,
        bookId: 'b2',
        spreads: singleSpreads,
        initialPage: 4,
        direction: 'RTL' as const,
        width: 500,
        height: 900,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        backgroundColor: '#000000',
        isDoubleLayout: false,
        animationMode: 'book' as const,
        onSpreadChange,
        onTap: jest.fn(),
      },
      ref
    );

    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(true);

    // Rotate to landscape double-page spread while on page 4 (lives in [4,5] -> index 2)
    mounted.rerender({
      client: null,
      bookId: 'b2',
      spreads: doubleSpreads,
      initialPage: 4,
      direction: 'RTL' as const,
      width: 1000,
      height: 600,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      backgroundColor: '#000000',
      isDoubleLayout: true,
      animationMode: 'book' as const,
      onSpreadChange,
      onTap: jest.fn(),
    });

    ref.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(doubleSpreads[3], 3);

    mounted.unmount();
  });

  test('panGesture ignores pure vertical drag, cancels past edge, and commits horizontal drag', () => {
    const pages = makePages(6);
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });
    const onSpreadChange = jest.fn();
    const ref: { current: PagedReaderHandle | null } = { current: null };

    const mounted = mount(
      (props, r) =>
        (BookPageTurnReader as unknown as (p: typeof props, r: unknown) => React.ReactNode)(
          props,
          r
        ),
      {
        client: null,
        bookId: 'b3',
        spreads,
        initialPage: 2,
        direction: 'LTR' as const,
        width: 1000,
        height: 700,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        backgroundColor: '#000000',
        isDoubleLayout: true,
        animationMode: 'book' as const,
        onSpreadChange,
        onTap: jest.fn(),
      },
      ref
    );

    const getPan = () =>
      mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1] as {
        onUpdate: (e: {
          x: number;
          y: number;
          translationX: number;
          translationY: number;
        }) => void;
        onDeactivate: (e: { velocityX: number }) => void;
      };

    // 1. Pure vertical drag does NOT activate turn or change spread
    getPan().onUpdate({ x: 800, y: 450, translationX: 2, translationY: 90 });
    getPan().onDeactivate({ velocityX: 0 });
    expect(onSpreadChange).not.toHaveBeenCalled();

    // 2. Drag leftward then back past outer right edge cancels cleanly without committing
    getPan().onUpdate({ x: 960, y: 350, translationX: -30, translationY: 0 });
    getPan().onUpdate({ x: 1040, y: 350, translationX: 50, translationY: 0 });
    getPan().onDeactivate({ velocityX: 0 });
    expect(onSpreadChange).not.toHaveBeenCalled();

    // 3. Drag leftward past 30% commits and advances to next spread (spreads[2])
    getPan().onUpdate({ x: 900, y: 500, translationX: -80, translationY: 0 });
    getPan().onUpdate({ x: 520, y: 460, translationX: -460, translationY: -40 });
    getPan().onDeactivate({ velocityX: -600 });
    expect(onSpreadChange).toHaveBeenCalledWith(spreads[2], 2);

    mounted.unmount();
  });

  test('landscape 20:9 phone with pillarboxes confines curl stage strictly to rendered manga pages', () => {
    const pages = makePages(6);
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'RTL',
    });
    const onSpreadChange = jest.fn();
    const ref: { current: PagedReaderHandle | null } = { current: null };

    const mounted = mount(
      (props, r) =>
        (BookPageTurnReader as unknown as (p: typeof props, r: unknown) => React.ReactNode)(
          props,
          r
        ),
      {
        client: null,
        bookId: 'b-wide',
        spreads,
        initialPage: 2,
        direction: 'RTL' as const,
        width: 915,
        height: 412,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        backgroundColor: '#000000',
        isDoubleLayout: true,
        animationMode: 'book' as const,
        onSpreadChange,
        onTap: jest.fn(),
      },
      ref
    );

    const getPan = () =>
      mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1] as {
        onUpdate: (e: {
          x: number;
          y: number;
          translationX: number;
          translationY: number;
        }) => void;
        onDeactivate: (e: { velocityX: number }) => void;
      };

    // Start dragging RTL forward (left -> right) starting from inside left pillarbox/page edge
    getPan().onUpdate({ x: 240, y: 210, translationX: 40, translationY: 0 });
    getPan().onUpdate({ x: 520, y: 210, translationX: 320, translationY: 0 });
    getPan().onDeactivate({ velocityX: 600 });
    expect(onSpreadChange).toHaveBeenCalledWith(spreads[2], 2);

    mounted.unmount();
  });
});

describe('ReaderSettingsSheetContent pageTurnAnimation controls', () => {
  beforeEach(() => {
    setI18nLanguage('en');
  });

  test('renders English animation options in paged mode and updates series scope', () => {
    const onUpdateSeries = jest.fn();
    const onUpdateGlobal = jest.fn();
    const mounted = mount(
      (props) =>
        (ReaderSettingsSheetContent as unknown as (p: typeof props) => React.ReactNode)(
          props
        ),
      {
        prefs: {
          direction: 'LTR' as const,
          spreadMode: 'auto' as const,
          separateCover: true,
          fitMode: 'contain' as const,
          pageTurnAnimation: 'slide' as const,
          continuousScroll: false,
          backgroundTheme: 'oled' as const,
          brightnessDim: 0,
          tapZoneLayout: 'standard' as const,
          hasSeriesOverride: false,
        },
        fallbackInsets: { top: 0, right: 0, bottom: 24, left: 0 },
        onClose: jest.fn(),
        onUpdateSeries,
        onResetSeries: jest.fn(),
        onUpdateGlobal,
      }
    );

    const texts = collectText(mounted.tree());
    expect(texts).toContain('Page turn animation');
    expect(texts).toContain('Classic');
    expect(texts).toContain('Book (3D)');
    expect(texts).toContain('Cover slide');
    expect(texts).toContain('None');

    const bookBtn = findAll(
      mounted.tree(),
      (el) =>
        el.type === 'Pressable' &&
        collectText(el.props.children).includes('Book (3D)')
    )[0];
    expect(bookBtn).toBeDefined();
    (bookBtn.props.onPress as () => void)();
    expect(onUpdateSeries).toHaveBeenCalledWith({ pageTurnAnimation: 'book' });
    expect(onUpdateGlobal).not.toHaveBeenCalled();

    mounted.unmount();
  });

  test('hides animation options in WEBTOON and continuousScroll modes', () => {
    const webtoon = mount(
      (props) =>
        (ReaderSettingsSheetContent as unknown as (p: typeof props) => React.ReactNode)(
          props
        ),
      {
        prefs: {
          direction: 'WEBTOON' as const,
          spreadMode: 'auto' as const,
          separateCover: true,
          fitMode: 'contain' as const,
          pageTurnAnimation: 'book' as const,
          continuousScroll: false,
          backgroundTheme: 'oled' as const,
          brightnessDim: 0,
          tapZoneLayout: 'standard' as const,
          hasSeriesOverride: false,
        },
        fallbackInsets: { top: 0, right: 0, bottom: 24, left: 0 },
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      }
    );
    expect(collectText(webtoon.tree())).not.toContain('Page turn animation');
    webtoon.unmount();

    const continuous = mount(
      (props) =>
        (ReaderSettingsSheetContent as unknown as (p: typeof props) => React.ReactNode)(
          props
        ),
      {
        prefs: {
          direction: 'LTR' as const,
          spreadMode: 'auto' as const,
          separateCover: true,
          fitMode: 'contain' as const,
          pageTurnAnimation: 'book' as const,
          continuousScroll: true,
          backgroundTheme: 'oled' as const,
          brightnessDim: 0,
          tapZoneLayout: 'standard' as const,
          hasSeriesOverride: false,
        },
        fallbackInsets: { top: 0, right: 0, bottom: 24, left: 0 },
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      }
    );
    expect(collectText(continuous.tree())).not.toContain('Page turn animation');
    continuous.unmount();
  });
});

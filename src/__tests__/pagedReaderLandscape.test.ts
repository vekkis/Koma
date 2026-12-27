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
        value: typeof initial === 'function' ? (initial as CallableFunction)() : initial,
      }));
      const setState = (updater: unknown) => {
        const nextVal =
          typeof updater === 'function'
            ? (updater as CallableFunction)(slot.value)
            : updater;
        if (!Object.is(slot.value, nextVal)) {
          slot.value = nextVal;
          if (inst && !inst.isRendering) {
            inst.renderFn();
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
    memo: (comp: unknown) => comp,
    forwardRef: (comp: unknown) => comp,
  };
});

const mockCapturedTapConfigs: Array<Record<string, unknown>> = [];
const mockCapturedPanConfigs: Array<Record<string, unknown>> = [];
const mockCapturedPinchConfigs: Array<Record<string, unknown>> = [];

jest.mock('react-native-gesture-handler', () => {
  return {
    GestureDetector: 'GestureDetector',
    useTapGesture: (config: Record<string, unknown>) => {
      mockCapturedTapConfigs.push(config);
      return { kind: 'tap', config };
    },
    usePanGesture: (config: Record<string, unknown>) => {
      mockCapturedPanConfigs.push(config);
      return { kind: 'pan', config };
    },
    usePinchGesture: (config: Record<string, unknown>) => {
      mockCapturedPinchConfigs.push(config);
      return { kind: 'pinch', config };
    },
    useExclusiveGestures: (...gestures: unknown[]) => ({
      kind: 'exclusive',
      gestures,
    }),
    useSimultaneousGestures: (...gestures: unknown[]) => ({
      kind: 'simultaneous',
      gestures,
    }),
  };
});

jest.mock('react-native-reanimated', () => {
  const mockReact = require('react');
  return {
    __esModule: true,
    default: {
      View: 'AnimatedView',
    },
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

jest.mock('@/downloads/localFirst', () => ({
  resolvePageImageSource: () => ({ uri: 'https://mock.local/page.jpg' }),
}));

const mockScrollToIndexSpy = jest.fn();
const mockScrollToOffsetSpy = jest.fn();

jest.mock('react-native', () => {
  return {
    FlatList: 'FlatList',
    Pressable: 'Pressable',
    StyleSheet: {
      create: <T extends Record<string, unknown>>(s: T) => s,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    },
    Text: 'Text',
    View: 'View',
    ActivityIndicator: 'ActivityIndicator',
  };
});

import React from 'react';

import type { PageDto } from '@/api/types';
import { PagedReader, type PagedReaderHandle } from '@/reader/components/PagedReader';
import { ZoomablePage } from '@/reader/components/ZoomablePage';
import { buildSpreads } from '@/reader/spreadEngine';
import { resolveTapAction, tapActionToSpreadDelta } from '@/reader/tapZones';

function makePages(count: number): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `page-${idx + 1}.jpg`,
    mediaType: 'image/jpeg',
    width: 800,
    height: 1200,
  }));
}

function mountComponent<P>(
  renderComponent: (props: P, ref?: React.Ref<PagedReaderHandle>) => React.ReactNode,
  initialProps: P,
  ref?: React.RefObject<PagedReaderHandle | null>
) {
  let latestProps = initialProps;
  let latestTree: React.ReactElement<Record<string, unknown>> | null = null;

  const instance: MountedInstance = {
    slots: [],
    hookCursor: 0,
    isRendering: false,
    pendingEffects: [],
    renderFn: () => {
      runRender();
    },
  };

  function flushEffects() {
    while (instance.pendingEffects.length > 0) {
      const next = instance.pendingEffects.shift()!;
      if (next.slot.record.cleanup) {
        next.slot.record.cleanup();
      }
      const cleanup = next.slot.record.fn();
      next.slot.record.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  }

  function attachHostRefs(node: unknown) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) attachHostRefs(item);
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
      attachHostRefs(el.props.children);
    }
  }

  function runRender(nextProps?: P) {
    if (nextProps !== undefined) {
      latestProps = nextProps;
    }
    instance.hookCursor = 0;
    instance.isRendering = true;
    mockHarnessState.activeInstance = instance;
    try {
      latestTree = renderComponent(
        latestProps,
        ref
      ) as React.ReactElement<Record<string, unknown>>;
    } finally {
      instance.isRendering = false;
      mockHarnessState.activeInstance = null;
    }
    attachHostRefs(latestTree);
    flushEffects();
    return latestTree;
  }

  runRender(initialProps);

  return {
    rerender: (nextProps: P) => runRender(nextProps),
    tree: () => latestTree,
    unmount: () => {
      for (const slot of instance.slots) {
        if (slot.kind === 'effect' && slot.record.cleanup) {
          slot.record.cleanup();
        }
      }
    },
  };
}

function findElementsByType(
  node: unknown,
  typeName: string,
  acc: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) findElementsByType(item, typeName, acc);
    return acc;
  }
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (el.type === typeName) {
    acc.push(el);
  }
  if (el.props && 'children' in el.props) {
    findElementsByType(el.props.children, typeName, acc);
  }
  return acc;
}

describe('PagedReader & ZoomablePage landscape alignment and tap controls', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    mockCapturedTapConfigs.length = 0;
    mockCapturedPanConfigs.length = 0;
    mockCapturedPinchConfigs.length = 0;
    mockScrollToIndexSpy.mockClear();
    mockScrollToOffsetSpy.mockClear();
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  test('realigns spread index via currentPageRef when rotating portrait single <-> landscape double', () => {
    const rafQueue: FrameRequestCallback[] = [];
    globalThis.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    globalThis.cancelAnimationFrame = jest.fn();

    const pages = makePages(24);
    const portraitSpreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const landscapeSpreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });

    const onSpreadChange = jest.fn();
    const onReachedEnd = jest.fn();
    const handleRef: React.RefObject<PagedReaderHandle | null> = { current: null };

    const mounted = mountComponent(
      (props, ref) =>
        (PagedReader as unknown as (
          p: typeof props,
          r?: React.Ref<PagedReaderHandle>
        ) => React.ReactNode)(props, ref),
      {
        client: null,
        bookId: 'book-1',
        spreads: portraitSpreads,
        initialPage: 16,
        direction: 'LTR' as const,
        width: 400,
        height: 800,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onSpreadChange,
        onTap: jest.fn(),
        onReachedEnd,
      },
      handleRef
    );

    // Flush initial alignment rAFs
    while (rafQueue.length > 0) rafQueue.shift()!(0);

    // Portrait page 16 is logical index 15 (which exceeds landscapeSpreads.length === 13!)
    expect(landscapeSpreads.length).toBe(13);

    // Rotate to tablet landscape (double spread)
    mounted.rerender({
      client: null,
      bookId: 'book-1',
      spreads: landscapeSpreads,
      initialPage: 16,
      direction: 'LTR' as const,
      width: 1000,
      height: 700,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      onSpreadChange,
      onTap: jest.fn(),
      onReachedEnd,
    });

    const flatListProps = mounted.tree()!.props;
    expect(flatListProps.style).toEqual({ width: 1000, height: 700 });
    expect(flatListProps.extraData).toBe('1000x700-contain-true-8');
    expect(flatListProps.scrollEnabled).toBe(true);

    // Page 16 is inside landscape spread index 8 ([15, 16])
    // Flush outer rAF -> scrollToOffset(8 * 1000), keep inner rAF pending to test realigningRef guard
    const firstRaf = rafQueue.shift()!;
    firstRaf(0);
    expect(mockScrollToOffsetSpy).toHaveBeenCalledWith({
      offset: 8000,
      animated: false,
    });

    // While realigningRef is still true, a stale momentum event from old offset must NOT clobber state
    const onMomentumScrollEnd = flatListProps.onMomentumScrollEnd as (e: {
      nativeEvent: { contentOffset: { x: number } };
    }) => void;
    onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 1000 } } });
    expect(onSpreadChange).not.toHaveBeenCalled();

    // Finish inner rAF -> realigningRef clears
    while (rafQueue.length > 0) rafQueue.shift()!(0);

    // Side tap right in landscape LTR -> advances from spread 8 ([15, 16]) to spread 9 ([17, 18]), NOT onReachedEnd!
    const tapAction = resolveTapAction({
      x: 900,
      y: 350,
      width: 1000,
      height: 700,
      direction: 'LTR',
      layout: 'standard',
    });
    expect(tapAction).toBe('next');
    handleRef.current!.stepSpread(tapActionToSpreadDelta(tapAction) as -1 | 1);
    expect(onReachedEnd).not.toHaveBeenCalled();
    expect(onSpreadChange).toHaveBeenLastCalledWith(landscapeSpreads[9], 9);

    mounted.unmount();
  });

  test('stepSpread supports landscape RTL side taps, clamps at 0, and calls onReachedEnd only past final spread', () => {
    const pages = makePages(6);
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'RTL',
    });
    // Spreads: 0:[1], 1:[2,3], 2:[4,5], 3:[6] => 4 spreads
    expect(spreads.length).toBe(4);

    const onSpreadChange = jest.fn();
    const onReachedEnd = jest.fn();
    const handleRef: React.RefObject<PagedReaderHandle | null> = { current: null };

    const mounted = mountComponent(
      (props, ref) =>
        (PagedReader as unknown as (
          p: typeof props,
          r?: React.Ref<PagedReaderHandle>
        ) => React.ReactNode)(props, ref),
      {
        client: null,
        bookId: 'book-rtl',
        spreads,
        initialPage: 1,
        direction: 'RTL' as const,
        width: 920,
        height: 420,
        fitMode: 'contain' as const,
        isDarkTheme: false,
        onSpreadChange,
        onTap: jest.fn(),
        onReachedEnd,
      },
      handleRef
    );

    // At spread 0, tapping right side in RTL = 'prev' (-1) -> clamps at 0 without crashing or reaching end
    const rightAction = resolveTapAction({
      x: 860,
      y: 210,
      width: 920,
      height: 420,
      direction: 'RTL',
      layout: 'standard',
    });
    expect(rightAction).toBe('prev');
    handleRef.current!.stepSpread(tapActionToSpreadDelta(rightAction) as -1 | 1);
    expect(onSpreadChange).not.toHaveBeenCalled();
    expect(onReachedEnd).not.toHaveBeenCalled();

    // Tapping left side in RTL = 'next' (+1) -> walks spreads 1, 2, 3 then triggers onReachedEnd on 4th tap
    const leftAction = resolveTapAction({
      x: 60,
      y: 210,
      width: 920,
      height: 420,
      direction: 'RTL',
      layout: 'standard',
    });
    expect(leftAction).toBe('next');

    handleRef.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[1], 1);
    expect(mockScrollToIndexSpy).toHaveBeenLastCalledWith({ index: 2, animated: true });

    handleRef.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[2], 2);
    expect(mockScrollToIndexSpy).toHaveBeenLastCalledWith({ index: 1, animated: true });

    handleRef.current!.stepSpread(1);
    expect(onSpreadChange).toHaveBeenLastCalledWith(spreads[3], 3);
    expect(mockScrollToIndexSpy).toHaveBeenLastCalledWith({ index: 0, animated: true });
    expect(onReachedEnd).not.toHaveBeenCalled();

    handleRef.current!.stepSpread(1);
    expect(onReachedEnd).toHaveBeenCalledTimes(1);

    mounted.unmount();
  });

  test('resets scrollEnabled to true on stepSpread, goToPage, and rotation even after zoom lock', () => {
    const pages = makePages(4);
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const handleRef: React.RefObject<PagedReaderHandle | null> = { current: null };

    const mounted = mountComponent(
      (props, ref) =>
        (PagedReader as unknown as (
          p: typeof props,
          r?: React.Ref<PagedReaderHandle>
        ) => React.ReactNode)(props, ref),
      {
        client: null,
        bookId: 'book-zoom',
        spreads,
        initialPage: 1,
        direction: 'LTR' as const,
        width: 800,
        height: 400,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onSpreadChange: jest.fn(),
        onTap: jest.fn(),
      },
      handleRef
    );

    const renderItem = mounted.tree()!.props.renderItem as (info: {
      item: (typeof spreads)[0];
    }) => React.ReactElement;

    // Simulate child ZoomablePage reporting zoom=true
    const zoomPageEl = renderItem({ item: spreads[0] });
    const onZoomChange = (zoomPageEl.props as { onZoomChange: (z: boolean) => void })
      .onZoomChange;
    onZoomChange(true);
    expect(mounted.tree()!.props.scrollEnabled).toBe(false);

    // stepSpread resets scrollEnabled back to true
    handleRef.current!.stepSpread(1);
    expect(mounted.tree()!.props.scrollEnabled).toBe(true);

    // Zoom again, then goToPage resets scrollEnabled back to true
    onZoomChange(true);
    expect(mounted.tree()!.props.scrollEnabled).toBe(false);
    handleRef.current!.goToPage(4, false);
    expect(mounted.tree()!.props.scrollEnabled).toBe(true);

    // Zoom again, then viewport rotation resets scrollEnabled back to true
    onZoomChange(true);
    expect(mounted.tree()!.props.scrollEnabled).toBe(false);
    mounted.rerender({
      client: null,
      bookId: 'book-zoom',
      spreads,
      initialPage: 1,
      direction: 'LTR' as const,
      width: 400,
      height: 800,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      onSpreadChange: jest.fn(),
      onTap: jest.fn(),
    });
    expect(mounted.tree()!.props.scrollEnabled).toBe(true);

    mounted.unmount();
  });

  test('onLayout aligns FlatList via scrollToOffset and guards stale momentum events', () => {
    const rafQueue: FrameRequestCallback[] = [];
    globalThis.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    globalThis.cancelAnimationFrame = jest.fn();

    const pages = makePages(6);
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const onSpreadChange = jest.fn();

    const mounted = mountComponent(
      (props) =>
        (PagedReader as unknown as (p: typeof props) => React.ReactNode)(props),
      {
        client: null,
        bookId: 'book-layout',
        spreads,
        initialPage: 4,
        direction: 'LTR' as const,
        width: 800,
        height: 400,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onSpreadChange,
        onTap: jest.fn(),
      }
    );

    // Clear initial mount rAFs
    while (rafQueue.length > 0) rafQueue.shift()!(0);
    mockScrollToOffsetSpy.mockClear();

    const props = mounted.tree()!.props as {
      onLayout: () => void;
      onMomentumScrollEnd: (e: { nativeEvent: { contentOffset: { x: number } } }) => void;
    };

    props.onLayout();
    // Stale momentum event right after onLayout before rAF completes is ignored
    props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 0 } } });
    expect(onSpreadChange).not.toHaveBeenCalled();

    // First rAF invokes scrollToOffset for page 4 (index 3 * width 800 = 2400)
    rafQueue.shift()!(0);
    expect(mockScrollToOffsetSpy).toHaveBeenCalledWith({
      offset: 2400,
      animated: false,
    });

    // Clear inner rAF -> momentum scrolling resumes normal updates
    while (rafQueue.length > 0) rafQueue.shift()!(0);
    props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 4000 } } });
    expect(onSpreadChange).toHaveBeenCalledWith(spreads[5], 5);

    mounted.unmount();
  });

  test('ZoomablePage gates panGesture by isZoomed, sets collapsable={false}, relaxes tap thresholds, and resets zoom on rotation', () => {
    const pages = makePages(2);
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const onTap = jest.fn();
    const onZoomChange = jest.fn();

    const mounted = mountComponent(
      (props) =>
        (ZoomablePage as unknown as (p: typeof props) => React.ReactNode)(props),
      {
        client: null,
        bookId: 'book-z',
        spread: spreads[0],
        width: 920,
        height: 420,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        onTap,
        onZoomChange,
      }
    );

    const viewEls = findElementsByType(mounted.tree(), 'View');
    const viewport = viewEls[0];
    expect(viewport.props.collapsable).toBe(false);
    expect(viewport.props.style).toEqual([
      expect.objectContaining({ backgroundColor: 'transparent' }),
      { width: 920, height: 420 },
    ]);

    const latestPan = mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1];
    expect(latestPan.enabled).toBe(false);

    const singleTap = mockCapturedTapConfigs.find((c) => c.numberOfTaps === 1)!;
    const doubleTap = mockCapturedTapConfigs.find((c) => c.numberOfTaps === 2)!;
    expect(singleTap.maxDuration).toBe(450);
    expect(singleTap.maxDistance).toBe(18);
    expect(doubleTap.maxDelay).toBe(250);

    // Single tap in landscape passes clamped viewport coordinates
    (singleTap.onActivate as (e: { x: number; y: number }) => void)({
      x: 860,
      y: 210,
    });
    expect(onTap).toHaveBeenCalledWith(860, 210);

    // Double-tap zoom in enables panGesture and notifies onZoomChange(true)
    (doubleTap.onActivate as (e: { x: number; y: number }) => void)({
      x: 460,
      y: 210,
    });
    expect(onZoomChange).toHaveBeenLastCalledWith(true);
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(true);

    // Rotating viewport resets zoom state back to unzoomed and notifies onZoomChange(false)
    mounted.rerender({
      client: null,
      bookId: 'book-z',
      spread: spreads[0],
      width: 420,
      height: 920,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      onTap,
      onZoomChange,
    });

    expect(onZoomChange).toHaveBeenLastCalledWith(false);
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(false);

    mounted.unmount();
  });

  test('ZoomablePage resets zoom and disables panGesture when isActive becomes false', () => {
    const pages = makePages(2);
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const onZoomChange = jest.fn();

    const mounted = mountComponent(
      (props) =>
        (ZoomablePage as unknown as (p: typeof props) => React.ReactNode)(props),
      {
        client: null,
        bookId: 'book-active',
        spread: spreads[0],
        width: 920,
        height: 420,
        fitMode: 'contain' as const,
        isDarkTheme: true,
        isActive: true,
        resetToken: 0,
        onTap: jest.fn(),
        onZoomChange,
      }
    );

    const doubleTap = mockCapturedTapConfigs.find((c) => c.numberOfTaps === 2)!;
    (doubleTap.onActivate as (e: { x: number; y: number }) => void)({
      x: 460,
      y: 210,
    });
    expect(onZoomChange).toHaveBeenLastCalledWith(true);
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(true);

    // Leaving spread sets isActive=false -> resets zoom and disables panGesture
    mounted.rerender({
      client: null,
      bookId: 'book-active',
      spread: spreads[0],
      width: 920,
      height: 420,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      isActive: false,
      resetToken: 1,
      onTap: jest.fn(),
      onZoomChange,
    });
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(false);

    // Returning to spread with isActive=true keeps panGesture disabled
    mounted.rerender({
      client: null,
      bookId: 'book-active',
      spread: spreads[0],
      width: 920,
      height: 420,
      fitMode: 'contain' as const,
      isDarkTheme: true,
      isActive: true,
      resetToken: 2,
      onTap: jest.fn(),
      onZoomChange,
    });
    expect(mockCapturedPanConfigs[mockCapturedPanConfigs.length - 1].enabled).toBe(false);

    mounted.unmount();
  });
});

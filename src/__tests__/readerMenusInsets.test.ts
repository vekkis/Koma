const mockHookRunner = {
  active: {
    refs: [] as Array<{ current: unknown }>,
    states: [] as unknown[],
    memos: [] as Array<{ value: unknown; deps: unknown[] | undefined }>,
    callbacks: [] as Array<{ fn: unknown; deps: unknown[] | undefined }>,
  },
  refIdx: 0,
  stateIdx: 0,
  memoIdx: 0,
  cbIdx: 0,
  depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  },
  useRef(initial: unknown) {
    const idx = this.refIdx++;
    if (!this.active.refs[idx]) {
      this.active.refs[idx] = { current: initial };
    }
    return this.active.refs[idx];
  },
  useState(initial: unknown) {
    const idx = this.stateIdx++;
    if (!(idx in this.active.states)) {
      this.active.states[idx] =
        typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const activeState = this.active;
    const setState = (next: unknown) => {
      activeState.states[idx] =
        typeof next === 'function'
          ? (next as (val: unknown) => unknown)(activeState.states[idx])
          : next;
    };
    return [this.active.states[idx], setState];
  },
  useMemo(factory: () => unknown, deps?: unknown[]) {
    const idx = this.memoIdx++;
    const prev = this.active.memos[idx];
    if (prev && this.depsEqual(prev.deps, deps)) {
      return prev.value;
    }
    const value = factory();
    this.active.memos[idx] = { value, deps };
    return value;
  },
  useCallback(fn: unknown, deps?: unknown[]) {
    const idx = this.cbIdx++;
    const prev = this.active.callbacks[idx];
    if (prev && this.depsEqual(prev.deps, deps)) {
      return prev.fn;
    }
    this.active.callbacks[idx] = { fn, deps };
    return fn;
  },
};

type HookState = typeof mockHookRunner.active;

function createHookState(): HookState {
  return { refs: [], states: [], memos: [], callbacks: [] };
}

function renderWithHooks<T>(state: HookState, fn: () => T): T {
  mockHookRunner.active = state;
  mockHookRunner.refIdx = 0;
  mockHookRunner.stateIdx = 0;
  mockHookRunner.memoIdx = 0;
  mockHookRunner.cbIdx = 0;
  return fn();
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useRef: (initial: unknown) => mockHookRunner.useRef(initial),
    useState: (initial: unknown) => mockHookRunner.useState(initial),
    useMemo: (factory: () => unknown, deps?: unknown[]) =>
      mockHookRunner.useMemo(factory, deps),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHookRunner.useCallback(fn, deps),
    useEffect: () => undefined,
  };
});

const mockUseSafeAreaInsets = jest.fn(() => ({
  top: 28,
  right: 0,
  bottom: 48,
  left: 0,
}));

const mockUseWindowDimensions = jest.fn(() => ({
  width: 390,
  height: 844,
  scale: 3,
  fontScale: 1,
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockUseWindowDimensions(),
}));

jest.mock('react-native-safe-area-context', () => {
  const mockReact = require('react');
  return {
    SafeAreaProvider: ({
      children,
      initialMetrics,
    }: {
      children?: React.ReactNode;
      initialMetrics?: unknown;
    }) =>
      mockReact.createElement(
        'SafeAreaProvider',
        { initialMetrics },
        children
      ),
    useSafeAreaInsets: () => mockUseSafeAreaInsets(),
  };
});

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('@/components/SyncStatusBadge', () => ({
  SyncStatusBadge: 'SyncStatusBadge',
}));

import React from 'react';
import { Modal, ScrollView, StyleSheet, Switch } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ReaderHud } from '@/reader/components/ReaderHud';
import {
  ReaderSettingsSheet,
  ReaderSettingsSheetContent,
} from '@/reader/components/ReaderSettingsSheet';
import type { EffectiveReaderPrefs } from '@/store/settingsStore';

function collectElements(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  acc: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectElements(child, predicate, acc);
    }
    return acc;
  }
  if (!React.isValidElement(node)) return acc;
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (predicate(el)) {
    acc.push(el);
  }
  if (typeof el.type === 'function' && el.type.name === 'OptionGroup') {
    const rendered = (
      el.type as (props: Record<string, unknown>) => React.ReactNode
    )(el.props);
    collectElements(rendered, predicate, acc);
  }
  const children = el.props?.children as React.ReactNode;
  if (children !== undefined) {
    collectElements(children, predicate, acc);
  }
  return acc;
}

function collectTextContent(node: React.ReactNode, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectTextContent(child, out);
    }
    return out;
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<Record<string, unknown>>;
    if (typeof el.type === 'function' && el.type.name === 'OptionGroup') {
      const rendered = (
        el.type as (props: Record<string, unknown>) => React.ReactNode
      )(el.props);
      collectTextContent(rendered, out);
    }
    if (el.props?.children !== undefined) {
      collectTextContent(el.props.children as React.ReactNode, out);
    }
  }
  return out;
}

function makePrefs(
  overrides: Partial<EffectiveReaderPrefs> = {}
): EffectiveReaderPrefs {
  return {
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
    ...overrides,
  };
}

describe('ReaderHud safe-area & orientation inset cache', () => {
  const baseHudProps = {
    visible: true,
    client: null,
    bookId: 'book-1',
    title: 'Osa 1',
    seriesTitle: 'Testisarja',
    currentPage: 3,
    totalPages: 24,
    isRtl: false,
    hasPreviousBook: true,
    hasNextBook: true,
    conflict: null,
    downloadedBook: null,
    onBack: jest.fn(),
    onOpenSettings: jest.fn(),
    onSeekPage: jest.fn(),
    onPreviousBook: jest.fn(),
    onNextBook: jest.fn(),
    onResolveConflict: jest.fn(),
  };

  test('applies portrait 3-button and gesture bottom insets and clears landscape side nav without portrait leak', () => {
    const state = createHookState();

    // 1. Portrait with 3-button nav (bottom = 48)
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });

    const portraitTree = renderWithHooks(state, () =>
      ReaderHud(baseHudProps)
    );
    const portraitViews = collectElements(
      portraitTree,
      (el) => 'style' in el.props
    );
    const portraitTopBar = portraitViews.find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.top === 0 && flat?.paddingTop !== undefined;
    });
    const portraitBottomBar = portraitViews.find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.bottom === 0 && flat?.paddingBottom !== undefined;
    });

    expect(
      StyleSheet.flatten(portraitTopBar?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingTop: 36,
      paddingLeft: 12,
      paddingRight: 12,
    });
    expect(
      StyleSheet.flatten(portraitBottomBar?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingBottom: 58,
      paddingLeft: 14,
      paddingRight: 14,
    });

    // 2. Rotate to landscape before landscape insets arrive -> portrait 48dp bottom MUST NOT leak
    mockUseWindowDimensions.mockReturnValue({
      width: 844,
      height: 390,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });

    const landscapeZeroTree = renderWithHooks(state, () =>
      ReaderHud(baseHudProps)
    );
    const landscapeZeroBottom = collectElements(
      landscapeZeroTree,
      (el) => 'style' in el.props
    ).find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.bottom === 0 && flat?.paddingBottom !== undefined;
    });
    expect(
      StyleSheet.flatten(
        landscapeZeroBottom?.props.style as Record<string, unknown>
      )
    ).toMatchObject({
      paddingBottom: 14,
    });

    // 3. Landscape 3-button nav on right (right = 48, bottom = 0) + conflict banner
    mockUseSafeAreaInsets.mockReturnValue({
      top: 24,
      right: 48,
      bottom: 0,
      left: 0,
    });

    const landscapeTree = renderWithHooks(state, () =>
      ReaderHud({
        ...baseHudProps,
        conflict: {
          bookId: 'book-1',
          localPage: 3,
          localCompleted: false,
          serverPage: 9,
          serverCompleted: false,
          serverLastModified: '2026-01-01T00:00:00Z',
          detectedAt: '2026-01-01T00:01:00Z',
        },
      })
    );
    const landscapeViews = collectElements(
      landscapeTree,
      (el) => 'style' in el.props
    );
    const landscapeTopBar = landscapeViews.find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.top === 0 && flat?.paddingTop !== undefined;
    });
    const landscapeBottomBar = landscapeViews.find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.bottom === 0 && flat?.paddingBottom !== undefined;
    });
    const conflictBanner = landscapeViews.find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.zIndex === 20;
    });

    expect(
      StyleSheet.flatten(landscapeTopBar?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingTop: 32,
      paddingLeft: 12,
      paddingRight: 48,
    });
    expect(
      StyleSheet.flatten(
        landscapeBottomBar?.props.style as Record<string, unknown>
      )
    ).toMatchObject({
      paddingBottom: 14,
      paddingLeft: 14,
      paddingRight: 48,
    });
    expect(
      StyleSheet.flatten(conflictBanner?.props.style as Record<string, unknown>)
    ).toMatchObject({
      top: 90,
      left: 12,
      right: 48,
    });

    // 4. Portrait gesture nav (bottom = 24)
    const gestureState = createHookState();
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 24,
      left: 0,
    });
    const gestureTree = renderWithHooks(gestureState, () =>
      ReaderHud(baseHudProps)
    );
    const gestureBottomBar = collectElements(
      gestureTree,
      (el) => 'style' in el.props
    ).find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.bottom === 0 && flat?.paddingBottom !== undefined;
    });
    expect(
      StyleSheet.flatten(gestureBottomBar?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingBottom: 34,
    });
  });
});

describe('ReaderSettingsSheet Modal insets & Jatkuva vieritys toggle', () => {
  test('configures Modal translucency, supportedOrientations, and SafeAreaProvider initialMetrics', () => {
    const state = createHookState();
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });

    const tree = renderWithHooks(state, () =>
      ReaderSettingsSheet({
        visible: true,
        seriesId: 'series-1',
        prefs: makePrefs(),
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      })
    );

    const modals = collectElements(tree, (el) => el.type === Modal);
    expect(modals).toHaveLength(1);
    expect(modals[0].props).toMatchObject({
      visible: true,
      transparent: true,
      statusBarTranslucent: true,
      navigationBarTranslucent: true,
      supportedOrientations: [
        'portrait',
        'portrait-upside-down',
        'landscape',
        'landscape-left',
        'landscape-right',
      ],
    });

    const providers = collectElements(
      tree,
      (el) => el.type === SafeAreaProvider
    );
    expect(providers).toHaveLength(1);
    expect(providers[0].props.initialMetrics).toEqual({
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 28, right: 0, bottom: 48, left: 0 },
    });
  });

  test('applies bottom and landscape horizontal safe padding and first-frame fallback inside Dialog', () => {
    // Portrait 3-button fallback when Dialog reports 0 insets on first frame
    const portraitState = createHookState();
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });

    const portraitTree = renderWithHooks(portraitState, () =>
      ReaderSettingsSheetContent({
        prefs: makePrefs(),
        fallbackInsets: { top: 28, right: 0, bottom: 48, left: 0 },
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      })
    );

    const portraitSheet = collectElements(
      portraitTree,
      (el) => 'style' in el.props
    ).find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.borderTopLeftRadius === 20;
    });
    expect(
      StyleSheet.flatten(portraitSheet?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingBottom: 60,
      paddingLeft: 0,
      paddingRight: 0,
    });

    // Landscape with left cutout (left = 32) and right 3-button nav (right = 48)
    const landscapeState = createHookState();
    mockUseWindowDimensions.mockReturnValue({
      width: 844,
      height: 390,
      scale: 3,
      fontScale: 1,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 24,
      right: 48,
      bottom: 0,
      left: 32,
    });

    const landscapeTree = renderWithHooks(landscapeState, () =>
      ReaderSettingsSheetContent({
        prefs: makePrefs(),
        fallbackInsets: { top: 24, right: 48, bottom: 0, left: 32 },
        onClose: jest.fn(),
        onUpdateSeries: jest.fn(),
        onResetSeries: jest.fn(),
        onUpdateGlobal: jest.fn(),
      })
    );

    const landscapeSheet = collectElements(
      landscapeTree,
      (el) => 'style' in el.props
    ).find((el) => {
      const flat = StyleSheet.flatten(el.props.style as Record<string, unknown>);
      return flat?.borderTopLeftRadius === 20;
    });
    expect(
      StyleSheet.flatten(landscapeSheet?.props.style as Record<string, unknown>)
    ).toMatchObject({
      paddingBottom: 20,
      paddingLeft: 32,
      paddingRight: 48,
    });

    const scrollView = collectElements(
      landscapeTree,
      (el) => el.type === ScrollView
    )[0];
    expect(
      StyleSheet.flatten(
        scrollView.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 32,
      paddingRight: 48,
    });
  });

  test('renders Finnish "Jatkuva vieritys" switch for LTR, RTL, and WEBTOON and respects series/global scope', () => {
    for (const direction of ['LTR', 'RTL', 'WEBTOON'] as const) {
      const state = createHookState();
      const onUpdateSeries = jest.fn();
      const onUpdateGlobal = jest.fn();
      mockUseWindowDimensions.mockReturnValue({
        width: 390,
        height: 844,
        scale: 3,
        fontScale: 1,
      });
      mockUseSafeAreaInsets.mockReturnValue({
        top: 28,
        right: 0,
        bottom: 24,
        left: 0,
      });

      const tree = renderWithHooks(state, () =>
        ReaderSettingsSheetContent({
          prefs: makePrefs({ direction, continuousScroll: false }),
          fallbackInsets: { top: 28, right: 0, bottom: 24, left: 0 },
          onClose: jest.fn(),
          onUpdateSeries,
          onResetSeries: jest.fn(),
          onUpdateGlobal,
        })
      );

      const allText = collectTextContent(tree);
      expect(allText).toContain('Jatkuva vieritys');
      expect(allText).toContain(
        'Vieritä sivuja yhtäjaksoisesti kirjan läpi ja jatka saumattomasti seuraavaan kirjaan'
      );

      const switches = collectElements(tree, (el) => el.type === Switch);
      // WEBTOON hides separateCover switch, keeping only Jatkuva vieritys; LTR/RTL have 2 switches (Jatkuva vieritys first)
      expect(switches.length).toBeGreaterThanOrEqual(1);
      const continuousSwitch = switches[0];
      expect(continuousSwitch.props.value).toBe(false);

      // Series scope (default)
      (continuousSwitch.props.onValueChange as (v: boolean) => void)(true);
      expect(onUpdateSeries).toHaveBeenCalledWith({ continuousScroll: true });
      expect(onUpdateGlobal).not.toHaveBeenCalled();

      // Switch to global scope ("Oletusasetukset")
      const globalBtn = collectElements(
        tree,
        (el) =>
          typeof el.props.onPress === 'function' &&
          collectTextContent(el).includes('Oletusasetukset')
      )[0];
      expect(globalBtn).toBeDefined();
      (globalBtn.props.onPress as () => void)();

      const treeGlobal = renderWithHooks(state, () =>
        ReaderSettingsSheetContent({
          prefs: makePrefs({ direction, continuousScroll: true }),
          fallbackInsets: { top: 28, right: 0, bottom: 24, left: 0 },
          onClose: jest.fn(),
          onUpdateSeries,
          onResetSeries: jest.fn(),
          onUpdateGlobal,
        })
      );
      const globalSwitch = collectElements(
        treeGlobal,
        (el) => el.type === Switch
      )[0];
      expect(globalSwitch.props.value).toBe(true);
      (globalSwitch.props.onValueChange as (v: boolean) => void)(false);
      expect(onUpdateGlobal).toHaveBeenCalledWith({ continuousScroll: false });
    }
  });
});

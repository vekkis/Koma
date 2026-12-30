jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (fn: unknown) => fn,
    useRef: (initial: unknown) => ({ current: initial }),
    useState: (initial: unknown) => [
      typeof initial === 'function' ? (initial as () => unknown)() : initial,
      jest.fn(),
    ],
    useEffect: () => undefined,
    useDebugValue: () => undefined,
    useSyncExternalStore: (
      _subscribe: () => () => void,
      getSnapshot: () => unknown
    ) => getSnapshot(),
  };
});

import React from 'react';
import { StyleSheet } from 'react-native';

import {
  createOrientationInsetCache,
  getAdjustedGridCardWidth,
  getBottomInsetPadding,
  getHorizontalSafePadding,
  getTabBarMetrics,
  resolveOrientationInsets,
  resolveSafeAreaWithOrientationCache,
} from '@/theme/safeArea';

const mockUseSafeAreaInsets = jest.fn(() => ({
  top: 28,
  right: 0,
  bottom: 48,
  left: 0,
}));

const mockUseResponsiveLayout = jest.fn(() => ({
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

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockUseSafeAreaInsets(),
}));

jest.mock('@/hooks/useResponsiveLayout', () => ({
  useResponsiveLayout: () => mockUseResponsiveLayout(),
}));

jest.mock('expo-router', () => {
  const mockReact = require('react');
  const Tabs = ({ children }: { children?: React.ReactNode }) =>
    mockReact.createElement('Tabs', null, children);
  Tabs.Screen = ({ children }: { children?: React.ReactNode }) =>
    mockReact.createElement('TabsScreen', null, children);
  const Stack = ({ children }: { children?: React.ReactNode }) =>
    mockReact.createElement('Stack', null, children);
  Stack.Screen = ({ children }: { children?: React.ReactNode }) =>
    mockReact.createElement('StackScreen', null, children);
  return {
    Tabs,
    Stack,
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({
      seriesId: 'series-1',
      collectionId: 'col-1',
      readlistId: 'rl-1',
    }),
  };
});

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/components/AuthenticatedImage', () => ({
  AuthenticatedImage: 'AuthenticatedImage',
}));

jest.mock('@/components/DownloadButton', () => ({
  DownloadButton: 'DownloadButton',
}));

jest.mock('@/components/SeriesCard', () => ({
  SeriesCard: 'SeriesCard',
}));

jest.mock('@/components/StateViews', () => ({
  EmptyState: 'EmptyState',
  ErrorView: 'ErrorView',
  LoadingView: 'LoadingView',
}));

jest.mock('@/hooks/useKomgaQueries', () => ({
  useKomgaClient: () => ({
    getSeriesThumbnail: (id: string) => ({ uri: `http://mock/series/${id}` }),
    getBookThumbnail: (id: string) => ({ uri: `http://mock/books/${id}` }),
  }),
  useSeries: () => ({
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
    data: {
      id: 'series-1',
      name: 'Test Series',
      booksCount: 1,
      booksReadCount: 0,
      metadata: { title: 'Test Series', genres: [] },
    },
  }),
  useSeriesBooks: () => ({
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
    data: {
      content: [
        {
          id: 'book-1',
          seriesId: 'series-1',
          seriesTitle: 'Test Series',
          name: 'Vol. 1',
          number: 1,
          media: { pagesCount: 20 },
          metadata: { title: 'Vol. 1', number: '1', numberSort: 1 },
        },
      ],
    },
  }),
  useCollection: () => ({
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
    data: { id: 'col-1', name: 'Test Collection', seriesIds: ['series-1'] },
  }),
  useCollectionSeries: () => ({
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
    data: {
      content: [
        {
          id: 'series-1',
          name: 'Test Series',
          booksCount: 1,
          booksReadCount: 0,
          booksUnreadCount: 1,
          booksInProgressCount: 0,
        },
      ],
    },
  }),
  useReadList: () => ({
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
    data: { id: 'rl-1', name: 'Test Read List', bookIds: ['book-1'] },
  }),
  useReadListBooks: () => ({
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
    data: {
      content: [
        {
          id: 'book-1',
          seriesId: 'series-1',
          seriesTitle: 'Test Series',
          name: 'Vol. 1',
          number: 1,
          media: { pagesCount: 20 },
          metadata: { title: 'Vol. 1', number: '1', numberSort: 1 },
        },
      ],
    },
  }),
}));

import TabsLayout from '@/app/(tabs)/_layout';
import CollectionDetailScreen from '@/app/collection/[collectionId]';
import ReadListDetailScreen from '@/app/readlist/[readlistId]';
import SeriesDetailScreen from '@/app/series/[seriesId]';

function findFirstElementByTypeName(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean
): React.ReactElement<Record<string, unknown>> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findFirstElementByTypeName(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (predicate(el)) return el;
  const children = el.props?.children as React.ReactNode;
  if (children !== undefined) {
    return findFirstElementByTypeName(children, predicate);
  }
  return null;
}

describe('safeArea utilities', () => {
  test('getBottomInsetPadding clears 3-button Android nav bar (48dp)', () => {
    const threeButton = { top: 28, right: 0, bottom: 48, left: 0 };
    expect(getBottomInsetPadding(threeButton, 14, 10)).toBe(58);
    expect(getBottomInsetPadding(threeButton, 20, 12)).toBe(60);
    expect(getBottomInsetPadding(threeButton, 16)).toBe(56);
  });

  test('getBottomInsetPadding clears gesture Android nav bar (24dp) and respects minPadding', () => {
    const gestureNav = { top: 28, right: 0, bottom: 24, left: 0 };
    expect(getBottomInsetPadding(gestureNav, 20, 12)).toBe(36);
    expect(getBottomInsetPadding(gestureNav, 32, 8)).toBe(32);

    const noBottomInset = { top: 24, right: 48, bottom: 0, left: 0 };
    expect(getBottomInsetPadding(noBottomInset, 28, 20)).toBe(28);
  });

  test('getBottomInsetPadding sanitizes negative and non-finite insets', () => {
    expect(
      getBottomInsetPadding(
        { top: -1, right: Number.NaN, bottom: -12, left: 0 },
        18,
        8
      )
    ).toBe(18);
  });

  test('getTabBarMetrics computes height and padding for portrait 3-button, gesture, and landscape 3-button nav', () => {
    const portraitThreeButton = getTabBarMetrics({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });
    expect(portraitThreeButton).toEqual({
      height: 106,
      paddingBottom: 48,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 0,
    });

    const portraitGesture = getTabBarMetrics({
      top: 28,
      right: 0,
      bottom: 24,
      left: 0,
    });
    expect(portraitGesture).toEqual({
      height: 82,
      paddingBottom: 24,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 0,
    });

    const landscapeThreeButtonRight = getTabBarMetrics({
      top: 24,
      right: 48,
      bottom: 0,
      left: 0,
    });
    expect(landscapeThreeButtonRight).toEqual({
      height: 64,
      paddingBottom: 6,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 48,
    });

    const landscapeThreeButtonLeft = getTabBarMetrics({
      top: 24,
      right: 0,
      bottom: 0,
      left: 48,
    });
    expect(landscapeThreeButtonLeft).toEqual({
      height: 64,
      paddingBottom: 6,
      paddingTop: 6,
      paddingLeft: 48,
      paddingRight: 0,
    });
  });

  test('getHorizontalSafePadding and getAdjustedGridCardWidth protect landscape grids from clipping', () => {
    const portraitSafe = getHorizontalSafePadding(
      { top: 28, right: 0, bottom: 48, left: 0 },
      14
    );
    expect(portraitSafe).toEqual({ paddingLeft: 14, paddingRight: 14 });
    expect(getAdjustedGridCardWidth(114, 3, 14, portraitSafe)).toBe(114);

    const landscapeSafe = getHorizontalSafePadding(
      { top: 24, right: 48, bottom: 0, left: 0 },
      14
    );
    expect(landscapeSafe).toEqual({ paddingLeft: 14, paddingRight: 48 });
    // In 800px wide landscape, base 4-col cardWidth=185 assumed 14+14=28 horizontal padding.
    // With paddingRight=48 (extra 34px), adjusted card width shrinks by ceil(34/4)=9 -> 176.
    const adjusted = getAdjustedGridCardWidth(185, 4, 14, landscapeSafe);
    expect(adjusted).toBe(176);
    expect(adjusted * 4 + 3 * 10 + landscapeSafe.paddingLeft + landscapeSafe.paddingRight).toBeLessThanOrEqual(800);
  });

  test('orientation-specific inset cache never leaks portrait bottom inset into landscape 3-button nav mode', () => {
    const cache = createOrientationInsetCache();

    // 1. Portrait with 3-button nav bar
    const portraitVisible = resolveOrientationInsets(
      { top: 28, right: 0, bottom: 48, left: 0 },
      false,
      cache
    );
    expect(portraitVisible).toEqual({ top: 28, right: 0, bottom: 48, left: 0 });

    // 2. Immersive reader hides bars in portrait (all zeros or top-only) -> falls back to portrait cache
    const portraitHidden = resolveOrientationInsets(
      { top: 0, right: 0, bottom: 0, left: 0 },
      false,
      cache
    );
    expect(portraitHidden).toEqual({ top: 28, right: 0, bottom: 48, left: 0 });

    const portraitNavOnlyHidden = resolveSafeAreaWithOrientationCache(
      { top: 28, right: 0, bottom: 0, left: 0 },
      false,
      cache
    );
    expect(portraitNavOnlyHidden).toEqual({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });

    // 3. Rotate to landscape before landscape insets arrive -> must NOT apply portrait bottom=48!
    const landscapeFirstFrameZero = resolveOrientationInsets(
      { top: 0, right: 0, bottom: 0, left: 0 },
      true,
      cache
    );
    expect(landscapeFirstFrameZero).toEqual({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });

    // 4. Landscape 3-button nav bar appears on the right (bottom === 0, right === 48)
    const landscapeVisible = resolveOrientationInsets(
      { top: 24, right: 48, bottom: 0, left: 0 },
      true,
      cache
    );
    expect(landscapeVisible).toEqual({ top: 24, right: 48, bottom: 0, left: 0 });

    // 5. Hiding bars in landscape falls back to landscape cache (bottom === 0, right === 48)
    const landscapeHidden = resolveOrientationInsets(
      { top: 0, right: 0, bottom: 0, left: 0 },
      true,
      cache
    );
    expect(landscapeHidden).toEqual({ top: 24, right: 48, bottom: 0, left: 0 });
    expect(landscapeHidden.bottom).toBe(0);

    // 6. Switching from 3-button nav to gesture nav in portrait updates portrait cache
    const portraitGesture = resolveOrientationInsets(
      { top: 28, right: 0, bottom: 24, left: 0 },
      false,
      cache
    );
    expect(portraitGesture).toEqual({ top: 28, right: 0, bottom: 24, left: 0 });
    expect(
      resolveOrientationInsets({ top: 0, right: 0, bottom: 0, left: 0 }, false, cache)
    ).toEqual({ top: 28, right: 0, bottom: 24, left: 0 });

    // 7. Landscape with left cutout (left=48) + bottom gesture bar (bottom=24):
    // hiding only the bottom gesture bar preserves cached bottom=24 per edge.
    const cutoutCache = createOrientationInsetCache();
    expect(
      resolveOrientationInsets(
        { top: 24, right: 0, bottom: 24, left: 48 },
        true,
        cutoutCache
      )
    ).toEqual({ top: 24, right: 0, bottom: 24, left: 48 });
    expect(
      resolveOrientationInsets(
        { top: 24, right: 0, bottom: 0, left: 48 },
        true,
        cutoutCache
      )
    ).toEqual({ top: 24, right: 0, bottom: 24, left: 48 });
  });
});

describe('non-reader layout safe-area integration', () => {
  test('TabsLayout applies bottom inset clearance to tabBarStyle for 3-button and gesture nav bars', () => {
    mockUseResponsiveLayout.mockReturnValue({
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

    mockUseSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 48,
      left: 0,
    });
    const elThreeBtn = TabsLayout() as React.ReactElement<{
      screenOptions: { tabBarStyle: Record<string, unknown> };
    }>;
    expect(elThreeBtn.props.screenOptions.tabBarStyle).toMatchObject({
      height: 106,
      paddingBottom: 48,
      paddingTop: 6,
      paddingLeft: 0,
      paddingRight: 0,
    });

    mockUseSafeAreaInsets.mockReturnValue({
      top: 28,
      right: 0,
      bottom: 24,
      left: 0,
    });
    const elGesture = TabsLayout() as React.ReactElement<{
      screenOptions: { tabBarStyle: Record<string, unknown> };
    }>;
    expect(elGesture.props.screenOptions.tabBarStyle).toMatchObject({
      height: 82,
      paddingBottom: 24,
      paddingTop: 6,
    });

    mockUseSafeAreaInsets.mockReturnValue({
      top: 24,
      right: 48,
      bottom: 0,
      left: 0,
    });
    const elLandscape = TabsLayout() as React.ReactElement<{
      screenOptions: { tabBarStyle: Record<string, unknown> };
    }>;
    expect(elLandscape.props.screenOptions.tabBarStyle).toMatchObject({
      height: 64,
      paddingBottom: 6,
      paddingLeft: 0,
      paddingRight: 48,
    });
  });

  test('detail screens apply bottom and landscape horizontal insets to FlatList contentContainerStyle', () => {
    mockUseResponsiveLayout.mockReturnValue({
      width: 800,
      height: 390,
      isTablet: false,
      isLandscape: true,
      isTabletLandscape: false,
      gridColumns: 4,
      horizontalPadding: 14,
      gridGap: 10,
      cardWidth: 185,
      railWidth: 0,
    });
    mockUseSafeAreaInsets.mockReturnValue({
      top: 24,
      right: 48,
      bottom: 24,
      left: 0,
    });

    const seriesTree = SeriesDetailScreen();
    const seriesList = findFirstElementByTypeName(
      seriesTree,
      (el) => 'contentContainerStyle' in el.props
    );
    expect(seriesList).not.toBeNull();
    expect(
      StyleSheet.flatten(
        seriesList?.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 14,
      paddingRight: 48,
      paddingBottom: 44,
    });

    const collectionTree = CollectionDetailScreen();
    const collectionList = findFirstElementByTypeName(
      collectionTree,
      (el) => 'contentContainerStyle' in el.props
    );
    expect(collectionList).not.toBeNull();
    expect(
      StyleSheet.flatten(
        collectionList?.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 14,
      paddingRight: 48,
      paddingBottom: 44,
    });

    const readlistTree = ReadListDetailScreen();
    const readlistList = findFirstElementByTypeName(
      readlistTree,
      (el) => 'contentContainerStyle' in el.props
    );
    expect(readlistList).not.toBeNull();
    expect(
      StyleSheet.flatten(
        readlistList?.props.contentContainerStyle as Record<string, unknown>
      )
    ).toMatchObject({
      paddingLeft: 14,
      paddingRight: 48,
      paddingBottom: 44,
    });
  });
});

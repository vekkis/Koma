import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { ReadingDirection } from '@/api/types';
import type { ReaderDirection, TapZoneLayout } from '@/reader/tapZones';
import type { ReaderBackgroundTheme } from '@/theme/colors';

export type SpreadMode = 'auto' | 'single' | 'double';
export type FitMode = 'contain' | 'width' | 'height';
export type PageTurnAnimation = 'slide' | 'book' | 'cover' | 'none';

export const PAGE_TURN_ANIMATIONS: readonly PageTurnAnimation[] = [
  'slide',
  'book',
  'cover',
  'none',
];

export function isValidPageTurnAnimation(value: unknown): value is PageTurnAnimation {
  return (
    typeof value === 'string' &&
    (PAGE_TURN_ANIMATIONS as readonly string[]).includes(value)
  );
}

export interface SeriesReaderPrefs {
  readingDirection?: ReaderDirection;
  spreadMode?: SpreadMode;
  separateCover?: boolean;
  fitMode?: FitMode;
  pageTurnAnimation?: PageTurnAnimation;
  continuousScroll?: boolean;
  autoDownloadNextCount?: number;
}

export interface SettingsState {
  defaultDirection: ReaderDirection;
  spreadMode: SpreadMode;
  separateCover: boolean;
  fitMode: FitMode;
  pageTurnAnimation: PageTurnAnimation;
  continuousScroll: boolean;
  backgroundTheme: ReaderBackgroundTheme;
  brightnessDim: number;
  tapZoneLayout: TapZoneLayout;
  prefetchWifiCount: number;
  prefetchCellularCount: number;
  autoDownloadNextCount: number;
  autoDownloadWifiOnly: boolean;
  seriesOverrides: Record<string, SeriesReaderPrefs>;

  setDefaults: (partial: Partial<Omit<SettingsState, 'seriesOverrides'>>) => void;
  setContinuousScroll: (continuousScroll: boolean) => void;
  setSeriesOverride: (seriesId: string, override: Partial<SeriesReaderPrefs>) => void;
  clearSeriesOverride: (seriesId: string) => void;
}

export function mapKomgaDirection(
  direction: ReadingDirection | undefined
): ReaderDirection | null {
  switch (direction) {
    case 'LEFT_TO_RIGHT':
      return 'LTR';
    case 'RIGHT_TO_LEFT':
      return 'RTL';
    case 'VERTICAL':
    case 'WEBTOON':
      return 'WEBTOON';
    default:
      return null;
  }
}

export interface EffectiveReaderPrefs {
  direction: ReaderDirection;
  spreadMode: SpreadMode;
  separateCover: boolean;
  fitMode: FitMode;
  pageTurnAnimation: PageTurnAnimation;
  continuousScroll: boolean;
  backgroundTheme: ReaderBackgroundTheme;
  brightnessDim: number;
  tapZoneLayout: TapZoneLayout;
  hasSeriesOverride: boolean;
}

export function resolveEffectiveReaderPrefs(
  settings: Pick<
    SettingsState,
    | 'defaultDirection'
    | 'spreadMode'
    | 'separateCover'
    | 'fitMode'
    | 'pageTurnAnimation'
    | 'continuousScroll'
    | 'backgroundTheme'
    | 'brightnessDim'
    | 'tapZoneLayout'
    | 'seriesOverrides'
  >,
  seriesId: string | undefined,
  komgaDirection?: ReadingDirection
): EffectiveReaderPrefs {
  const override = seriesId ? settings.seriesOverrides[seriesId] : undefined;
  const komgaMapped = mapKomgaDirection(komgaDirection);

  return {
    direction: override?.readingDirection ?? komgaMapped ?? settings.defaultDirection,
    spreadMode: override?.spreadMode ?? settings.spreadMode,
    separateCover: override?.separateCover ?? settings.separateCover,
    fitMode: override?.fitMode ?? settings.fitMode,
    pageTurnAnimation: override?.pageTurnAnimation ?? settings.pageTurnAnimation,
    continuousScroll: override?.continuousScroll ?? settings.continuousScroll,
    backgroundTheme: settings.backgroundTheme,
    brightnessDim: settings.brightnessDim,
    tapZoneLayout: settings.tapZoneLayout,
    hasSeriesOverride: Boolean(override && Object.keys(override).length > 0),
  };
}

export function clampAutoDownloadCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(50, Math.round(value)));
}

export function resolveEffectiveAutoDownloadCount(
  settings: Pick<SettingsState, 'autoDownloadNextCount' | 'seriesOverrides'>,
  seriesId: string | undefined
): number {
  const override = seriesId ? settings.seriesOverrides[seriesId]?.autoDownloadNextCount : undefined;
  if (override !== undefined) {
    return clampAutoDownloadCount(override);
  }
  return clampAutoDownloadCount(settings.autoDownloadNextCount);
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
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

      setDefaults: (partial) => set((state) => ({ ...state, ...partial })),

      setContinuousScroll: (continuousScroll) => set({ continuousScroll }),

      setSeriesOverride: (seriesId, override) =>
        set((state) => ({
          seriesOverrides: {
            ...state.seriesOverrides,
            [seriesId]: {
              ...state.seriesOverrides[seriesId],
              ...override,
            },
          },
        })),

      clearSeriesOverride: (seriesId) =>
        set((state) => {
          const next = { ...state.seriesOverrides };
          delete next[seriesId];
          return { seriesOverrides: next };
        }),
    }),
    {
      name: '@sivu/settings_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        defaultDirection: state.defaultDirection,
        spreadMode: state.spreadMode,
        separateCover: state.separateCover,
        fitMode: state.fitMode,
        pageTurnAnimation: state.pageTurnAnimation,
        continuousScroll: state.continuousScroll,
        backgroundTheme: state.backgroundTheme,
        brightnessDim: state.brightnessDim,
        tapZoneLayout: state.tapZoneLayout,
        prefetchWifiCount: state.prefetchWifiCount,
        prefetchCellularCount: state.prefetchCellularCount,
        autoDownloadNextCount: state.autoDownloadNextCount,
        autoDownloadWifiOnly: state.autoDownloadWifiOnly,
        seriesOverrides: state.seriesOverrides,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<SettingsState> | undefined) ?? {};
        return {
          ...currentState,
          ...persisted,
          pageTurnAnimation: isValidPageTurnAnimation(persisted.pageTurnAnimation)
            ? persisted.pageTurnAnimation
            : currentState.pageTurnAnimation,
          continuousScroll:
            typeof persisted.continuousScroll === 'boolean'
              ? persisted.continuousScroll
              : currentState.continuousScroll,
          seriesOverrides:
            persisted.seriesOverrides && typeof persisted.seriesOverrides === 'object'
              ? persisted.seriesOverrides
              : currentState.seriesOverrides,
        };
      },
    }
  )
);

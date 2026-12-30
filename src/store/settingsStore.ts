import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { ReadingDirection } from '@/api/types';
import {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  isSupportedLanguage,
  registerLanguageSetter,
  setI18nLanguage,
} from '@/i18n';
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
  language: AppLanguage;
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

  setLanguage: (language: AppLanguage) => void;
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

const safeSettingsStorage: StateStorage = {
  getItem: async (name) => {
    try {
      const raw = await AsyncStorage.getItem(name);
      if (raw === null || raw === undefined) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        setI18nLanguage(DEFAULT_LANGUAGE);
        return null;
      }
      return raw;
    } catch {
      setI18nLanguage(DEFAULT_LANGUAGE);
      return null;
    }
  },
  setItem: async (name, value) => {
    try {
      await AsyncStorage.setItem(name, value);
    } catch {
      // Ignore transient storage write errors
    }
  },
  removeItem: async (name) => {
    try {
      await AsyncStorage.removeItem(name);
    } catch {
      // Ignore transient storage delete errors
    }
  },
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      language: DEFAULT_LANGUAGE,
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

      setLanguage: (language) => {
        const normalized = isSupportedLanguage(language)
          ? language
          : DEFAULT_LANGUAGE;
        setI18nLanguage(normalized);
        set({ language: normalized });
      },

      setDefaults: (partial) =>
        set((state) => {
          if ('language' in partial) {
            const normalized = isSupportedLanguage(partial.language)
              ? partial.language
              : DEFAULT_LANGUAGE;
            setI18nLanguage(normalized);
            return { ...state, ...partial, language: normalized };
          }
          return { ...state, ...partial };
        }),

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
      storage: createJSONStorage(() => safeSettingsStorage),
      partialize: (state) => ({
        language: state.language,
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
        const language = isSupportedLanguage(persisted.language)
          ? persisted.language
          : DEFAULT_LANGUAGE;
        setI18nLanguage(language);
        return {
          ...currentState,
          ...persisted,
          language,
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

useSettingsStore.subscribe((state, prev) => {
  if (state.language !== prev.language) {
    const normalized = isSupportedLanguage(state.language)
      ? state.language
      : DEFAULT_LANGUAGE;
    setI18nLanguage(normalized);
    if (normalized !== state.language) {
      useSettingsStore.setState({ language: normalized });
    }
  }
});

registerLanguageSetter((lang) => {
  useSettingsStore.getState().setLanguage(lang);
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  type AppLanguage,
  getCurrentLanguage,
  setI18nLanguage,
} from '@/i18n';
import {
  resolveEffectiveReaderPrefs,
  useSettingsStore,
} from '@/store/settingsStore';

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

describe('settingsStore continuousScroll', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setI18nLanguage('en');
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
  });

  test('defaults continuousScroll to false', () => {
    expect(useSettingsStore.getState().continuousScroll).toBe(false);
    const prefs = resolveEffectiveReaderPrefs(
      useSettingsStore.getState(),
      'series-1'
    );
    expect(prefs.continuousScroll).toBe(false);
    expect(prefs.hasSeriesOverride).toBe(false);
  });

  test('setContinuousScroll and setDefaults toggle and persist continuousScroll', () => {
    useSettingsStore.getState().setContinuousScroll(true);
    expect(useSettingsStore.getState().continuousScroll).toBe(true);

    // Persisted payload includes continuousScroll
    expect(mockedStorage.setItem).toHaveBeenCalled();
    const lastCall = mockedStorage.setItem.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe('@sivu/settings_v1');
    const persisted = JSON.parse(lastCall?.[1] ?? '{}');
    expect(persisted.state.continuousScroll).toBe(true);

    useSettingsStore.getState().setDefaults({ continuousScroll: false });
    expect(useSettingsStore.getState().continuousScroll).toBe(false);
  });

  test('series override takes precedence over global continuousScroll and clears cleanly', () => {
    useSettingsStore.getState().setContinuousScroll(false);
    useSettingsStore.getState().setSeriesOverride('series-1', {
      continuousScroll: true,
    });

    const overridden = resolveEffectiveReaderPrefs(
      useSettingsStore.getState(),
      'series-1',
      'RIGHT_TO_LEFT'
    );
    expect(overridden.continuousScroll).toBe(true);
    expect(overridden.direction).toBe('RTL');
    expect(overridden.hasSeriesOverride).toBe(true);

    // Other series still use global default
    const otherSeries = resolveEffectiveReaderPrefs(
      useSettingsStore.getState(),
      'series-2'
    );
    expect(otherSeries.continuousScroll).toBe(false);
    expect(otherSeries.hasSeriesOverride).toBe(false);

    // Global true with series override false
    useSettingsStore.getState().setContinuousScroll(true);
    useSettingsStore.getState().setSeriesOverride('series-1', {
      continuousScroll: false,
    });
    expect(
      resolveEffectiveReaderPrefs(useSettingsStore.getState(), 'series-1')
        .continuousScroll
    ).toBe(false);

    // Clearing override reverts to global
    useSettingsStore.getState().clearSeriesOverride('series-1');
    const cleared = resolveEffectiveReaderPrefs(
      useSettingsStore.getState(),
      'series-1'
    );
    expect(cleared.continuousScroll).toBe(true);
    expect(cleared.hasSeriesOverride).toBe(false);
  });

  test('resolveEffectiveReaderPrefs preserves continuousScroll across LTR, RTL, and WEBTOON', () => {
    useSettingsStore.getState().setContinuousScroll(true);

    expect(
      resolveEffectiveReaderPrefs(
        useSettingsStore.getState(),
        's-ltr',
        'LEFT_TO_RIGHT'
      ).continuousScroll
    ).toBe(true);
    expect(
      resolveEffectiveReaderPrefs(
        useSettingsStore.getState(),
        's-rtl',
        'RIGHT_TO_LEFT'
      ).continuousScroll
    ).toBe(true);
    expect(
      resolveEffectiveReaderPrefs(
        useSettingsStore.getState(),
        's-wt',
        'WEBTOON'
      ).continuousScroll
    ).toBe(true);
  });

  test('rehydrates legacy persisted data missing continuousScroll safely as false', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: {
          defaultDirection: 'RTL',
          spreadMode: 'double',
          separateCover: false,
        },
        version: 0,
      })
    );

    await useSettingsStore.persist.rehydrate();

    const state = useSettingsStore.getState();
    expect(state.defaultDirection).toBe('RTL');
    expect(state.spreadMode).toBe('double');
    expect(state.separateCover).toBe(false);
    expect(state.continuousScroll).toBe(false);
  });

  test('rehydrates persisted continuousScroll true when present', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: {
          defaultDirection: 'LTR',
          continuousScroll: true,
          seriesOverrides: { 's-1': { continuousScroll: false } },
        },
        version: 0,
      })
    );

    await useSettingsStore.persist.rehydrate();

    const state = useSettingsStore.getState();
    expect(state.continuousScroll).toBe(true);
    expect(state.seriesOverrides['s-1']?.continuousScroll).toBe(false);
  });
});

describe('settingsStore language', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setI18nLanguage('en');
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
  });

  test('defaults language to en', () => {
    expect(useSettingsStore.getState().language).toBe('en');
    expect(getCurrentLanguage()).toBe('en');
  });

  test('setLanguage validates, persists, and syncs getCurrentLanguage', () => {
    useSettingsStore.getState().setLanguage('fi');

    expect(useSettingsStore.getState().language).toBe('fi');
    expect(getCurrentLanguage()).toBe('fi');

    expect(mockedStorage.setItem).toHaveBeenCalled();
    const lastCall = mockedStorage.setItem.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe('@sivu/settings_v1');
    const persisted = JSON.parse(lastCall?.[1] ?? '{}');
    expect(persisted.state.language).toBe('fi');
  });

  test('setDefaults({ language }) validates, persists, and syncs getCurrentLanguage', () => {
    useSettingsStore.getState().setDefaults({ language: 'fi' });

    expect(useSettingsStore.getState().language).toBe('fi');
    expect(getCurrentLanguage()).toBe('fi');

    const lastCall = mockedStorage.setItem.mock.calls.at(-1);
    const persisted = JSON.parse(lastCall?.[1] ?? '{}');
    expect(persisted.state.language).toBe('fi');
  });

  test('falls back to en when setLanguage or setDefaults receives invalid language', () => {
    useSettingsStore.getState().setLanguage('fi');
    expect(getCurrentLanguage()).toBe('fi');

    useSettingsStore.getState().setLanguage('xx' as AppLanguage);
    expect(useSettingsStore.getState().language).toBe('en');
    expect(getCurrentLanguage()).toBe('en');

    useSettingsStore.getState().setLanguage('fi');
    useSettingsStore.getState().setDefaults({ language: 'de' as AppLanguage });
    expect(useSettingsStore.getState().language).toBe('en');
    expect(getCurrentLanguage()).toBe('en');
  });

  test('rehydrates legacy persisted state missing language as en', async () => {
    useSettingsStore.getState().setLanguage('fi');
    expect(getCurrentLanguage()).toBe('fi');

    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: {
          defaultDirection: 'RTL',
        },
        version: 0,
      })
    );

    await useSettingsStore.persist.rehydrate();

    expect(useSettingsStore.getState().language).toBe('en');
    expect(getCurrentLanguage()).toBe('en');
    expect(useSettingsStore.getState().defaultDirection).toBe('RTL');
  });

  test('rehydrates valid persisted language and falls back to en on invalid persisted language', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        state: {
          language: 'fi',
        },
        version: 0,
      })
    );

    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().language).toBe('fi');
    expect(getCurrentLanguage()).toBe('fi');

    for (const invalid of ['de', '', null, 42]) {
      mockedStorage.getItem.mockResolvedValueOnce(
        JSON.stringify({
          state: {
            language: invalid,
          },
          version: 0,
        })
      );

      await useSettingsStore.persist.rehydrate();
      expect(useSettingsStore.getState().language).toBe('en');
      expect(getCurrentLanguage()).toBe('en');
    }
  });
});

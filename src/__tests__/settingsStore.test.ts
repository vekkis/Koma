import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  resolveEffectiveReaderPrefs,
  useSettingsStore,
} from '@/store/settingsStore';

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

describe('settingsStore continuousScroll', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
    expect(lastCall?.[0]).toBe('@koma/settings_v1');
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

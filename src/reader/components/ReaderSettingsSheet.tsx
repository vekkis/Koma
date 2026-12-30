import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from '@/i18n';
import type { ReaderDirection, TapZoneLayout } from '@/reader/tapZones';
import type {
  EffectiveReaderPrefs,
  FitMode,
  PageTurnAnimation,
  SpreadMode,
} from '@/store/settingsStore';
import { colors, type ReaderBackgroundTheme, readerThemes } from '@/theme/colors';
import {
  createOrientationInsetCache,
  type EdgeInsetsLike,
  getBottomInsetPadding,
  getHorizontalSafePadding,
  resolveOrientationInsets,
} from '@/theme/safeArea';

export interface ReaderSettingsSheetProps {
  visible: boolean;
  seriesId: string;
  prefs: EffectiveReaderPrefs;
  onClose: () => void;
  onUpdateSeries: (
    partial: Partial<{
      readingDirection: ReaderDirection;
      spreadMode: SpreadMode;
      separateCover: boolean;
      fitMode: FitMode;
      pageTurnAnimation: PageTurnAnimation;
      continuousScroll: boolean;
    }>
  ) => void;
  onResetSeries: () => void;
  onUpdateGlobal: (
    partial: Partial<{
      defaultDirection: ReaderDirection;
      spreadMode: SpreadMode;
      separateCover: boolean;
      fitMode: FitMode;
      pageTurnAnimation: PageTurnAnimation;
      continuousScroll: boolean;
      backgroundTheme: ReaderBackgroundTheme;
      brightnessDim: number;
      tapZoneLayout: TapZoneLayout;
    }>
  ) => void;
}

function OptionGroup<T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.segmentRow}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const DIM_STEPS = [0, 0.15, 0.3, 0.45, 0.6];

const MODAL_SUPPORTED_ORIENTATIONS: Array<
  'portrait' | 'portrait-upside-down' | 'landscape' | 'landscape-left' | 'landscape-right'
> = [
  'portrait',
  'portrait-upside-down',
  'landscape',
  'landscape-left',
  'landscape-right',
];

interface ReaderSettingsSheetContentProps {
  prefs: EffectiveReaderPrefs;
  fallbackInsets: EdgeInsetsLike;
  onClose: () => void;
  onUpdateSeries: ReaderSettingsSheetProps['onUpdateSeries'];
  onResetSeries: () => void;
  onUpdateGlobal: ReaderSettingsSheetProps['onUpdateGlobal'];
}

export function ReaderSettingsSheetContent({
  prefs,
  fallbackInsets,
  onClose,
  onUpdateSeries,
  onResetSeries,
  onUpdateGlobal,
}: ReaderSettingsSheetContentProps) {
  const { t } = useTranslation();
  const rawInnerInsets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const innerCacheRef = useRef(createOrientationInsetCache());
  const resolvedInner = resolveOrientationInsets(
    rawInnerInsets,
    isLandscape,
    innerCacheRef.current
  );
  const innerInsets: EdgeInsetsLike =
    resolvedInner.bottom === 0 &&
    resolvedInner.left === 0 &&
    resolvedInner.right === 0 &&
    (fallbackInsets.bottom > 0 ||
      fallbackInsets.left > 0 ||
      fallbackInsets.right > 0)
      ? {
          top: Math.max(resolvedInner.top, fallbackInsets.top),
          right: fallbackInsets.right,
          bottom: fallbackInsets.bottom,
          left: fallbackInsets.left,
        }
      : resolvedInner;

  const horizontalSafe = getHorizontalSafePadding(innerInsets, 18);
  const bottomPadding = getBottomInsetPadding(innerInsets, 20, 12);

  const [scope, setScope] = useState<'series' | 'global'>('series');

  const updateDirectional = (
    key: 'readingDirection' | 'spreadMode' | 'separateCover' | 'fitMode' | 'pageTurnAnimation',
    val: ReaderDirection | SpreadMode | boolean | FitMode | PageTurnAnimation
  ) => {
    if (scope === 'series') {
      onUpdateSeries({ [key]: val });
    } else {
      if (key === 'readingDirection') {
        onUpdateGlobal({ defaultDirection: val as ReaderDirection });
      } else {
        onUpdateGlobal({ [key]: val });
      }
    }
  };

  const updateContinuousScroll = (val: boolean) => {
    if (scope === 'series') {
      onUpdateSeries({ continuousScroll: val });
    } else {
      onUpdateGlobal({ continuousScroll: val });
    }
  };

  return (
    <>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          {
            paddingBottom: bottomPadding,
            paddingLeft: innerInsets.left,
            paddingRight: innerInsets.right,
          },
        ]}
      >
        <View style={styles.handle} />
        <View style={[styles.header, horizontalSafe]}>
          <Text style={styles.headerTitle}>{t('reader.settingsTitle')}</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color={colors.textSecondary} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, horizontalSafe]}
        >
          <OptionGroup
            title={t('reader.settingsScopeTitle')}
            value={scope}
            onChange={setScope}
            options={[
              { value: 'series', label: t('reader.settingsScopeSeries') },
              { value: 'global', label: t('reader.settingsScopeGlobal') },
            ]}
          />

          <OptionGroup
            title={t('reader.settingsDirectionTitle')}
            value={prefs.direction}
            onChange={(val) => updateDirectional('readingDirection', val)}
            options={[
              { value: 'LTR', label: t('reader.settingsDirectionLtr') },
              { value: 'RTL', label: t('reader.settingsDirectionRtl') },
              { value: 'WEBTOON', label: t('reader.settingsDirectionWebtoon') },
            ]}
          />

          <View style={styles.switchRow}>
            <View style={styles.switchLabelWrap}>
              <Text style={styles.groupTitle}>{t('settings.continuousScroll')}</Text>
              <Text style={styles.switchHint}>
                {t('settings.continuousScrollHint')}
              </Text>
            </View>
            <Switch
              value={prefs.continuousScroll}
              onValueChange={updateContinuousScroll}
              trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          {prefs.direction !== 'WEBTOON' ? (
            <>
              <OptionGroup
                title={t('reader.settingsSpreadTitle')}
                value={prefs.spreadMode}
                onChange={(val) => updateDirectional('spreadMode', val)}
                options={[
                  { value: 'auto', label: t('reader.settingsSpreadAuto') },
                  { value: 'single', label: t('reader.settingsSpreadSingle') },
                  { value: 'double', label: t('reader.settingsSpreadDouble') },
                ]}
              />

              <View style={styles.switchRow}>
                <View style={styles.switchLabelWrap}>
                  <Text style={styles.groupTitle}>{t('reader.settingsSeparateCover')}</Text>
                  <Text style={styles.switchHint}>
                    {t('reader.settingsSeparateCoverHint')}
                  </Text>
                </View>
                <Switch
                  value={prefs.separateCover}
                  onValueChange={(val) => updateDirectional('separateCover', val)}
                  trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <OptionGroup
                title={t('reader.settingsFitTitle')}
                value={prefs.fitMode}
                onChange={(val) => updateDirectional('fitMode', val)}
                options={[
                  { value: 'contain', label: t('reader.settingsFitContain') },
                  { value: 'width', label: t('reader.settingsFitWidth') },
                  { value: 'height', label: t('reader.settingsFitHeight') },
                ]}
              />

              {!prefs.continuousScroll ? (
                <OptionGroup
                  title={t('reader.settingsPageTurnTitle')}
                  value={prefs.pageTurnAnimation}
                  onChange={(val) => updateDirectional('pageTurnAnimation', val)}
                  options={[
                    { value: 'slide', label: t('settings.animSlide') },
                    { value: 'book', label: t('settings.animBook') },
                    { value: 'cover', label: t('settings.animCover') },
                    { value: 'none', label: t('settings.animNone') },
                  ]}
                />
              ) : null}
            </>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.group}>
            <Text style={styles.groupTitle}>{t('reader.settingsBackgroundTitle')}</Text>
            <View style={styles.themeRow}>
              {(Object.keys(readerThemes) as ReaderBackgroundTheme[]).map((key) => {
                const theme = readerThemes[key];
                const active = prefs.backgroundTheme === key;
                return (
                  <Pressable
                    key={key}
                    style={[styles.themeChip, active && styles.themeChipActive]}
                    onPress={() => onUpdateGlobal({ backgroundTheme: key })}
                  >
                    <View
                      style={[
                        styles.swatch,
                        { backgroundColor: theme.background },
                      ]}
                    />
                    <Text style={styles.themeLabel}>{t(`readerTheme.${key}`)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.group}>
            <Text style={styles.groupTitle}>
              {t('reader.settingsNightDimming', {
                percent: Math.round(prefs.brightnessDim * 100),
              })}
            </Text>
            <View style={styles.segmentRow}>
              {DIM_STEPS.map((step) => {
                const active = Math.abs(prefs.brightnessDim - step) < 0.05;
                return (
                  <Pressable
                    key={step}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                    onPress={() => onUpdateGlobal({ brightnessDim: step })}
                  >
                    <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                      {Math.round(step * 100)}%
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <OptionGroup
            title={t('reader.settingsTapZonesTitle')}
            value={prefs.tapZoneLayout}
            onChange={(val) => onUpdateGlobal({ tapZoneLayout: val })}
            options={[
              { value: 'standard', label: t('reader.settingsTapStandard') },
              { value: 'l-shaped', label: t('reader.settingsTapLShaped') },
              { value: 'swipe-only', label: t('reader.settingsTapSwipeOnly') },
            ]}
          />

          {prefs.hasSeriesOverride ? (
            <Pressable style={styles.resetBtn} onPress={onResetSeries}>
              <Text style={styles.resetBtnText}>{t('reader.settingsResetSeries')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    </>
  );
}

export function ReaderSettingsSheet({
  visible,
  prefs,
  onClose,
  onUpdateSeries,
  onResetSeries,
  onUpdateGlobal,
}: ReaderSettingsSheetProps) {
  const parentInsets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const parentCacheRef = useRef(createOrientationInsetCache());
  const effectiveParentInsets = resolveOrientationInsets(
    parentInsets,
    isLandscape,
    parentCacheRef.current
  );

  const initialMetrics = useMemo(
    () => ({
      frame: {
        x: 0,
        y: 0,
        width: Math.max(1, width),
        height: Math.max(1, height),
      },
      insets: effectiveParentInsets,
    }),
    [width, height, effectiveParentInsets]
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={MODAL_SUPPORTED_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <SafeAreaProvider initialMetrics={initialMetrics}>
        <ReaderSettingsSheetContent
          prefs={prefs}
          fallbackInsets={effectiveParentInsets}
          onClose={onClose}
          onUpdateSeries={onUpdateSeries}
          onResetSeries={onResetSeries}
          onUpdateGlobal={onUpdateGlobal}
        />
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '78%',
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginTop: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 16,
    paddingBottom: 18,
  },
  group: {
    gap: 8,
  },
  groupTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: colors.primaryLight,
  },
  segmentText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  segmentTextActive: {
    color: colors.primaryLight,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabelWrap: {
    flex: 1,
    gap: 2,
  },
  switchHint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  themeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  themeChipActive: {
    borderColor: colors.primaryLight,
    backgroundColor: colors.primaryMuted,
  },
  swatch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  themeLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  resetBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
  },
  resetBtnText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
});

import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ReaderDirection, TapZoneLayout } from '@/reader/tapZones';
import type {
  EffectiveReaderPrefs,
  FitMode,
  SpreadMode,
} from '@/store/settingsStore';
import { colors, type ReaderBackgroundTheme, readerThemes } from '@/theme/colors';

interface ReaderSettingsSheetProps {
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
    }>
  ) => void;
  onResetSeries: () => void;
  onUpdateGlobal: (
    partial: Partial<{
      defaultDirection: ReaderDirection;
      spreadMode: SpreadMode;
      separateCover: boolean;
      fitMode: FitMode;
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

export function ReaderSettingsSheet({
  visible,
  prefs,
  onClose,
  onUpdateSeries,
  onResetSeries,
  onUpdateGlobal,
}: ReaderSettingsSheetProps) {
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState<'series' | 'global'>('series');

  const updateDirectional = (
    key: 'readingDirection' | 'spreadMode' | 'separateCover' | 'fitMode',
    val: ReaderDirection | SpreadMode | boolean | FitMode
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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Lukijan asetukset</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color={colors.textSecondary} />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <OptionGroup
            title="Kohdistus (lukusuunta ja asettelu)"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'series', label: 'Tämä sarja' },
              { value: 'global', label: 'Oletusasetukset' },
            ]}
          />

          <OptionGroup
            title="Lukusuunta"
            value={prefs.direction}
            onChange={(val) => updateDirectional('readingDirection', val)}
            options={[
              { value: 'LTR', label: 'Länsimainen (LTR)' },
              { value: 'RTL', label: 'Manga (RTL)' },
              { value: 'WEBTOON', label: 'Webtoon' },
            ]}
          />

          {prefs.direction !== 'WEBTOON' ? (
            <>
              <OptionGroup
                title="Sivuasettelu"
                value={prefs.spreadMode}
                onChange={(val) => updateDirectional('spreadMode', val)}
                options={[
                  { value: 'auto', label: 'Automaattinen' },
                  { value: 'single', label: '1 sivu' },
                  { value: 'double', label: '2 sivua' },
                ]}
              />

              <View style={styles.switchRow}>
                <View style={styles.switchLabelWrap}>
                  <Text style={styles.groupTitle}>Erottele kansisivu</Text>
                  <Text style={styles.switchHint}>
                    Näytä sivu 1 yksinään, jotta aukeamat pysyvät kohdakkain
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
                title="Sovitustila"
                value={prefs.fitMode}
                onChange={(val) => updateDirectional('fitMode', val)}
                options={[
                  { value: 'contain', label: 'Sovita ruutuun' },
                  { value: 'width', label: 'Leveys' },
                  { value: 'height', label: 'Korkeus' },
                ]}
              />
            </>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.group}>
            <Text style={styles.groupTitle}>Taustaväri</Text>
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
                    <Text style={styles.themeLabel}>{theme.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.group}>
            <Text style={styles.groupTitle}>
              Yöhimmennys ({Math.round(prefs.brightnessDim * 100)} %)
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
            title="Kosketusalueet"
            value={prefs.tapZoneLayout}
            onChange={(val) => onUpdateGlobal({ tapZoneLayout: val })}
            options={[
              { value: 'standard', label: 'Standardi' },
              { value: 'l-shaped', label: 'L-muoto' },
              { value: 'swipe-only', label: 'Vain pyyhkäisy' },
            ]}
          />

          {prefs.hasSeriesOverride ? (
            <Pressable style={styles.resetBtn} onPress={onResetSeries}>
              <Text style={styles.resetBtnText}>Palauta sarjan oletusasetukset</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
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

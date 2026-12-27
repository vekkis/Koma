import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuthStore } from '@/auth/authStore';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { formatBytes } from '@/downloads/localFirst';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import type { ReaderDirection, TapZoneLayout } from '@/reader/tapZones';
import {
  type FitMode,
  type PageTurnAnimation,
  type SpreadMode,
  clampAutoDownloadCount,
  useSettingsStore,
} from '@/store/settingsStore';
import { useSyncStore } from '@/sync/progressSyncManager';
import { progressSyncManager, queryClient } from '@/sync/syncService';
import { colors, type ReaderBackgroundTheme, readerThemes } from '@/theme/colors';
import { getCurrentAppVersion } from '@/updater/githubUpdater';
import { useUpdateStore } from '@/updater/updateStore';

function SegmentedRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={styles.segmentRow}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            style={[styles.segmentBtn, active && styles.segmentActive]}
            onPress={() => onChange(opt.value)}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { horizontalPadding } = useResponsiveLayout();

  const credentials = useAuthStore((s) => s.credentials);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const settings = useSettingsStore();
  const syncStatus = useSyncStore();
  const downloadCount = useDownloadStore((s) => s.completedCount);
  const downloadBytes = useDownloadStore((s) => s.totalBytes);
  const updateState = useUpdateStore();
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [autoCountDraft, setAutoCountDraft] = useState(
    String(settings.autoDownloadNextCount)
  );

  useEffect(() => {
    setAutoCountDraft(String(settings.autoDownloadNextCount));
  }, [settings.autoDownloadNextCount]);

  const applyAutoDownloadCount = (nextValue: number) => {
    const clamped = clampAutoDownloadCount(nextValue);
    settings.setDefaults({ autoDownloadNextCount: clamped });
    setAutoCountDraft(String(clamped));
  };

  const handleSyncNow = async () => {
    await progressSyncManager.flushAllPending();
    await queryClient.invalidateQueries({ queryKey: ['keepReading'] });
    await queryClient.invalidateQueries({ queryKey: ['onDeck'] });
  };

  const handleClearCache = async () => {
    await Image.clearMemoryCache();
    await Image.clearDiskCache();
    setCacheMessage('Kuvavälimuisti tyhjennetty.');
    setTimeout(() => setCacheMessage(null), 3000);
  };

  const handleLogout = () => {
    const doLogout = async () => {
      await progressSyncManager.flushAllPending();
      await logout();
      queryClient.clear();
      router.replace('/login');
    };

    Alert.alert(
      'Kirjaudu ulos',
      'Haluatko kirjautua ulos tästä Komga-palvelimesta?',
      [
        { text: 'Peruuta', style: 'cancel' },
        { text: 'Kirjaudu ulos', style: 'destructive', onPress: () => void doLogout() },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top }]}
      contentContainerStyle={{
        paddingLeft: Math.max(horizontalPadding, insets.left),
        paddingRight: Math.max(horizontalPadding, insets.right),
        paddingBottom: Math.max(32, insets.bottom + 20),
        gap: 18,
      }}
    >
      <Text style={styles.heading}>Asetukset</Text>

      {/* Server & Account */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Palvelin ja tili</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Palvelin</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {credentials?.serverUrl ?? '—'}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Käyttäjä</Text>
          <Text style={styles.infoValue}>{user?.email ?? 'Yhdistetty'}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Kirjautumistapa</Text>
          <Text style={styles.infoValue}>
            {credentials?.authType === 'apiKey' ? 'API-avain' : 'Sähköposti & salasana'}
          </Text>
        </View>
        <Pressable style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          <Text style={styles.logoutText}>Kirjaudu ulos / Vaihda palvelinta</Text>
        </Pressable>
      </View>

      {/* Sync status */}
      <View style={styles.card}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardTitle}>Sivutason synkronointi</Text>
          <SyncStatusBadge />
        </View>
        <Text style={styles.hint}>
          Jonossa olevia päivityksiä: {syncStatus.pendingCount}
          {Object.keys(syncStatus.conflicts).length > 0
            ? ` • Ristiriitoja: ${Object.keys(syncStatus.conflicts).length}`
            : ''}
        </Text>
        {syncStatus.lastError ? (
          <Text style={styles.errorText}>{syncStatus.lastError}</Text>
        ) : null}
        <Pressable style={styles.secondaryBtn} onPress={() => void handleSyncNow()}>
          <Ionicons name="sync-outline" size={18} color={colors.primaryLight} />
          <Text style={styles.secondaryBtnText}>Synkronoi nyt</Text>
        </Pressable>
      </View>

      {/* Reader defaults */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Lukijan oletusasetukset</Text>

        <Text style={styles.label}>Oletuslukusuunta</Text>
        <SegmentedRow<ReaderDirection>
          value={settings.defaultDirection}
          onChange={(v) => settings.setDefaults({ defaultDirection: v })}
          options={[
            { value: 'LTR', label: 'LTR' },
            { value: 'RTL', label: 'RTL (Manga)' },
            { value: 'WEBTOON', label: 'Webtoon' },
          ]}
        />

        <Text style={styles.label}>Aukeamatila</Text>
        <SegmentedRow<SpreadMode>
          value={settings.spreadMode}
          onChange={(v) => settings.setDefaults({ spreadMode: v })}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'single', label: '1 sivu' },
            { value: 'double', label: '2 sivua' },
          ]}
        />

        <View style={styles.switchRow}>
          <Text style={[styles.label, styles.switchLabel]}>
            Erottele kansisivu aukeamatilassa
          </Text>
          <Switch
            value={settings.separateCover}
            onValueChange={(v) => settings.setDefaults({ separateCover: v })}
            trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.label}>Jatkuva vieritys</Text>
            <Text style={styles.switchHint}>
              Vieritä sivuja yhtäjaksoisesti kirjan läpi ja jatka saumattomasti seuraavaan kirjaan
            </Text>
          </View>
          <Switch
            value={settings.continuousScroll}
            onValueChange={(v) => settings.setContinuousScroll(v)}
            trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <Text style={styles.label}>Sovitustila</Text>
        <SegmentedRow<FitMode>
          value={settings.fitMode}
          onChange={(v) => settings.setDefaults({ fitMode: v })}
          options={[
            { value: 'contain', label: 'Sovita' },
            { value: 'width', label: 'Leveys' },
            { value: 'height', label: 'Korkeus' },
          ]}
        />

        <Text style={styles.label}>Sivunkääntöanimaatio</Text>
        <SegmentedRow<PageTurnAnimation>
          value={settings.pageTurnAnimation}
          onChange={(v) => settings.setDefaults({ pageTurnAnimation: v })}
          options={[
            { value: 'slide', label: 'Perinteinen' },
            { value: 'book', label: 'Kirja (3D)' },
            { value: 'cover', label: 'Liuku päältä' },
            { value: 'none', label: 'Ei animaatiota' },
          ]}
        />

        <Text style={styles.label}>Taustaväri</Text>
        <SegmentedRow<ReaderBackgroundTheme>
          value={settings.backgroundTheme}
          onChange={(v) => settings.setDefaults({ backgroundTheme: v })}
          options={(Object.keys(readerThemes) as ReaderBackgroundTheme[]).map((k) => ({
            value: k,
            label: readerThemes[k].label,
          }))}
        />

        <Text style={styles.label}>Kosketusalueet</Text>
        <SegmentedRow<TapZoneLayout>
          value={settings.tapZoneLayout}
          onChange={(v) => settings.setDefaults({ tapZoneLayout: v })}
          options={[
            { value: 'standard', label: 'Standardi' },
            { value: 'l-shaped', label: 'L-muoto' },
            { value: 'swipe-only', label: 'Pyyhkäisy' },
          ]}
        />
      </View>

      {/* Prefetch & Cache */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Esilataus ja välimuisti</Text>
        <Text style={styles.label}>Esiladattavat sivut Wi-Fi:ssä</Text>
        <SegmentedRow
          value={String(settings.prefetchWifiCount)}
          onChange={(v) => settings.setDefaults({ prefetchWifiCount: Number(v) })}
          options={[
            { value: '2', label: '2' },
            { value: '5', label: '5' },
            { value: '8', label: '8' },
            { value: '12', label: '12' },
          ]}
        />

        <Text style={styles.label}>Esiladattavat sivut mobiilidatalla</Text>
        <SegmentedRow
          value={String(settings.prefetchCellularCount)}
          onChange={(v) => settings.setDefaults({ prefetchCellularCount: Number(v) })}
          options={[
            { value: '0', label: '0' },
            { value: '2', label: '2' },
            { value: '4', label: '4' },
          ]}
        />

        <Pressable style={styles.secondaryBtn} onPress={() => void handleClearCache()}>
          <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
          <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
            Tyhjennä kuvavälimuisti
          </Text>
        </Pressable>
        {cacheMessage ? <Text style={styles.successText}>{cacheMessage}</Text> : null}
      </View>

      {/* Offline downloads */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Offline-lataukset</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Ladatut kirjat</Text>
          <Text style={styles.infoValue}>
            {downloadCount} ({formatBytes(downloadBytes)})
          </Text>
        </View>

        <View style={styles.divider} />

        <Text style={styles.label}>
          Automaattinen lataus (seuraavat lukemattomat)
        </Text>
        <Text style={styles.hint}>
          Lataa automaattisesti valitun määrän seuraavia lukemattomia kirjoja
          sarjasta lukemisen aikana (0 = pois). Voit myös asettaa sarjakohtaisen
          määrän sarjan sivulla.
        </Text>

        <SegmentedRow
          value={String(settings.autoDownloadNextCount)}
          onChange={(v) => applyAutoDownloadCount(Number(v))}
          options={[
            { value: '0', label: 'Pois' },
            { value: '1', label: '1' },
            { value: '3', label: '3' },
            { value: '5', label: '5' },
            { value: '10', label: '10' },
          ]}
        />

        <View style={styles.stepperRow}>
          <Text style={styles.infoLabel}>Oma määrä (0–50)</Text>
          <View style={styles.stepperControls}>
            <Pressable
              style={styles.stepperBtn}
              onPress={() =>
                applyAutoDownloadCount(settings.autoDownloadNextCount - 1)
              }
            >
              <Ionicons name="remove" size={18} color={colors.text} />
            </Pressable>
            <TextInput
              style={styles.stepperInput}
              value={autoCountDraft}
              onChangeText={(text) => {
                const digits = text.replace(/[^0-9]/g, '');
                setAutoCountDraft(digits);
                if (digits !== '') {
                  const parsed = Number(digits);
                  if (Number.isFinite(parsed)) {
                    settings.setDefaults({
                      autoDownloadNextCount: clampAutoDownloadCount(parsed),
                    });
                  }
                }
              }}
              onBlur={() =>
                applyAutoDownloadCount(
                  autoCountDraft === '' ? 0 : Number(autoCountDraft)
                )
              }
              keyboardType="number-pad"
              maxLength={2}
              selectTextOnFocus
            />
            <Pressable
              style={styles.stepperBtn}
              onPress={() =>
                applyAutoDownloadCount(settings.autoDownloadNextCount + 1)
              }
            >
              <Ionicons name="add" size={18} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.label}>Automaattinen lataus vain Wi-Fi:ssä</Text>
          <Switch
            value={settings.autoDownloadWifiOnly}
            onValueChange={(v) =>
              settings.setDefaults({ autoDownloadWifiOnly: v })
            }
            trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <Pressable
          style={styles.secondaryBtn}
          onPress={() => router.push('/(tabs)/downloads')}
        >
          <Ionicons name="cloud-done-outline" size={18} color={colors.primaryLight} />
          <Text style={styles.secondaryBtnText}>Hallitse ladattuja kirjoja</Text>
        </Pressable>
        {downloadCount > 0 ? (
          <Pressable
            style={styles.logoutBtn}
            onPress={() => {
              Alert.alert(
                'Poista kaikki ladatut kirjat',
                `Poistetaan ${downloadCount} kirjaa (${formatBytes(downloadBytes)}) laitteen muistista?`,
                [
                  { text: 'Peruuta', style: 'cancel' },
                  {
                    text: 'Poista kaikki',
                    style: 'destructive',
                    onPress: () => void downloadManager.clearAllDownloads(),
                  },
                ]
              );
            }}
          >
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.logoutText}>Poista kaikki ladatut kirjat</Text>
          </Pressable>
        ) : null}
      </View>

      {/* App updates */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Sovelluksen päivitykset</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Nykyinen versio</Text>
          <Text style={styles.infoValue}>v{getCurrentAppVersion()}</Text>
        </View>

        {updateState.status === 'checking' ? (
          <Text style={styles.hint}>Tarkistetaan päivityksiä…</Text>
        ) : updateState.status === 'up_to_date' ? (
          <Text style={styles.updateSuccessText}>Käytössä on uusin versio.</Text>
        ) : updateState.status === 'available' && updateState.updateInfo ? (
          <View style={styles.updateDetails}>
            <Text style={styles.updateHighlight}>
              Uusi versio saatavilla: {updateState.updateInfo.latestTag}
              {updateState.updateInfo.apkSizeBytes > 0
                ? ` (${formatBytes(updateState.updateInfo.apkSizeBytes)})`
                : ''}
            </Text>
            {updateState.updateInfo.releaseNotes ? (
              <Text style={styles.hint} numberOfLines={4}>
                {updateState.updateInfo.releaseNotes}
              </Text>
            ) : null}
          </View>
        ) : updateState.status === 'downloading' && updateState.progress ? (
          <View style={styles.updateDetails}>
            <Text style={styles.hint}>
              Ladataan päivitystä:{' '}
              {formatBytes(updateState.progress.bytesWritten)}
              {updateState.progress.totalBytes > 0
                ? ` / ${formatBytes(updateState.progress.totalBytes)}`
                : ''}
              {` • ${updateState.progress.percent}%`}
            </Text>
            <View style={styles.updateProgressTrack}>
              <View
                style={[
                  styles.updateProgressFill,
                  { width: `${updateState.progress.percent}%` },
                ]}
              />
            </View>
          </View>
        ) : updateState.status === 'installing' ? (
          <Text style={styles.hint}>Avataan Androidin asennusohjelmaa…</Text>
        ) : updateState.status === 'error' && updateState.errorMessage ? (
          <Text style={styles.errorText}>{updateState.errorMessage}</Text>
        ) : null}

        {updateState.status === 'available' && updateState.updateInfo ? (
          <Pressable
            style={styles.primaryBtn}
            onPress={() => void updateState.downloadAndInstall()}
          >
            <Ionicons
              name="download-outline"
              size={18}
              color={colors.textOnPrimary}
            />
            <Text style={styles.primaryBtnText}>
              {Platform.OS === 'android'
                ? `Lataa ja asenna ${updateState.updateInfo.latestTag}`
                : `Avaa julkaisu ${updateState.updateInfo.latestTag}`}
            </Text>
          </Pressable>
        ) : updateState.status === 'downloading' ? (
          <Pressable
            style={styles.logoutBtn}
            onPress={() => updateState.cancelDownload()}
          >
            <Ionicons name="close-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.logoutText}>Peruuta lataus</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[
              styles.secondaryBtn,
              updateState.status === 'checking' && styles.btnDisabled,
            ]}
            disabled={updateState.status === 'checking'}
            onPress={() => void updateState.checkForUpdates(false)}
          >
            <Ionicons name="refresh-outline" size={18} color={colors.primaryLight} />
            <Text style={styles.secondaryBtnText}>Tarkista päivitykset</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    paddingTop: 14,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  infoLabel: {
    color: colors.textMuted,
    fontSize: 13,
  },
  infoValue: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  label: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  hint: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
  },
  successText: {
    color: colors.success,
    fontSize: 12,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: {
    flex: 1,
    flexShrink: 1,
  },
  switchLabelWrap: {
    flex: 1,
    flexShrink: 1,
    gap: 2,
  },
  switchHint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 9,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: colors.primaryLight,
  },
  segmentText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: colors.primaryLight,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  secondaryBtnText: {
    color: colors.primaryLight,
    fontSize: 14,
    fontWeight: '600',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: colors.dangerMuted,
    marginTop: 4,
  },
  logoutText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    width: 48,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 0,
  },
  updateDetails: {
    gap: 6,
  },
  updateHighlight: {
    color: colors.primaryLight,
    fontSize: 13,
    fontWeight: '700',
  },
  updateSuccessText: {
    color: colors.success,
    fontSize: 13,
    fontWeight: '600',
  },
  updateProgressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  updateProgressFill: {
    height: '100%',
    backgroundColor: colors.primaryLight,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  primaryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
});

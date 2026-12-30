import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatBytes } from '@/downloads/localFirst';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { useUpdateStore } from '@/updater/updateStore';

export function UpdateBanner({ horizontalPadding = 16 }: { horizontalPadding?: number }) {
  const { t, language } = useTranslation();
  const status = useUpdateStore((s) => s.status);
  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const progress = useUpdateStore((s) => s.progress);
  const dismissedTag = useUpdateStore((s) => s.dismissedTag);
  const downloadAndInstall = useUpdateStore((s) => s.downloadAndInstall);
  const cancelDownload = useUpdateStore((s) => s.cancelDownload);
  const dismissBanner = useUpdateStore((s) => s.dismissBanner);

  if (Platform.OS !== 'android' || !updateInfo) return null;
  if (status !== 'available' && status !== 'downloading' && status !== 'installing') {
    return null;
  }
  if (status === 'available' && dismissedTag === updateInfo.latestTag) {
    return null;
  }

  return (
    <View style={[styles.container, { marginHorizontal: horizontalPadding }]}>
      <View style={styles.row}>
        <Ionicons name="arrow-up-circle" size={22} color={colors.primaryLight} />
        <View style={styles.textCol}>
          <Text style={styles.title} numberOfLines={1}>
            {t('updater.bannerTitle', { tag: updateInfo.latestTag })}
          </Text>
          {status === 'downloading' && progress ? (
            <Text style={styles.subtitle}>
              {formatBytes(progress.bytesWritten, language)}
              {progress.totalBytes > 0
                ? ` / ${formatBytes(progress.totalBytes, language)}`
                : ''}
              {` • ${progress.percent}%`}
            </Text>
          ) : status === 'installing' ? (
            <Text style={styles.subtitle}>{t('updater.openingInstaller')}</Text>
          ) : updateInfo.apkSizeBytes > 0 ? (
            <Text style={styles.subtitle}>
              {t('updater.apkSize', {
                size: formatBytes(updateInfo.apkSizeBytes, language),
              })}
            </Text>
          ) : null}
        </View>

        {status === 'available' ? (
          <View style={styles.actions}>
            <Pressable
              style={styles.updateBtn}
              onPress={() => void downloadAndInstall()}
            >
              <Text style={styles.updateBtnText}>{t('updater.updateBtn')}</Text>
            </Pressable>
            <Pressable
              style={styles.dismissBtn}
              onPress={dismissBanner}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
        ) : status === 'downloading' ? (
          <Pressable style={styles.cancelBtn} onPress={cancelDownload}>
            <Text style={styles.cancelBtnText}>{t('common.cancel')}</Text>
          </Pressable>
        ) : null}
      </View>

      {status === 'downloading' && progress ? (
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { width: `${progress.percent}%` }]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  updateBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  updateBtnText: {
    color: colors.textOnPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  cancelBtn: {
    backgroundColor: colors.dangerMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  cancelBtnText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '700',
  },
  dismissBtn: {
    padding: 4,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primaryLight,
  },
});

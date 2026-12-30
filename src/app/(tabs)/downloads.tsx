import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthenticatedImage } from '@/components/AuthenticatedImage';
import { EmptyState } from '@/components/StateViews';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import {
  formatBytes,
  resolveBookCoverSource,
} from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import { useKomgaClient } from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

interface SeriesGroup {
  seriesId: string;
  seriesTitle: string;
  items: DownloadedBookRecord[];
  totalBytes: number;
}

export default function DownloadsScreen() {
  const { t, language } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useKomgaClient();
  const { isTablet, horizontalPadding } = useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(
    isTablet ? { ...insets, left: 0 } : insets,
    horizontalPadding
  );

  const booksMap = useDownloadStore((s) => s.books);
  const totalBytes = useDownloadStore((s) => s.totalBytes);
  const completedCount = useDownloadStore((s) => s.completedCount);

  const { activeOrQueued, groups } = useMemo(() => {
    const all = Object.values(booksMap);
    const active = all.filter((r) => r.status !== 'completed');
    const done = all.filter((r) => r.status === 'completed');

    const groupMap = new Map<string, SeriesGroup>();
    for (const rec of done) {
      let group = groupMap.get(rec.seriesId);
      if (!group) {
        group = {
          seriesId: rec.seriesId,
          seriesTitle: rec.seriesTitle || t('downloads.unknownSeries'),
          items: [],
          totalBytes: 0,
        };
        groupMap.set(rec.seriesId, group);
      }
      group.items.push(rec);
      group.totalBytes += rec.sizeBytes || 0;
    }

    const sortedGroups = Array.from(groupMap.values()).sort((a, b) =>
      a.seriesTitle.localeCompare(b.seriesTitle)
    );
    for (const g of sortedGroups) {
      g.items.sort((a, b) => a.bookNumber - b.bookNumber);
    }

    return { activeOrQueued: active, groups: sortedGroups };
  }, [booksMap, t]);

  const confirmDeleteBook = (rec: DownloadedBookRecord) => {
    Alert.alert(
      t('downloads.deleteBookTitle'),
      t('downloads.deleteBookMessage', { title: rec.bookTitle }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => void downloadManager.deleteBook(rec.bookId),
        },
      ]
    );
  };

  const confirmDeleteSeries = (group: SeriesGroup) => {
    Alert.alert(
      t('downloads.deleteSeriesTitle'),
      t('downloads.deleteSeriesMessage', {
        count: group.items.length,
        title: group.seriesTitle,
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => void downloadManager.deleteSeries(group.seriesId),
        },
      ]
    );
  };

  const confirmClearAll = () => {
    Alert.alert(
      t('downloads.clearAllTitle'),
      t('downloads.clearAllMessage', { size: formatBytes(totalBytes, language) }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.deleteAll'),
          style: 'destructive',
          onPress: () => void downloadManager.clearAllDownloads(),
        },
      ]
    );
  };

  const hasAny = activeOrQueued.length > 0 || groups.length > 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, safeHorizontal]}>
        <Text style={styles.heading}>{t('downloads.heading')}</Text>
        {hasAny ? (
          <Pressable style={styles.clearBtn} onPress={confirmClearAll}>
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={styles.clearText}>{t('downloads.clear')}</Text>
          </Pressable>
        ) : null}
      </View>

      {hasAny ? (
        <View
          style={[
            styles.summaryBar,
            {
              marginLeft: safeHorizontal.paddingLeft,
              marginRight: safeHorizontal.paddingRight,
            },
          ]}
        >
          <Ionicons name="phone-portrait-outline" size={18} color={colors.success} />
          <Text style={styles.summaryText}>
            {completedCount === 1
              ? t('downloads.summaryOne', {
                  count: completedCount,
                  size: formatBytes(totalBytes, language),
                })
              : t('downloads.summaryOther', {
                  count: completedCount,
                  size: formatBytes(totalBytes, language),
                })}
          </Text>
        </View>
      ) : null}

      {!hasAny ? (
        <EmptyState
          icon="cloud-download-outline"
          title={t('downloads.emptyTitle')}
          message={t('downloads.emptyMessage')}
        />
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingLeft: safeHorizontal.paddingLeft,
            paddingRight: safeHorizontal.paddingRight,
            paddingTop: 12,
            paddingBottom: getBottomInsetPadding(insets, 28, 20),
            gap: 20,
          }}
        >
          {activeOrQueued.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.groupHeader}>
                <Text style={styles.sectionTitle}>
                  {t('downloads.queueHeader', { count: activeOrQueued.length })}
                </Text>
                {activeOrQueued.some((r) => r.status === 'error') ? (
                  <Pressable
                    style={styles.retryAllBtn}
                    onPress={() => void downloadManager.retryAllFailed()}
                  >
                    <Ionicons name="refresh" size={14} color={colors.primaryLight} />
                    <Text style={styles.retryAllText}>{t('downloads.retryAll')}</Text>
                  </Pressable>
                ) : null}
              </View>
              {activeOrQueued.map((rec) => {
                const pct =
                  rec.pagesCount > 0
                    ? Math.round((rec.downloadedPages / rec.pagesCount) * 100)
                    : 0;
                const isErr = rec.status === 'error';
                const savedPrefix =
                  isErr && rec.downloadedPages > 0 && rec.pagesCount > 0
                    ? t('downloads.savedPagesPrefix', {
                        downloaded: rec.downloadedPages,
                        total: rec.pagesCount,
                      })
                    : '';
                return (
                  <View key={rec.bookId} style={styles.rowCard}>
                    <View style={styles.rowInfo}>
                      <Text style={styles.rowSeries} numberOfLines={1}>
                        {rec.seriesTitle}
                      </Text>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {rec.bookTitle}
                      </Text>
                      <Text
                        style={[
                          styles.rowMeta,
                          isErr && { color: colors.danger },
                        ]}
                      >
                        {isErr
                          ? `${savedPrefix}${rec.errorMessage || t('downloads.failedFallback')}`
                          : rec.status === 'queued'
                            ? t('downloads.queued')
                            : t('downloads.progressPages', {
                                downloaded: rec.downloadedPages,
                                total: rec.pagesCount,
                                percent: pct,
                              })}
                      </Text>
                      {!isErr && rec.pagesCount > 0 ? (
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              { width: `${pct}%` },
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.rowActions}>
                      {isErr ? (
                        <Pressable
                          style={styles.iconBtn}
                          onPress={() => void downloadManager.retryDownload(rec.bookId)}
                        >
                          <Ionicons
                            name="refresh"
                            size={18}
                            color={colors.primaryLight}
                          />
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={styles.iconBtn}
                        onPress={() => void downloadManager.cancelDownload(rec.bookId)}
                      >
                        <Ionicons name="close" size={18} color={colors.textSecondary} />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {groups.map((group) => (
            <View key={group.seriesId} style={styles.section}>
              <View style={styles.groupHeader}>
                <Pressable
                  style={styles.groupTitleWrap}
                  onPress={() => router.push(`/series/${group.seriesId}`)}
                >
                  <Text style={styles.sectionTitle} numberOfLines={1}>
                    {group.seriesTitle}
                  </Text>
                  <Text style={styles.groupMeta}>
                    {group.items.length} • {formatBytes(group.totalBytes, language)}
                  </Text>
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() => confirmDeleteSeries(group)}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                </Pressable>
              </View>

              {group.items.map((rec) => {
                const progress = rec.bookSnapshot.readProgress;
                const page = progress?.page ?? 0;
                const completed = Boolean(progress?.completed);
                const pagesText =
                  rec.pagesCount === 1
                    ? t('common.pagesCountOne', { count: 1 })
                    : t('common.pagesCountOther', { count: rec.pagesCount });
                return (
                  <Pressable
                    key={rec.bookId}
                    style={styles.rowCard}
                    onPress={() => router.push(`/reader/${rec.bookId}`)}
                  >
                    <AuthenticatedImage
                      source={resolveBookCoverSource(client, rec.bookId, rec)}
                      style={styles.thumb}
                    />
                    <View style={styles.rowInfo}>
                      <Text style={styles.rowTitle} numberOfLines={2}>
                        {rec.bookTitle}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {pagesText} • {formatBytes(rec.sizeBytes, language)}
                        {completed
                          ? ` • ${t('common.read')}`
                          : page > 0
                            ? ` • ${t('common.pageShort', { page })}`
                            : ''}
                      </Text>
                    </View>
                    <Pressable
                      style={styles.iconBtn}
                      hitSlop={8}
                      onPress={() => confirmDeleteBook(rec)}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={colors.textSecondary}
                      />
                    </Pressable>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    paddingBottom: 10,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.dangerMuted,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  clearText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '700',
  },
  retryAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primaryMuted,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  retryAllText: {
    color: colors.primaryLight,
    fontSize: 12,
    fontWeight: '700',
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successMuted,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  summaryText: {
    color: colors.success,
    fontSize: 13,
    fontWeight: '600',
  },
  section: {
    gap: 8,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  groupTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  groupMeta: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '500',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  thumb: {
    width: 44,
    height: 64,
    borderRadius: 6,
  },
  rowInfo: {
    flex: 1,
    gap: 3,
  },
  rowSeries: {
    color: colors.textMuted,
    fontSize: 11,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  rowMeta: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginTop: 3,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primaryLight,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

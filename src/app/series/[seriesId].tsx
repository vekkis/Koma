import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { BookDto } from '@/api/types';
import { AuthenticatedImage } from '@/components/AuthenticatedImage';
import { DownloadButton } from '@/components/DownloadButton';
import { ErrorView, LoadingView } from '@/components/StateViews';
import {
  downloadNextUnreadFromSeries,
  runAutoDownloadForSeries,
} from '@/downloads/autoDownload';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { isBookFullyDownloaded } from '@/downloads/localFirst';
import {
  useKomgaClient,
  useSeries,
  useSeriesBooks,
} from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import {
  clampAutoDownloadCount,
  mapKomgaDirection,
  resolveEffectiveAutoDownloadCount,
  useSettingsStore,
} from '@/store/settingsStore';
import {
  invalidateReadProgressQueries,
  markBookReadState,
  markBooksReadState,
} from '@/sync/bookReadStatus';
import { queryClient } from '@/sync/syncService';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

function pickResumeBook(books: BookDto[]): BookDto | null {
  if (books.length === 0) return null;
  const inProgress = books.find(
    (b) => b.readProgress && !b.readProgress.completed && b.readProgress.page > 0
  );
  if (inProgress) return inProgress;
  const firstUnread = books.find((b) => !b.readProgress?.completed);
  return firstUnread ?? books[0];
}

export default function SeriesDetailScreen() {
  const { t } = useTranslation();
  const { seriesId } = useLocalSearchParams<{ seriesId: string }>();
  const router = useRouter();
  const client = useKomgaClient();
  const insets = useSafeAreaInsets();
  const { isTablet, horizontalPadding } = useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(insets, horizontalPadding);

  const seriesQuery = useSeries(seriesId);
  const booksQuery = useSeriesBooks(seriesId);

  const series = seriesQuery.data;
  const books = booksQuery.data?.content ?? [];
  const resumeBook = useMemo(() => pickResumeBook(books), [books]);
  const downloadedMap = useDownloadStore((s) => s.books);
  const globalAutoCount = useSettingsStore((s) => s.autoDownloadNextCount);
  const autoDownloadWifiOnly = useSettingsStore((s) => s.autoDownloadWifiOnly);
  const seriesOverrideCount = useSettingsStore((s) =>
    seriesId ? s.seriesOverrides[seriesId]?.autoDownloadNextCount : undefined
  );
  const setSeriesOverride = useSettingsStore((s) => s.setSeriesOverride);
  const effectiveAutoCount = resolveEffectiveAutoDownloadCount(
    useSettingsStore.getState(),
    seriesId
  );

  const [batchCount, setBatchCount] = useState<number>(
    effectiveAutoCount > 0 ? effectiveAutoCount : 3
  );
  const [batchDraft, setBatchDraft] = useState<string>(
    String(effectiveAutoCount > 0 ? effectiveAutoCount : 3)
  );
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, true>>({});
  const [busyBookIds, setBusyBookIds] = useState<Record<string, true>>({});
  const [isBatchMarking, setIsBatchMarking] = useState(false);

  const selectedCount = useMemo(
    () => Object.keys(selectedIds).length,
    [selectedIds]
  );
  const allSelected = books.length > 0 && selectedCount >= books.length;

  const toggleSelectBook = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      if (next[bookId]) {
        delete next[bookId];
      } else {
        next[bookId] = true;
      }
      return next;
    });
  };

  const enterSelectionWith = (bookId: string) => {
    setSelectionMode(true);
    setSelectedIds({ [bookId]: true });
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds({});
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds({});
    } else {
      const next: Record<string, true> = {};
      for (const b of books) {
        next[b.id] = true;
      }
      setSelectedIds(next);
    }
  };

  const handleToggleBookRead = async (book: BookDto) => {
    if (!client || busyBookIds[book.id]) return;
    setBusyBookIds((prev) => ({ ...prev, [book.id]: true }));
    try {
      await markBookReadState(client, book, !book.readProgress?.completed, {
        updateOfflineRecord: (id, p, c) =>
          downloadManager.updateBookReadProgress(id, p, c),
      });
      await invalidateReadProgressQueries(queryClient);
    } catch (err) {
      Alert.alert(
        t('series.readToggleErrorTitle'),
        err instanceof Error
          ? err.message
          : t('series.readToggleErrorFallback')
      );
    } finally {
      setBusyBookIds((prev) => {
        const next = { ...prev };
        delete next[book.id];
        return next;
      });
    }
  };

  const handleMarkSelected = async (read: boolean) => {
    if (!client || isBatchMarking) return;
    const targets = books.filter((b) => Boolean(selectedIds[b.id]));
    if (targets.length === 0) return;

    setIsBatchMarking(true);
    try {
      const result = await markBooksReadState(client, targets, read, {
        updateOfflineRecord: (id, p, c) =>
          downloadManager.updateBookReadProgress(id, p, c),
      });
      await invalidateReadProgressQueries(queryClient);
      exitSelectionMode();
      if (result.failed > 0) {
        Alert.alert(
          t('series.partialUpdateTitle'),
          t('series.partialUpdateMessage', {
            succeeded: result.succeeded,
            failed: result.failed,
          })
        );
      }
    } finally {
      setIsBatchMarking(false);
    }
  };

  useEffect(() => {
    if (effectiveAutoCount > 0) {
      setBatchCount(effectiveAutoCount);
      setBatchDraft(String(effectiveAutoCount));
    }
  }, [effectiveAutoCount]);

  const applyBatchCount = (next: number) => {
    const clamped = Math.max(1, Math.min(50, Math.round(next || 1)));
    setBatchCount(clamped);
    setBatchDraft(String(clamped));
  };

  const applySeriesAutoCount = (next: number | undefined) => {
    if (!seriesId) return;
    const clamped =
      next === undefined ? undefined : clampAutoDownloadCount(next);
    setSeriesOverride(seriesId, { autoDownloadNextCount: clamped });
    if (clamped !== undefined && clamped > 0 && series && client) {
      void runAutoDownloadForSeries({
        seriesId,
        count: clamped,
        wifiOnly: autoDownloadWifiOnly,
        seriesReadingDirection: series.metadata?.readingDirection,
        client,
        downloadManager,
        books,
      });
    }
  };

  const handleDownloadNextUnread = async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        t('common.offlineDownloadsUnsupportedTitle'),
        t('common.offlineDownloadsUnsupportedShort')
      );
      return;
    }
    if (!series) return;
    const added = await downloadNextUnreadFromSeries({
      books,
      count: batchCount,
      seriesReadingDirection: series.metadata?.readingDirection,
      downloadManager,
    });
    if (added > 0) {
      setBatchMessage(
        added === 1
          ? t('series.batchAddedOne', { count: added })
          : t('series.batchAddedOther', { count: added })
      );
    } else {
      setBatchMessage(t('series.batchAllDownloaded'));
    }
    setTimeout(() => setBatchMessage(null), 4000);
  };

  const downloadedCountInSeries = useMemo(
    () => books.filter((b) => isBookFullyDownloaded(downloadedMap[b.id])).length,
    [books, downloadedMap]
  );
  const allSeriesDownloaded =
    books.length > 0 && downloadedCountInSeries >= books.length;

  const handleDownloadSeries = () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        t('common.offlineDownloadsUnsupportedTitle'),
        t('common.offlineDownloadsUnsupportedShort')
      );
      return;
    }
    if (!series) return;
    if (allSeriesDownloaded) {
      Alert.alert(
        t('series.deleteDownloadedTitle'),
        t('series.deleteDownloadedMessage', { count: books.length }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => void downloadManager.deleteSeries(series.id),
          },
        ]
      );
      return;
    }
    void downloadManager.enqueueBooks(books, series.metadata?.readingDirection);
  };

  const invalidateSeries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['seriesDetail'] }),
      queryClient.invalidateQueries({ queryKey: ['seriesBooks'] }),
      queryClient.invalidateQueries({ queryKey: ['series'] }),
      queryClient.invalidateQueries({ queryKey: ['keepReading'] }),
      queryClient.invalidateQueries({ queryKey: ['onDeck'] }),
    ]);
  };

  const handleMarkAll = async (read: boolean) => {
    if (!client || !seriesId) return;
    if (read) {
      await client.markSeriesRead(seriesId);
    } else {
      await client.markSeriesUnread(seriesId);
    }
    await invalidateSeries();
  };

  if (seriesQuery.isLoading || booksQuery.isLoading) {
    return <LoadingView label={t('series.loading')} />;
  }

  if (seriesQuery.isError || !series) {
    return (
      <ErrorView
        message={t('series.error')}
        onRetry={() => {
          void seriesQuery.refetch();
          void booksQuery.refetch();
        }}
      />
    );
  }

  const title = series.metadata?.title || series.name;
  const mappedDir = mapKomgaDirection(series.metadata?.readingDirection);
  const dirLabel =
    mappedDir === 'RTL'
      ? t('series.dirRtl')
      : mappedDir === 'WEBTOON'
        ? t('series.dirWebtoon')
        : mappedDir === 'LTR'
          ? t('series.dirLtr')
          : null;
  const autoDefaultValue =
    globalAutoCount > 0
      ? globalAutoCount === 1
        ? t('common.booksCountOne', { count: 1 })
        : t('common.booksCountOther', { count: globalAutoCount })
      : t('common.off').toLowerCase();

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title }} />
      <FlatList
        data={books}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={booksQuery.isRefetching}
            onRefresh={() => {
              void seriesQuery.refetch();
              void booksQuery.refetch();
            }}
            tintColor={colors.primaryLight}
          />
        }
        contentContainerStyle={{
          paddingLeft: safeHorizontal.paddingLeft,
          paddingRight: safeHorizontal.paddingRight,
          paddingTop: 10,
          paddingBottom: getBottomInsetPadding(
            insets,
            selectionMode ? 116 : 32,
            selectionMode ? 104 : 20
          ),
          gap: 10,
        }}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.topRow}>
              <AuthenticatedImage
                source={client?.getSeriesThumbnail(series.id)}
                style={[styles.poster, isTablet && styles.posterTablet]}
              />
              <View style={styles.metaCol}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.stats}>
                  {series.booksCount === 1
                    ? t('series.statsOne', {
                        total: series.booksCount,
                        read: series.booksReadCount,
                      })
                    : t('series.statsOther', {
                        total: series.booksCount,
                        read: series.booksReadCount,
                      })}
                </Text>
                {dirLabel ? (
                  <View style={styles.dirChip}>
                    <Text style={styles.dirChipText}>{dirLabel}</Text>
                  </View>
                ) : null}
                {series.metadata?.publisher ? (
                  <Text style={styles.publisher}>{series.metadata.publisher}</Text>
                ) : null}
                {series.metadata?.genres?.length ? (
                  <Text style={styles.genres} numberOfLines={2}>
                    {series.metadata.genres.join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>

            {series.metadata?.summary ? (
              <Text style={styles.summary}>{series.metadata.summary}</Text>
            ) : null}

            <View style={styles.actions}>
              {resumeBook ? (
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => router.push(`/reader/${resumeBook.id}`)}
                >
                  <Ionicons name="book-outline" size={18} color={colors.textOnPrimary} />
                  <Text style={styles.primaryBtnText}>
                    {resumeBook.readProgress && !resumeBook.readProgress.completed
                      ? t('series.resumePage', {
                          page: resumeBook.readProgress.page,
                        })
                      : t('series.startReading')}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                style={styles.iconActionBtn}
                onPress={handleDownloadSeries}
              >
                <Ionicons
                  name={allSeriesDownloaded ? 'cloud-done' : 'cloud-download-outline'}
                  size={20}
                  color={allSeriesDownloaded ? colors.success : colors.primaryLight}
                />
              </Pressable>
              <Pressable
                style={styles.iconActionBtn}
                onPress={() => void handleMarkAll(true)}
              >
                <Ionicons name="checkmark-done-outline" size={20} color={colors.success} />
              </Pressable>
              <Pressable
                style={styles.iconActionBtn}
                onPress={() => void handleMarkAll(false)}
              >
                <Ionicons name="refresh-outline" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            {Platform.OS !== 'web' ? (
              <View style={styles.autoCard}>
                <Text style={styles.autoCardTitle}>
                  {t('series.downloadNextTitle')}
                </Text>

                <View style={styles.autoRow}>
                  <View style={styles.stepperControls}>
                    <Pressable
                      style={styles.stepperBtn}
                      onPress={() => applyBatchCount(batchCount - 1)}
                    >
                      <Ionicons name="remove" size={16} color={colors.text} />
                    </Pressable>
                    <TextInput
                      style={styles.stepperInput}
                      value={batchDraft}
                      onChangeText={(text) => {
                        const digits = text.replace(/[^0-9]/g, '');
                        setBatchDraft(digits);
                        if (digits !== '') {
                          const parsed = Number(digits);
                          if (Number.isFinite(parsed) && parsed >= 1) {
                            setBatchCount(Math.min(50, Math.round(parsed)));
                          }
                        }
                      }}
                      onBlur={() =>
                        applyBatchCount(
                          batchDraft === '' ? batchCount : Number(batchDraft)
                        )
                      }
                      keyboardType="number-pad"
                      maxLength={2}
                      selectTextOnFocus
                    />
                    <Pressable
                      style={styles.stepperBtn}
                      onPress={() => applyBatchCount(batchCount + 1)}
                    >
                      <Ionicons name="add" size={16} color={colors.text} />
                    </Pressable>
                  </View>

                  <Pressable
                    style={styles.batchDownloadBtn}
                    onPress={() => void handleDownloadNextUnread()}
                  >
                    <Ionicons
                      name="cloud-download-outline"
                      size={16}
                      color={colors.primaryLight}
                    />
                    <Text style={styles.batchDownloadBtnText}>
                      {t('series.downloadNextButton', { count: batchCount })}
                    </Text>
                  </Pressable>
                </View>

                {batchMessage ? (
                  <Text style={styles.batchMessage}>{batchMessage}</Text>
                ) : null}

                <View style={styles.autoDivider} />

                <View style={styles.autoOverrideRow}>
                  <View style={styles.autoOverrideText}>
                    <Text style={styles.autoOverrideLabel}>
                      {seriesOverrideCount === undefined
                        ? t('series.autoDownloadDefault', {
                            value: autoDefaultValue,
                          })
                        : seriesOverrideCount === 0
                          ? t('series.autoDownloadOffSeries')
                          : t('series.autoDownloadKeepNext', {
                              count: seriesOverrideCount,
                            })}
                    </Text>
                  </View>
                  <View style={styles.stepperControls}>
                    <Pressable
                      style={styles.stepperBtn}
                      onPress={() =>
                        applySeriesAutoCount(
                          Math.max(
                            0,
                            (seriesOverrideCount ?? globalAutoCount) - 1
                          )
                        )
                      }
                    >
                      <Ionicons name="remove" size={16} color={colors.text} />
                    </Pressable>
                    <Text style={styles.overrideCountValue}>
                      {seriesOverrideCount ?? globalAutoCount}
                    </Text>
                    <Pressable
                      style={styles.stepperBtn}
                      onPress={() =>
                        applySeriesAutoCount(
                          Math.min(
                            50,
                            (seriesOverrideCount ?? globalAutoCount) + 1
                          )
                        )
                      }
                    >
                      <Ionicons name="add" size={16} color={colors.text} />
                    </Pressable>
                  </View>
                </View>

                {seriesOverrideCount !== undefined ? (
                  <Pressable
                    style={styles.resetChip}
                    onPress={() => applySeriesAutoCount(undefined)}
                  >
                    <Text style={styles.resetChipText}>
                      {t('series.resetDefault')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <View style={styles.listHeaderRow}>
              <Text style={styles.listHeading}>
                {t('series.booksHeading', { count: books.length })}
              </Text>
              {books.length > 0 ? (
                <View style={styles.listHeaderActions}>
                  {selectionMode ? (
                    <>
                      <Pressable
                        style={styles.selectChip}
                        onPress={toggleSelectAll}
                      >
                        <Text style={styles.selectChipText}>
                          {allSelected
                            ? t('common.deselectAll')
                            : t('common.selectAll')}
                        </Text>
                      </Pressable>
                      <Pressable
                        style={styles.selectChip}
                        onPress={exitSelectionMode}
                      >
                        <Text style={styles.selectChipText}>{t('common.done')}</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      style={styles.selectChip}
                      onPress={() => setSelectionMode(true)}
                    >
                      <Ionicons
                        name="checkbox-outline"
                        size={14}
                        color={colors.primaryLight}
                      />
                      <Text style={styles.selectChipText}>{t('common.select')}</Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const pages = Math.max(1, item.media?.pagesCount || 1);
          const completed = Boolean(item.readProgress?.completed);
          const page = item.readProgress?.page ?? 0;
          const pct = completed ? 100 : Math.round(Math.min(1, page / pages) * 100);
          const isSelected = Boolean(selectedIds[item.id]);
          const isBusy = Boolean(busyBookIds[item.id]);
          const pagesText =
            pages === 1
              ? t('common.pagesCountOne', { count: 1 })
              : t('common.pagesCountOther', { count: pages });
          return (
            <Pressable
              style={[styles.bookRow, isSelected && styles.bookRowSelected]}
              onPress={() => {
                if (selectionMode) {
                  toggleSelectBook(item.id);
                } else {
                  router.push(`/reader/${item.id}`);
                }
              }}
              onLongPress={() => {
                if (!selectionMode) {
                  enterSelectionWith(item.id);
                } else {
                  toggleSelectBook(item.id);
                }
              }}
            >
              {selectionMode ? (
                <Ionicons
                  name={isSelected ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={isSelected ? colors.primaryLight : colors.textMuted}
                />
              ) : null}
              <AuthenticatedImage
                source={client?.getBookThumbnail(item.id)}
                style={styles.bookThumb}
              />
              <View style={styles.bookMeta}>
                <Text style={styles.bookTitle} numberOfLines={2}>
                  {item.metadata?.title || item.name}
                </Text>
                <Text style={styles.bookSub}>
                  {pagesText}
                  {completed
                    ? ` • ${t('common.read')}`
                    : page > 0
                      ? ` • ${t('common.pageProgress', { current: page, total: pages })}`
                      : ` • ${t('common.unread')}`}
                </Text>
                {pct > 0 ? (
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: completed ? colors.success : colors.primaryLight,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
              {!selectionMode ? (
                <>
                  <DownloadButton
                    book={item}
                    seriesReadingDirection={series.metadata?.readingDirection}
                  />
                  <Pressable
                    style={styles.readToggleBtn}
                    onPress={() => void handleToggleBookRead(item)}
                    disabled={isBusy}
                    hitSlop={8}
                    accessibilityLabel={
                      completed ? t('common.markUnread') : t('common.markRead')
                    }
                  >
                    {isBusy ? (
                      <ActivityIndicator size="small" color={colors.primaryLight} />
                    ) : (
                      <Ionicons
                        name={
                          completed
                            ? 'checkmark-circle'
                            : 'checkmark-circle-outline'
                        }
                        size={23}
                        color={completed ? colors.success : colors.textMuted}
                      />
                    )}
                  </Pressable>
                </>
              ) : null}
            </Pressable>
          );
        }}
      />

      {selectionMode ? (
        <View
          style={[
            styles.selectionBar,
            {
              paddingLeft: safeHorizontal.paddingLeft,
              paddingRight: safeHorizontal.paddingRight,
              paddingBottom: getBottomInsetPadding(insets, 14, 14),
            },
          ]}
        >
          <Text style={styles.selectionCount}>
            {t('common.selectedCount', { count: selectedCount })}
          </Text>
          <View style={styles.selectionActions}>
            <Pressable
              style={[
                styles.selectionPrimaryBtn,
                (selectedCount === 0 || isBatchMarking) && styles.selectionBtnDisabled,
              ]}
              disabled={selectedCount === 0 || isBatchMarking}
              onPress={() => void handleMarkSelected(true)}
            >
              {isBatchMarking ? (
                <ActivityIndicator size="small" color={colors.textOnPrimary} />
              ) : (
                <>
                  <Ionicons
                    name="checkmark-done-outline"
                    size={16}
                    color={colors.textOnPrimary}
                  />
                  <Text style={styles.selectionPrimaryText}>
                    {t('common.markRead')}
                  </Text>
                </>
              )}
            </Pressable>
            <Pressable
              style={[
                styles.selectionSecondaryBtn,
                (selectedCount === 0 || isBatchMarking) && styles.selectionBtnDisabled,
              ]}
              disabled={selectedCount === 0 || isBatchMarking}
              onPress={() => void handleMarkSelected(false)}
            >
              <Ionicons
                name="refresh-outline"
                size={16}
                color={colors.textSecondary}
              />
              <Text style={styles.selectionSecondaryText}>
                {t('common.markUnreadShort')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerBlock: {
    gap: 14,
    marginBottom: 8,
  },
  topRow: {
    flexDirection: 'row',
    gap: 14,
  },
  poster: {
    width: 112,
    height: 164,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  posterTablet: {
    width: 148,
    height: 218,
  },
  metaCol: {
    flex: 1,
    gap: 6,
  },
  title: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
  },
  stats: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  dirChip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primaryMuted,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  dirChipText: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  publisher: {
    color: colors.textMuted,
    fontSize: 12,
  },
  genres: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  summary: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
  },
  primaryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  iconActionBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listHeading: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 4,
  },
  bookRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bookThumb: {
    width: 48,
    height: 70,
    borderRadius: 7,
  },
  bookMeta: {
    flex: 1,
    gap: 4,
  },
  bookTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  bookSub: {
    color: colors.textMuted,
    fontSize: 12,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
  },
  autoCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  autoCardTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  autoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    width: 44,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 0,
  },
  batchDownloadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    borderRadius: 9,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  batchDownloadBtnText: {
    color: colors.primaryLight,
    fontSize: 13,
    fontWeight: '700',
  },
  batchMessage: {
    color: colors.success,
    fontSize: 12,
    fontWeight: '600',
  },
  autoDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  autoOverrideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  autoOverrideText: {
    flex: 1,
  },
  autoOverrideLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  overrideCountValue: {
    minWidth: 24,
    textAlign: 'center',
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  resetChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  resetChipText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  listHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  selectChipText: {
    color: colors.primaryLight,
    fontSize: 12,
    fontWeight: '600',
  },
  bookRowSelected: {
    borderColor: colors.primaryLight,
    backgroundColor: colors.primaryMuted,
  },
  readToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceElevated,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
    paddingTop: 10,
    gap: 8,
  },
  selectionCount: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  selectionActions: {
    flexDirection: 'row',
    gap: 10,
  },
  selectionPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 11,
  },
  selectionPrimaryText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  selectionSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  selectionSecondaryText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  selectionBtnDisabled: {
    opacity: 0.45,
  },
});

import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { BookDto } from '@/api/types';
import { AuthenticatedImage } from '@/components/AuthenticatedImage';
import { DownloadButton } from '@/components/DownloadButton';
import { EmptyState, ErrorView, LoadingView } from '@/components/StateViews';
import { downloadManager } from '@/downloads/downloadService';
import {
  useKomgaClient,
  useReadList,
  useReadListBooks,
} from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import {
  invalidateReadProgressQueries,
  markBookReadState,
  markBooksReadState,
} from '@/sync/bookReadStatus';
import { queryClient } from '@/sync/syncService';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

export default function ReadListDetailScreen() {
  const { t } = useTranslation();
  const { readlistId } = useLocalSearchParams<{ readlistId: string }>();
  const router = useRouter();
  const client = useKomgaClient();
  const insets = useSafeAreaInsets();
  const { horizontalPadding } = useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(insets, horizontalPadding);

  const readListQuery = useReadList(readlistId);
  const booksQuery = useReadListBooks(readlistId);

  const books = booksQuery.data?.content ?? [];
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

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds({});
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds({});
    } else {
      const next: Record<string, true> = {};
      for (const b of books) next[b.id] = true;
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

  const nextBook = useMemo(() => {
    const inProgress = books.find(
      (b) => b.readProgress && !b.readProgress.completed && b.readProgress.page > 0
    );
    if (inProgress) return inProgress;
    return books.find((b) => !b.readProgress?.completed) ?? books[0] ?? null;
  }, [books]);

  if (readListQuery.isLoading || booksQuery.isLoading) {
    return <LoadingView label={t('readlist.loading')} />;
  }

  if (readListQuery.isError) {
    return (
      <ErrorView
        message={t('readlist.error')}
        onRetry={() => {
          void readListQuery.refetch();
          void booksQuery.refetch();
        }}
      />
    );
  }

  const readList = readListQuery.data;
  const title = readList?.name ?? t('readlist.defaultTitle');

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title }} />
      {books.length === 0 ? (
        <EmptyState icon="list-outline" title={t('readlist.emptyTitle')} />
      ) : (
        <FlatList
          data={books}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={booksQuery.isRefetching}
              onRefresh={() => void booksQuery.refetch()}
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
              {readList?.summary ? (
                <Text style={styles.summary}>{readList.summary}</Text>
              ) : null}
              {nextBook ? (
                <View style={styles.actionsRow}>
                  <Pressable
                    style={styles.resumeBtn}
                    onPress={() =>
                      router.push(`/reader/${nextBook.id}?readlistId=${readlistId}`)
                    }
                  >
                    <Ionicons name="play" size={18} color={colors.textOnPrimary} />
                    <Text style={styles.resumeText}>{t('readlist.resume')}</Text>
                  </Pressable>
                  <Pressable
                    style={styles.downloadListBtn}
                    onPress={() => {
                      if (Platform.OS === 'web') {
                        Alert.alert(
                          t('common.offlineDownloadsUnsupportedTitle'),
                          t('common.offlineDownloadsUnsupportedShort')
                        );
                        return;
                      }
                      void downloadManager.enqueueBooks(books);
                    }}
                  >
                    <Ionicons
                      name="cloud-download-outline"
                      size={20}
                      color={colors.primaryLight}
                    />
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.listHeaderRow}>
                <Text style={styles.listHeading}>
                  {t('readlist.booksHeading', { count: books.length })}
                </Text>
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
              </View>
            </View>
          }
          renderItem={({ item, index }) => {
            const pages = Math.max(1, item.media?.pagesCount || 1);
            const completed = Boolean(item.readProgress?.completed);
            const page = item.readProgress?.page ?? 0;
            const isSelected = Boolean(selectedIds[item.id]);
            const isBusy = Boolean(busyBookIds[item.id]);
            const pagesText =
              pages === 1
                ? t('common.pagesCountOne', { count: 1 })
                : t('common.pagesCountOther', { count: pages });
            return (
              <Pressable
                style={[styles.row, isSelected && styles.rowSelected]}
                onPress={() => {
                  if (selectionMode) {
                    toggleSelectBook(item.id);
                  } else {
                    router.push(`/reader/${item.id}?readlistId=${readlistId}`);
                  }
                }}
                onLongPress={() => {
                  if (!selectionMode) {
                    setSelectionMode(true);
                    setSelectedIds({ [item.id]: true });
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
                ) : (
                  <Text style={styles.index}>{index + 1}</Text>
                )}
                <AuthenticatedImage
                  source={client?.getBookThumbnail(item.id)}
                  style={styles.thumb}
                />
                <View style={styles.meta}>
                  <Text style={styles.series} numberOfLines={1}>
                    {item.seriesTitle}
                  </Text>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.metadata?.title || item.name}
                  </Text>
                  <Text style={styles.sub}>
                    {completed
                      ? t('common.read')
                      : page > 0
                        ? t('common.pageProgressSpaced', {
                            current: page,
                            total: pages,
                          })
                        : pagesText}
                  </Text>
                </View>
                {!selectionMode ? (
                  <>
                    <DownloadButton book={item} />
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
      )}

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
    gap: 12,
    marginBottom: 8,
  },
  summary: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  resumeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
  },
  downloadListBtn: {
    width: 48,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeText: {
    color: colors.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  index: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
    width: 24,
    textAlign: 'center',
  },
  thumb: {
    width: 46,
    height: 68,
    borderRadius: 6,
  },
  meta: {
    flex: 1,
    gap: 2,
  },
  series: {
    color: colors.textMuted,
    fontSize: 11,
  },
  title: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  sub: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  listHeading: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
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
  rowSelected: {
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

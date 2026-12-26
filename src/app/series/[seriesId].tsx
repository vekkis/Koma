import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { BookDto } from '@/api/types';
import { AuthenticatedImage } from '@/components/AuthenticatedImage';
import { DownloadButton } from '@/components/DownloadButton';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { isBookFullyDownloaded } from '@/downloads/localFirst';
import {
  useKomgaClient,
  useSeries,
  useSeriesBooks,
} from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { mapKomgaDirection } from '@/store/settingsStore';
import { queryClient } from '@/sync/syncService';
import { colors } from '@/theme/colors';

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
  const { seriesId } = useLocalSearchParams<{ seriesId: string }>();
  const router = useRouter();
  const client = useKomgaClient();
  const { isTablet, horizontalPadding } = useResponsiveLayout();

  const seriesQuery = useSeries(seriesId);
  const booksQuery = useSeriesBooks(seriesId);

  const series = seriesQuery.data;
  const books = booksQuery.data?.content ?? [];
  const resumeBook = useMemo(() => pickResumeBook(books), [books]);
  const downloadedMap = useDownloadStore((s) => s.books);
  const downloadedCountInSeries = useMemo(
    () => books.filter((b) => isBookFullyDownloaded(downloadedMap[b.id])).length,
    [books, downloadedMap]
  );
  const allSeriesDownloaded =
    books.length > 0 && downloadedCountInSeries >= books.length;

  const handleDownloadSeries = () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        'Offline-lataus',
        'Offline-lataus on tuettu natiivissa Android- ja iOS-sovelluksessa.'
      );
      return;
    }
    if (!series) return;
    if (allSeriesDownloaded) {
      Alert.alert(
        'Poista ladatut kirjat',
        `Haluatko poistaa kaikki ${books.length} ladattua kirjaa tästä sarjasta?`,
        [
          { text: 'Peruuta', style: 'cancel' },
          {
            text: 'Poista',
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
    return <LoadingView label="Ladataan sarjaa…" />;
  }

  if (seriesQuery.isError || !series) {
    return (
      <ErrorView
        message="Sarjan tietoja ei voitu ladata."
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
      ? 'Manga (RTL)'
      : mappedDir === 'WEBTOON'
        ? 'Webtoon'
        : mappedDir === 'LTR'
          ? 'Länsimainen (LTR)'
          : null;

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
          paddingHorizontal: horizontalPadding,
          paddingTop: 10,
          paddingBottom: 32,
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
                  {series.booksCount} kirjaa • {series.booksReadCount} luettu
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
                      ? `Jatka: s. ${resumeBook.readProgress.page}`
                      : 'Aloita lukeminen'}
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

            <Text style={styles.listHeading}>Kirjat ({books.length})</Text>
          </View>
        }
        renderItem={({ item }) => {
          const pages = Math.max(1, item.media?.pagesCount || 1);
          const completed = Boolean(item.readProgress?.completed);
          const page = item.readProgress?.page ?? 0;
          const pct = completed ? 100 : Math.round(Math.min(1, page / pages) * 100);
          return (
            <Pressable
              style={styles.bookRow}
              onPress={() => router.push(`/reader/${item.id}`)}
            >
              <AuthenticatedImage
                source={client?.getBookThumbnail(item.id)}
                style={styles.bookThumb}
              />
              <View style={styles.bookMeta}>
                <Text style={styles.bookTitle} numberOfLines={2}>
                  {item.metadata?.title || item.name}
                </Text>
                <Text style={styles.bookSub}>
                  {pages} sivua
                  {completed
                    ? ' • Luettu'
                    : page > 0
                      ? ` • s. ${page}/${pages}`
                      : ' • Lukematta'}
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
              <DownloadButton
                book={item}
                seriesReadingDirection={series.metadata?.readingDirection}
              />
              <Ionicons
                name={completed ? 'checkmark-circle' : 'chevron-forward'}
                size={20}
                color={completed ? colors.success : colors.textMuted}
              />
            </Pressable>
          );
        }}
      />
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
});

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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

export default function ReadListDetailScreen() {
  const { readlistId } = useLocalSearchParams<{ readlistId: string }>();
  const router = useRouter();
  const client = useKomgaClient();
  const insets = useSafeAreaInsets();
  const { horizontalPadding } = useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(insets, horizontalPadding);

  const readListQuery = useReadList(readlistId);
  const booksQuery = useReadListBooks(readlistId);

  const books = booksQuery.data?.content ?? [];
  const nextBook = useMemo(() => {
    const inProgress = books.find(
      (b) => b.readProgress && !b.readProgress.completed && b.readProgress.page > 0
    );
    if (inProgress) return inProgress;
    return books.find((b) => !b.readProgress?.completed) ?? books[0] ?? null;
  }, [books]);

  if (readListQuery.isLoading || booksQuery.isLoading) {
    return <LoadingView label="Ladataan lukulistaa…" />;
  }

  if (readListQuery.isError) {
    return (
      <ErrorView
        message="Lukulistaa ei voitu ladata."
        onRetry={() => {
          void readListQuery.refetch();
          void booksQuery.refetch();
        }}
      />
    );
  }

  const readList = readListQuery.data;
  const title = readList?.name ?? 'Lukulista';

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title }} />
      {books.length === 0 ? (
        <EmptyState icon="list-outline" title="Lukulista on tyhjä" />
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
            paddingBottom: getBottomInsetPadding(insets, 32, 20),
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
                    <Text style={styles.resumeText}>Jatka lukulistaa</Text>
                  </Pressable>
                  <Pressable
                    style={styles.downloadListBtn}
                    onPress={() => {
                      if (Platform.OS === 'web') {
                        Alert.alert(
                          'Offline-lataus',
                          'Offline-lataus on tuettu natiivissa Android- ja iOS-sovelluksessa.'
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
            </View>
          }
          renderItem={({ item, index }) => {
            const pages = Math.max(1, item.media?.pagesCount || 1);
            const completed = Boolean(item.readProgress?.completed);
            const page = item.readProgress?.page ?? 0;
            return (
              <Pressable
                style={styles.row}
                onPress={() =>
                  router.push(`/reader/${item.id}?readlistId=${readlistId}`)
                }
              >
                <Text style={styles.index}>{index + 1}</Text>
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
                      ? 'Luettu'
                      : page > 0
                        ? `s. ${page} / ${pages}`
                        : `${pages} sivua`}
                  </Text>
                </View>
                <DownloadButton book={item} />
                <Ionicons
                  name={completed ? 'checkmark-circle' : 'chevron-forward'}
                  size={20}
                  color={completed ? colors.success : colors.textMuted}
                />
              </Pressable>
            );
          }}
        />
      )}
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
});

import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthenticatedImage } from '@/components/AuthenticatedImage';
import { EmptyState, ErrorView, LoadingView } from '@/components/StateViews';
import {
  useCollections,
  useKomgaClient,
  useReadLists,
} from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import {
  getAdjustedGridCardWidth,
  getBottomInsetPadding,
  getHorizontalSafePadding,
} from '@/theme/safeArea';

type Segment = 'collections' | 'readlists';

export default function CollectionsScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useKomgaClient();
  const { isTablet, gridColumns, horizontalPadding, gridGap, cardWidth } =
    useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(
    isTablet ? { ...insets, left: 0 } : insets,
    horizontalPadding
  );
  const safeCardWidth = getAdjustedGridCardWidth(
    cardWidth,
    gridColumns,
    horizontalPadding,
    safeHorizontal
  );
  const [segment, setSegment] = useState<Segment>('collections');

  const collectionsQuery = useCollections();
  const readListsQuery = useReadLists();

  const isCollections = segment === 'collections';
  const activeQuery = isCollections ? collectionsQuery : readListsQuery;

  const collections = collectionsQuery.data?.content ?? [];
  const readLists = readListsQuery.data?.content ?? [];

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, safeHorizontal]}>
        <Text style={styles.heading}>{t('collections.heading')}</Text>
      </View>

      <View style={[styles.segmentWrap, safeHorizontal]}>
        <View style={styles.segment}>
          <Pressable
            style={[styles.segmentBtn, isCollections && styles.segmentActive]}
            onPress={() => setSegment('collections')}
          >
            <Text
              style={[
                styles.segmentText,
                isCollections && styles.segmentTextActive,
              ]}
            >
              {t('collections.collectionsWithCount', { count: collections.length })}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentBtn, !isCollections && styles.segmentActive]}
            onPress={() => setSegment('readlists')}
          >
            <Text
              style={[
                styles.segmentText,
                !isCollections && styles.segmentTextActive,
              ]}
            >
              {t('collections.readlistsWithCount', { count: readLists.length })}
            </Text>
          </Pressable>
        </View>
      </View>

      {activeQuery.isLoading ? (
        <LoadingView
          label={
            isCollections
              ? t('collections.loadingCollections')
              : t('collections.loadingReadlists')
          }
        />
      ) : activeQuery.isError ? (
        <ErrorView
          message={
            activeQuery.error instanceof Error
              ? activeQuery.error.message
              : t('collections.error')
          }
          onRetry={() => void activeQuery.refetch()}
        />
      ) : isCollections ? (
        collections.length === 0 ? (
          <EmptyState
            icon="albums-outline"
            title={t('collections.emptyCollectionsTitle')}
            message={t('collections.emptyCollectionsMessage')}
          />
        ) : (
          <FlatList
            key={`col-${gridColumns}`}
            data={collections}
            numColumns={gridColumns}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{
              paddingLeft: safeHorizontal.paddingLeft,
              paddingRight: safeHorizontal.paddingRight,
              paddingTop: 12,
              paddingBottom: getBottomInsetPadding(insets, 24, 18),
              gap: gridGap,
            }}
            columnWrapperStyle={gridColumns > 1 ? { gap: gridGap } : undefined}
            refreshControl={
              <RefreshControl
                refreshing={collectionsQuery.isRefetching}
                onRefresh={() => void collectionsQuery.refetch()}
                tintColor={colors.primaryLight}
              />
            }
            renderItem={({ item }) => (
              <Pressable
                style={{ width: safeCardWidth, gap: 5 }}
                onPress={() => router.push(`/collection/${item.id}`)}
              >
                <AuthenticatedImage
                  source={client?.getCollectionThumbnail(item.id)}
                  fallbackIcon="albums-outline"
                  style={[
                    styles.cardImage,
                    { width: safeCardWidth, height: Math.round(safeCardWidth * 1.4) },
                  ]}
                />
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={styles.cardMeta}>
                  {item.seriesIds.length === 1
                    ? t('common.seriesCountOne', { count: 1 })
                    : t('common.seriesCountOther', { count: item.seriesIds.length })}
                </Text>
              </Pressable>
            )}
          />
        )
      ) : readLists.length === 0 ? (
        <EmptyState
          icon="list-outline"
          title={t('collections.emptyReadlistsTitle')}
          message={t('collections.emptyReadlistsMessage')}
        />
      ) : (
        <FlatList
          key={`rl-${gridColumns}`}
          data={readLists}
          numColumns={gridColumns}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingLeft: safeHorizontal.paddingLeft,
            paddingRight: safeHorizontal.paddingRight,
            paddingTop: 12,
            paddingBottom: getBottomInsetPadding(insets, 24, 18),
            gap: gridGap,
          }}
          columnWrapperStyle={gridColumns > 1 ? { gap: gridGap } : undefined}
          refreshControl={
            <RefreshControl
              refreshing={readListsQuery.isRefetching}
              onRefresh={() => void readListsQuery.refetch()}
              tintColor={colors.primaryLight}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              style={{ width: safeCardWidth, gap: 5 }}
              onPress={() => router.push(`/readlist/${item.id}`)}
            >
              <AuthenticatedImage
                source={client?.getReadListThumbnail(item.id)}
                fallbackIcon="list-outline"
                style={[
                  styles.cardImage,
                  { width: safeCardWidth, height: Math.round(safeCardWidth * 1.4) },
                ]}
              />
              <Text style={styles.cardTitle} numberOfLines={2}>
                {item.name}
              </Text>
              <Text style={styles.cardMeta}>
                {item.bookIds.length === 1
                  ? t('common.booksCountOne', { count: 1 })
                  : t('common.booksCountOther', { count: item.bookIds.length })}
              </Text>
            </Pressable>
          )}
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
  header: {
    paddingTop: 14,
    paddingBottom: 10,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  segmentWrap: {
    paddingBottom: 4,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.primaryMuted,
  },
  segmentText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: colors.primaryLight,
  },
  cardImage: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
  cardMeta: {
    color: colors.textMuted,
    fontSize: 11,
  },
});

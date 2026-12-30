import { useRouter } from 'expo-router';
import React from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { BookDto } from '@/api/types';
import { BookCard } from '@/components/BookCard';
import { EmptyState, ErrorView, LoadingView } from '@/components/StateViews';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import { UpdateBanner } from '@/components/UpdateBanner';
import {
  useKeepReading,
  useLatestBooks,
  useOnDeck,
} from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { progressSyncManager } from '@/sync/syncService';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

function BookShelf({
  title,
  books,
  cardWidth,
  safeHorizontal,
  onOpenBook,
}: {
  title: string;
  books: BookDto[];
  cardWidth: number;
  safeHorizontal: { paddingLeft: number; paddingRight: number };
  onOpenBook: (bookId: string) => void;
}) {
  if (books.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, safeHorizontal]}>
        {title}
      </Text>
      <FlatList
        data={books}
        keyExtractor={(item) => item.id}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingLeft: safeHorizontal.paddingLeft,
          paddingRight: safeHorizontal.paddingRight,
          gap: 12,
        }}
        renderItem={({ item }) => (
          <BookCard
            book={item}
            width={cardWidth}
            onPress={() => onOpenBook(item.id)}
          />
        )}
      />
    </View>
  );
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isTablet, horizontalPadding } = useResponsiveLayout();
  const shelfCardWidth = isTablet ? 156 : 132;
  const safeHorizontal = getHorizontalSafePadding(
    isTablet ? { ...insets, left: 0 } : insets,
    horizontalPadding
  );

  const keepReading = useKeepReading(20);
  const onDeck = useOnDeck(20);
  const latestBooks = useLatestBooks(20);

  const isLoading =
    keepReading.isLoading && onDeck.isLoading && latestBooks.isLoading;
  const isRefreshing =
    keepReading.isRefetching || onDeck.isRefetching || latestBooks.isRefetching;
  const allErrored =
    keepReading.isError && onDeck.isError && latestBooks.isError;

  const handleRefresh = () => {
    void progressSyncManager.flushAllPending();
    void keepReading.refetch();
    void onDeck.refetch();
    void latestBooks.refetch();
  };

  const openBook = (bookId: string) => {
    router.push(`/reader/${bookId}`);
  };

  const keepList = keepReading.data?.content ?? [];
  const deckList = onDeck.data?.content ?? [];
  const latestList = latestBooks.data?.content ?? [];
  const isEmpty =
    !isLoading &&
    !allErrored &&
    keepList.length === 0 &&
    deckList.length === 0 &&
    latestList.length === 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, safeHorizontal]}>
        <Text style={styles.heading}>sivu</Text>
        <SyncStatusBadge onPress={() => void progressSyncManager.flushAllPending()} />
      </View>

      <View
        style={{
          paddingLeft: Math.max(0, safeHorizontal.paddingLeft - horizontalPadding),
          paddingRight: Math.max(0, safeHorizontal.paddingRight - horizontalPadding),
        }}
      >
        <UpdateBanner horizontalPadding={horizontalPadding} />
      </View>

      {isLoading ? (
        <LoadingView label={t('home.loading')} />
      ) : allErrored ? (
        <ErrorView
          message={
            keepReading.error instanceof Error
              ? keepReading.error.message
              : t('home.connectionError')
          }
          onRetry={handleRefresh}
        />
      ) : isEmpty ? (
        <EmptyState
          icon="book-outline"
          title={t('home.emptyTitle')}
          message={t('home.emptyMessage')}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: getBottomInsetPadding(insets, 24, 18) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primaryLight}
            />
          }
        >
          <BookShelf
            title={t('home.continueReading')}
            books={keepList}
            cardWidth={shelfCardWidth}
            safeHorizontal={safeHorizontal}
            onOpenBook={openBook}
          />
          <BookShelf
            title={t('home.onDeck')}
            books={deckList}
            cardWidth={shelfCardWidth}
            safeHorizontal={safeHorizontal}
            onOpenBook={openBook}
          />
          <BookShelf
            title={t('home.recentlyAdded')}
            books={latestList}
            cardWidth={shelfCardWidth}
            safeHorizontal={safeHorizontal}
            onOpenBook={openBook}
          />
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
    paddingVertical: 14,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  scrollContent: {
    gap: 24,
    paddingTop: 6,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
  },
});

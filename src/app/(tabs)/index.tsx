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
import { progressSyncManager } from '@/sync/syncService';
import { colors } from '@/theme/colors';

function BookShelf({
  title,
  books,
  cardWidth,
  horizontalPadding,
  onOpenBook,
}: {
  title: string;
  books: BookDto[];
  cardWidth: number;
  horizontalPadding: number;
  onOpenBook: (bookId: string) => void;
}) {
  if (books.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { paddingHorizontal: horizontalPadding }]}>
        {title}
      </Text>
      <FlatList
        data={books}
        keyExtractor={(item) => item.id}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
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
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isTablet, horizontalPadding } = useResponsiveLayout();
  const shelfCardWidth = isTablet ? 156 : 132;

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
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <Text style={styles.heading}>Koma</Text>
        <SyncStatusBadge onPress={() => void progressSyncManager.flushAllPending()} />
      </View>

      <UpdateBanner horizontalPadding={horizontalPadding} />

      {isLoading ? (
        <LoadingView label="Haetaan lukutilannetta…" />
      ) : allErrored ? (
        <ErrorView
          message={
            keepReading.error instanceof Error
              ? keepReading.error.message
              : 'Komga-palvelimeen ei saatu yhteyttä.'
          }
          onRetry={handleRefresh}
        />
      ) : isEmpty ? (
        <EmptyState
          icon="book-outline"
          title="Ei vielä luettavaa"
          message="Lisää sarjakuvia tai mangoja Komgaan tai avaa Kirjastot-välilehti."
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(24, insets.bottom + 18) },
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
            title="Jatka lukemista"
            books={keepList}
            cardWidth={shelfCardWidth}
            horizontalPadding={horizontalPadding}
            onOpenBook={openBook}
          />
          <BookShelf
            title="Seuraavaksi vuorossa"
            books={deckList}
            cardWidth={shelfCardWidth}
            horizontalPadding={horizontalPadding}
            onOpenBook={openBook}
          />
          <BookShelf
            title="Viimeksi lisätyt"
            books={latestList}
            cardWidth={shelfCardWidth}
            horizontalPadding={horizontalPadding}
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

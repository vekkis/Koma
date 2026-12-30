import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookCard } from '@/components/BookCard';
import { SeriesCard } from '@/components/SeriesCard';
import { EmptyState, LoadingView } from '@/components/StateViews';
import { useGlobalSearch } from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

export default function SearchScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isTablet, horizontalPadding } = useResponsiveLayout();
  const cardWidth = isTablet ? 150 : 128;
  const safeHorizontal = getHorizontalSafePadding(
    isTablet ? { ...insets, left: 0 } : insets,
    horizontalPadding
  );

  const [input, setInput] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input), 320);
    return () => clearTimeout(timer);
  }, [input]);

  const search = useGlobalSearch(debounced);
  const trimmed = debounced.trim();

  const seriesList = search.series.data?.content ?? [];
  const bookList = search.books.data?.content ?? [];
  const collectionList = search.collections.data?.content ?? [];
  const readListItems = search.readLists.data?.content ?? [];

  const noResults =
    trimmed.length >= 2 &&
    !search.isLoading &&
    seriesList.length === 0 &&
    bookList.length === 0 &&
    collectionList.length === 0 &&
    readListItems.length === 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, safeHorizontal]}>
        <Text style={styles.heading}>{t('search.heading')}</Text>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.input}
            placeholder={t('search.placeholder')}
            placeholderTextColor={colors.textMuted}
            value={input}
            onChangeText={setInput}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
          {input.length > 0 ? (
            <Pressable onPress={() => setInput('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {trimmed.length < 2 ? (
        <EmptyState
          icon="search-outline"
          title={t('search.promptTitle')}
          message={t('search.promptMessage')}
        />
      ) : search.isLoading ? (
        <LoadingView label={t('search.loading')} />
      ) : noResults ? (
        <EmptyState
          icon="search-outline"
          title={t('search.noResultsTitle')}
          message={t('search.noResultsMessage', { query: trimmed })}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.results,
            { paddingBottom: getBottomInsetPadding(insets, 24, 18) },
          ]}
        >
          {seriesList.length > 0 ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, safeHorizontal]}>
                {t('search.seriesSection', { count: seriesList.length })}
              </Text>
              <FlatList
                data={seriesList}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{
                  paddingLeft: safeHorizontal.paddingLeft,
                  paddingRight: safeHorizontal.paddingRight,
                  gap: 12,
                }}
                renderItem={({ item }) => (
                  <SeriesCard
                    series={item}
                    width={cardWidth}
                    onPress={() => router.push(`/series/${item.id}`)}
                  />
                )}
              />
            </View>
          ) : null}

          {bookList.length > 0 ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, safeHorizontal]}>
                {t('search.booksSection', { count: bookList.length })}
              </Text>
              <FlatList
                data={bookList}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{
                  paddingLeft: safeHorizontal.paddingLeft,
                  paddingRight: safeHorizontal.paddingRight,
                  gap: 12,
                }}
                renderItem={({ item }) => (
                  <BookCard
                    book={item}
                    width={cardWidth}
                    onPress={() => router.push(`/reader/${item.id}`)}
                  />
                )}
              />
            </View>
          ) : null}

          {collectionList.length > 0 ? (
            <View style={[styles.section, safeHorizontal]}>
              <Text style={styles.sectionTitle}>
                {t('search.collectionsSection', { count: collectionList.length })}
              </Text>
              {collectionList.map((col) => (
                <Pressable
                  key={col.id}
                  style={styles.rowItem}
                  onPress={() => router.push(`/collection/${col.id}`)}
                >
                  <Ionicons name="albums-outline" size={20} color={colors.primaryLight} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{col.name}</Text>
                    <Text style={styles.rowSub}>
                      {col.seriesIds.length === 1
                        ? t('common.seriesCountOne', { count: 1 })
                        : t('common.seriesCountOther', {
                            count: col.seriesIds.length,
                          })}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          ) : null}

          {readListItems.length > 0 ? (
            <View style={[styles.section, safeHorizontal]}>
              <Text style={styles.sectionTitle}>
                {t('search.readlistsSection', { count: readListItems.length })}
              </Text>
              {readListItems.map((rl) => (
                <Pressable
                  key={rl.id}
                  style={styles.rowItem}
                  onPress={() => router.push(`/readlist/${rl.id}`)}
                >
                  <Ionicons name="list-outline" size={20} color={colors.primaryLight} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{rl.name}</Text>
                    <Text style={styles.rowSub}>
                      {rl.bookIds.length === 1
                        ? t('common.booksCountOne', { count: 1 })
                        : t('common.booksCountOther', {
                            count: rl.bookIds.length,
                          })}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          ) : null}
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
    paddingTop: 14,
    paddingBottom: 12,
    gap: 10,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    padding: 0,
  },
  results: {
    gap: 22,
    paddingTop: 4,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  rowSub: {
    color: colors.textMuted,
    fontSize: 12,
  },
});

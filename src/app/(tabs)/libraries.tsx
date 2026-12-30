import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ReadStatus } from '@/api/types';
import { SeriesCard } from '@/components/SeriesCard';
import {
  EmptyState,
  ErrorView,
  type FilterChipOption,
  FilterChipRow,
  LoadingView,
} from '@/components/StateViews';
import { useInfiniteSeries, useLibraries } from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import {
  getAdjustedGridCardWidth,
  getBottomInsetPadding,
  getHorizontalSafePadding,
} from '@/theme/safeArea';

type ReadFilter = 'ALL' | ReadStatus;
type SortOption =
  | 'metadata.titleSort,asc'
  | 'lastModified,desc'
  | 'created,desc';

export default function LibrariesScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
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

  const [selectedLibrary, setSelectedLibrary] = useState<string>('ALL');
  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [sort, setSort] = useState<SortOption>('metadata.titleSort,asc');

  const readFilters = useMemo<FilterChipOption<ReadFilter>[]>(
    () => [
      { value: 'ALL', label: t('common.all') },
      { value: 'IN_PROGRESS', label: t('common.inProgress') },
      { value: 'UNREAD', label: t('common.unread') },
      { value: 'READ', label: t('common.read') },
    ],
    [t]
  );

  const sortOptions = useMemo<FilterChipOption<SortOption>[]>(
    () => [
      { value: 'metadata.titleSort,asc', label: t('libraries.sortTitleAsc') },
      { value: 'lastModified,desc', label: t('libraries.sortUpdatedDesc') },
      { value: 'created,desc', label: t('libraries.sortAddedDesc') },
    ],
    [t]
  );

  const librariesQuery = useLibraries();
  const libraryOptions = useMemo<FilterChipOption<string>[]>(() => {
    const libs = librariesQuery.data ?? [];
    return [
      { value: 'ALL', label: t('libraries.allLibraries') },
      ...libs.map((l) => ({ value: l.id, label: l.name })),
    ];
  }, [librariesQuery.data, t]);

  const seriesQuery = useInfiniteSeries({
    libraryId: selectedLibrary === 'ALL' ? undefined : selectedLibrary,
    readStatus: readFilter === 'ALL' ? undefined : [readFilter],
    sort,
    size: 30,
  });

  const seriesItems = useMemo(
    () => seriesQuery.data?.pages.flatMap((p) => p.content) ?? [],
    [seriesQuery.data]
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, safeHorizontal]}>
        <Text style={styles.heading}>{t('libraries.heading')}</Text>
      </View>

      <View
        style={[
          styles.filters,
          {
            paddingLeft: Math.max(0, safeHorizontal.paddingLeft - horizontalPadding),
            paddingRight: Math.max(0, safeHorizontal.paddingRight - horizontalPadding),
          },
        ]}
      >
        {libraryOptions.length > 1 ? (
          <FilterChipRow
            options={libraryOptions}
            selected={selectedLibrary}
            onSelect={setSelectedLibrary}
            horizontalPadding={horizontalPadding}
          />
        ) : null}
        <FilterChipRow
          options={readFilters}
          selected={readFilter}
          onSelect={setReadFilter}
          horizontalPadding={horizontalPadding}
        />
        <FilterChipRow
          options={sortOptions}
          selected={sort}
          onSelect={setSort}
          horizontalPadding={horizontalPadding}
        />
      </View>

      {seriesQuery.isLoading ? (
        <LoadingView label={t('libraries.loading')} />
      ) : seriesQuery.isError ? (
        <ErrorView
          message={
            seriesQuery.error instanceof Error
              ? seriesQuery.error.message
              : t('libraries.error')
          }
          onRetry={() => void seriesQuery.refetch()}
        />
      ) : seriesItems.length === 0 ? (
        <EmptyState
          icon="library-outline"
          title={t('libraries.emptyTitle')}
          message={t('libraries.emptyMessage')}
        />
      ) : (
        <FlatList
          key={`series-grid-${gridColumns}`}
          data={seriesItems}
          numColumns={gridColumns}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingLeft: safeHorizontal.paddingLeft,
            paddingRight: safeHorizontal.paddingRight,
            paddingTop: 10,
            paddingBottom: getBottomInsetPadding(insets, 24, 18),
            gap: gridGap,
          }}
          columnWrapperStyle={gridColumns > 1 ? { gap: gridGap } : undefined}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (seriesQuery.hasNextPage && !seriesQuery.isFetchingNextPage) {
              void seriesQuery.fetchNextPage();
            }
          }}
          refreshControl={
            <RefreshControl
              refreshing={seriesQuery.isRefetching && !seriesQuery.isFetchingNextPage}
              onRefresh={() => void seriesQuery.refetch()}
              tintColor={colors.primaryLight}
            />
          }
          ListFooterComponent={
            seriesQuery.isFetchingNextPage ? (
              <ActivityIndicator
                style={{ paddingVertical: 18 }}
                color={colors.primaryLight}
              />
            ) : undefined
          }
          renderItem={({ item }) => (
            <SeriesCard
              series={item}
              width={safeCardWidth}
              onPress={() => router.push(`/series/${item.id}`)}
            />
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
    paddingBottom: 6,
  },
  heading: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  filters: {
    paddingBottom: 4,
  },
});

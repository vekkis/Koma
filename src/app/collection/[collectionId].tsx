import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SeriesCard } from '@/components/SeriesCard';
import { EmptyState, ErrorView, LoadingView } from '@/components/StateViews';
import { useCollection, useCollectionSeries } from '@/hooks/useKomgaQueries';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import {
  getAdjustedGridCardWidth,
  getBottomInsetPadding,
  getHorizontalSafePadding,
} from '@/theme/safeArea';

export default function CollectionDetailScreen() {
  const { t } = useTranslation();
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { gridColumns, horizontalPadding, gridGap, cardWidth } =
    useResponsiveLayout();
  const safeHorizontal = getHorizontalSafePadding(insets, horizontalPadding);
  const safeCardWidth = getAdjustedGridCardWidth(
    cardWidth,
    gridColumns,
    horizontalPadding,
    safeHorizontal
  );

  const collectionQuery = useCollection(collectionId);
  const seriesQuery = useCollectionSeries(collectionId);

  if (collectionQuery.isLoading || seriesQuery.isLoading) {
    return <LoadingView label={t('collection.loading')} />;
  }

  if (collectionQuery.isError) {
    return (
      <ErrorView
        message={t('collection.error')}
        onRetry={() => {
          void collectionQuery.refetch();
          void seriesQuery.refetch();
        }}
      />
    );
  }

  const items = seriesQuery.data?.content ?? [];
  const title = collectionQuery.data?.name ?? t('collection.defaultTitle');

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title }} />
      {items.length === 0 ? (
        <EmptyState icon="albums-outline" title={t('collection.emptyTitle')} />
      ) : (
        <FlatList
          key={`col-series-${gridColumns}`}
          data={items}
          numColumns={gridColumns}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingLeft: safeHorizontal.paddingLeft,
            paddingRight: safeHorizontal.paddingRight,
            paddingTop: 12,
            paddingBottom: getBottomInsetPadding(insets, 28, 20),
            gap: gridGap,
          }}
          columnWrapperStyle={gridColumns > 1 ? { gap: gridGap } : undefined}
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
});

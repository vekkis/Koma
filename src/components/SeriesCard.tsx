import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SeriesDto } from '@/api/types';
import { useKomgaClient } from '@/hooks/useKomgaQueries';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { AuthenticatedImage } from './AuthenticatedImage';

interface SeriesCardProps {
  series: SeriesDto;
  width: number;
  onPress: () => void;
}

export function SeriesCard({ series, width, onPress }: SeriesCardProps) {
  const { t } = useTranslation();
  const client = useKomgaClient();
  const imageHeight = Math.round(width * 1.48);
  const title = series.metadata?.title || series.name;
  const unread = series.booksUnreadCount + series.booksInProgressCount;
  const allRead = series.booksCount > 0 && series.booksReadCount >= series.booksCount;
  const progress =
    series.booksCount > 0 ? Math.min(1, series.booksReadCount / series.booksCount) : 0;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.container,
        { width },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.coverWrap, { width, height: imageHeight }]}>
        <AuthenticatedImage
          source={client?.getSeriesThumbnail(series.id)}
          style={styles.cover}
          contentFit="cover"
        />

        {allRead ? (
          <View style={styles.completedBadge}>
            <Ionicons name="checkmark" size={13} color={colors.textOnPrimary} />
          </View>
        ) : unread > 0 ? (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadText}>{unread}</Text>
          </View>
        ) : null}

        {progress > 0 && !allRead ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
        ) : null}
      </View>

      <Text style={styles.title} numberOfLines={2}>
        {title}
      </Text>
      <Text style={styles.subtitle} numberOfLines={1}>
        {t(
          series.booksCount === 1 ? 'common.booksCountOne' : 'common.booksCountOther',
          { count: series.booksCount }
        )}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 4,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.985 }],
  },
  coverWrap: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cover: {
    width: '100%',
    height: '100%',
  },
  completedBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: colors.textOnPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3.5,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primaryLight,
  },
  title: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 11,
  },
});

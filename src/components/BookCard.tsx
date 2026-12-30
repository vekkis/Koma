import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { BookDto } from '@/api/types';
import { useDownloadStore } from '@/downloads/downloadManager';
import {
  isBookFullyDownloaded,
  resolveBookCoverSource,
} from '@/downloads/localFirst';
import { useKomgaClient } from '@/hooks/useKomgaQueries';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { AuthenticatedImage } from './AuthenticatedImage';

interface BookCardProps {
  book: BookDto;
  width: number;
  onPress: () => void;
  showSeriesTitle?: boolean;
}

export function BookCard({
  book,
  width,
  onPress,
  showSeriesTitle = true,
}: BookCardProps) {
  const { t } = useTranslation();
  const client = useKomgaClient();
  const downloaded = useDownloadStore((s) => s.books[book.id] ?? null);
  const isDownloaded = isBookFullyDownloaded(downloaded);
  const totalPages = Math.max(1, book.media?.pagesCount || 1);
  const progress = book.readProgress;
  const isCompleted = Boolean(progress?.completed);
  const currentPage = progress?.page ?? 0;
  const ratio = isCompleted ? 1 : Math.min(1, currentPage / totalPages);
  const imageHeight = Math.round(width * 1.48);

  const displayTitle = book.metadata?.title || book.name;
  const pageBadge = isCompleted
    ? t('common.read')
    : currentPage > 0
      ? t('common.pageProgress', { current: currentPage, total: totalPages })
      : null;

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
          source={resolveBookCoverSource(client, book.id, downloaded)}
          style={styles.cover}
          contentFit="cover"
        />

        {isDownloaded ? (
          <View style={styles.offlineBadge}>
            <Ionicons name="arrow-down" size={11} color={colors.textOnPrimary} />
          </View>
        ) : null}

        {isCompleted ? (
          <View style={styles.completedBadge}>
            <Ionicons name="checkmark" size={13} color={colors.textOnPrimary} />
          </View>
        ) : currentPage === 0 ? (
          <View style={styles.unreadDot} />
        ) : null}

        {pageBadge ? (
          <View style={styles.pagePill}>
            <Text style={styles.pagePillText}>{pageBadge}</Text>
          </View>
        ) : null}

        {ratio > 0 ? (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.round(ratio * 100)}%`,
                  backgroundColor: isCompleted ? colors.success : colors.primaryLight,
                },
              ]}
            />
          </View>
        ) : null}
      </View>

      {showSeriesTitle && book.seriesTitle ? (
        <Text style={styles.seriesTitle} numberOfLines={1}>
          {book.seriesTitle}
        </Text>
      ) : null}
      <Text style={styles.title} numberOfLines={2}>
        {displayTitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 5,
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
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primaryLight,
    borderWidth: 1.5,
    borderColor: colors.background,
  },
  offlineBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(13,15,20,0.45)',
  },
  pagePill: {
    position: 'absolute',
    bottom: 8,
    left: 6,
    backgroundColor: 'rgba(13, 15, 20, 0.84)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pagePillText: {
    color: colors.text,
    fontSize: 10,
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
  },
  seriesTitle: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '500',
  },
  title: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
});

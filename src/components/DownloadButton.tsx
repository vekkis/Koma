import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { BookDto, ReadingDirection } from '@/api/types';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';

interface DownloadButtonProps {
  book: BookDto;
  seriesReadingDirection?: ReadingDirection;
}

export function DownloadButton({
  book,
  seriesReadingDirection,
}: DownloadButtonProps) {
  const { t } = useTranslation();
  const record = useDownloadStore((s) => s.books[book.id] ?? null);

  const handlePress = () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        t('common.offlineDownloadsUnsupportedTitle'),
        t('common.offlineDownloadsUnsupportedDetail')
      );
      return;
    }

    if (!record) {
      void downloadManager.enqueueBook(book, seriesReadingDirection);
      return;
    }

    if (record.status === 'queued' || record.status === 'downloading') {
      void downloadManager.cancelDownload(book.id);
      return;
    }

    if (record.status === 'error') {
      void downloadManager.retryDownload(book.id);
      return;
    }

    if (record.status === 'completed') {
      Alert.alert(
        t('downloads.deleteBookTitle'),
        t('downloads.deleteBookMessage', { title: record.bookTitle }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => void downloadManager.deleteBook(book.id),
          },
        ]
      );
    }
  };

  if (!record) {
    return (
      <Pressable
        onPress={handlePress}
        hitSlop={8}
        style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
      >
        <Ionicons
          name="cloud-download-outline"
          size={20}
          color={colors.textSecondary}
        />
      </Pressable>
    );
  }

  if (record.status === 'queued') {
    return (
      <Pressable onPress={handlePress} hitSlop={8} style={styles.btn}>
        <Ionicons name="time-outline" size={20} color={colors.primaryLight} />
      </Pressable>
    );
  }

  if (record.status === 'downloading') {
    const pct =
      record.pagesCount > 0
        ? Math.round((record.downloadedPages / record.pagesCount) * 100)
        : 0;
    return (
      <Pressable onPress={handlePress} hitSlop={8} style={styles.progressBtn}>
        <ActivityIndicator size="small" color={colors.primaryLight} />
        <Text style={styles.progressText}>{pct}%</Text>
      </Pressable>
    );
  }

  if (record.status === 'error') {
    return (
      <Pressable onPress={handlePress} hitSlop={8} style={styles.btn}>
        <Ionicons name="refresh-circle-outline" size={22} color={colors.danger} />
      </Pressable>
    );
  }

  return (
    <Pressable onPress={handlePress} hitSlop={8} style={styles.doneBtn}>
      <View style={styles.doneCircle}>
        <Ionicons name="checkmark" size={14} color={colors.textOnPrimary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  pressed: {
    opacity: 0.72,
  },
  progressBtn: {
    minWidth: 54,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  progressText: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  doneBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

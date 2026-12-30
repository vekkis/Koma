import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { KomgaClient } from '@/api/komgaClient';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import {
  isBookFullyDownloaded,
  resolvePageThumbnailSource,
} from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import { useTranslation } from '@/i18n';
import type { SyncConflict } from '@/sync/conflictResolver';
import { colors } from '@/theme/colors';
import {
  createOrientationInsetCache,
  getBottomInsetPadding,
  getHorizontalSafePadding,
  resolveOrientationInsets,
} from '@/theme/safeArea';

interface ReaderHudProps {
  visible: boolean;
  client: KomgaClient | null;
  bookId: string;
  title: string;
  seriesTitle: string;
  currentPage: number;
  totalPages: number;
  isRtl: boolean;
  hasPreviousBook: boolean;
  hasNextBook: boolean;
  conflict: SyncConflict | null;
  downloadedBook?: DownloadedBookRecord | null;
  onBack: () => void;
  onOpenSettings: () => void;
  onSeekPage: (pageNumber: number) => void;
  onPreviousBook: () => void;
  onNextBook: () => void;
  onResolveConflict: (choice: 'use_server' | 'use_local') => void;
}

function PageScrubber({
  client,
  bookId,
  currentPage,
  totalPages,
  isRtl,
  downloadedBook,
  onSeekPage,
}: {
  client: KomgaClient | null;
  bookId: string;
  currentPage: number;
  totalPages: number;
  isRtl: boolean;
  downloadedBook?: DownloadedBookRecord | null;
  onSeekPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  const [trackWidth, setTrackWidth] = useState(0);
  const [dragPage, setDragPage] = useState<number | null>(null);
  const trackWidthRef = useRef(0);
  trackWidthRef.current = trackWidth;

  const activePage = dragPage ?? currentPage;
  const maxPage = Math.max(1, totalPages);
  const rawFraction = maxPage <= 1 ? 0 : (activePage - 1) / (maxPage - 1);
  const visualFraction = isRtl ? 1 - rawFraction : rawFraction;

  const pageFromX = (x: number): number => {
    const w = trackWidthRef.current;
    if (w <= 0 || maxPage <= 1) return 1;
    const clamped = Math.max(0, Math.min(w, x));
    const ratio = clamped / w;
    const logicalRatio = isRtl ? 1 - ratio : ratio;
    return Math.round(1 + logicalRatio * (maxPage - 1));
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        setDragPage(pageFromX(e.nativeEvent.locationX));
      },
      onPanResponderMove: (e) => {
        setDragPage(pageFromX(e.nativeEvent.locationX));
      },
      onPanResponderRelease: (e) => {
        const target = pageFromX(e.nativeEvent.locationX);
        setDragPage(null);
        onSeekPage(target);
      },
      onPanResponderTerminate: () => {
        setDragPage(null);
      },
    })
  ).current;

  const thumbSource = dragPage
    ? resolvePageThumbnailSource(client, bookId, dragPage, downloadedBook)
    : null;

  return (
    <View style={styles.scrubberWrap}>
      {dragPage && thumbSource ? (
        <View
          style={[
            styles.thumbPreview,
            {
              left: Math.max(
                0,
                Math.min(Math.max(0, trackWidth - 78), visualFraction * trackWidth - 39)
              ),
            },
          ]}
          pointerEvents="none"
        >
          <Image
            source={{ uri: thumbSource.uri, headers: thumbSource.headers }}
            style={styles.thumbImage}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
          <Text style={styles.thumbLabel}>{t('common.pageShort', { page: dragPage })}</Text>
        </View>
      ) : null}

      <View
        style={styles.trackTouchArea}
        onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
        {...panResponder.panHandlers}
      >
        <View style={styles.trackBg} pointerEvents="none">
          <View
            style={[
              styles.trackFill,
              isRtl
                ? { right: 0, width: `${Math.round(rawFraction * 100)}%` }
                : { left: 0, width: `${Math.round(rawFraction * 100)}%` },
            ]}
          />
        </View>
        <View
          style={[
            styles.knob,
            {
              left: Math.max(0, Math.min(Math.max(0, trackWidth - 18), visualFraction * trackWidth - 9)),
            },
          ]}
          pointerEvents="none"
        />
      </View>
    </View>
  );
}

export function ReaderHud({
  visible,
  client,
  bookId,
  title,
  seriesTitle,
  currentPage,
  totalPages,
  isRtl,
  hasPreviousBook,
  hasNextBook,
  conflict,
  downloadedBook,
  onBack,
  onOpenSettings,
  onSeekPage,
  onPreviousBook,
  onNextBook,
  onResolveConflict,
}: ReaderHudProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const insetCacheRef = useRef(createOrientationInsetCache());
  const effectiveInsets = resolveOrientationInsets(
    insets,
    isLandscape,
    insetCacheRef.current
  );
  const topHorizontal = getHorizontalSafePadding(effectiveInsets, 12);
  const bottomHorizontal = getHorizontalSafePadding(effectiveInsets, 14);
  const conflictHorizontal = getHorizontalSafePadding(effectiveInsets, 12);
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [visible, opacity]);

  return (
    <>
      {/* Conflict Banner — always visible whenever another device has newer progress */}
      {conflict ? (
        <View
          style={[
            styles.conflictBanner,
            {
              top: visible ? effectiveInsets.top + 66 : effectiveInsets.top + 12,
              left: conflictHorizontal.paddingLeft,
              right: conflictHorizontal.paddingRight,
            },
          ]}
        >
          <View style={styles.conflictTextWrap}>
            <Ionicons name="git-compare-outline" size={18} color={colors.warning} />
            <Text style={styles.conflictText}>
              {t('reader.conflictReadToPage', { page: conflict.serverPage })}
              {conflict.serverCompleted ? t('reader.conflictCompletedSuffix') : ''}
            </Text>
          </View>
          <View style={styles.conflictActions}>
            <Pressable
              style={styles.conflictPrimaryBtn}
              onPress={() => onResolveConflict('use_server')}
            >
              <Text style={styles.conflictPrimaryText}>
                {t('reader.conflictGoToPage', { page: conflict.serverPage })}
              </Text>
            </Pressable>
            <Pressable
              style={styles.conflictSecondaryBtn}
              onPress={() => onResolveConflict('use_local')}
            >
              <Text style={styles.conflictSecondaryText}>
                {t('reader.conflictKeepPage', { page: conflict.localPage })}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        style={[StyleSheet.absoluteFill, { opacity }]}
      >
        {/* Top bar */}
        <View
          style={[
            styles.topBar,
            {
              paddingTop: effectiveInsets.top + 8,
              paddingLeft: topHorizontal.paddingLeft,
              paddingRight: topHorizontal.paddingRight,
            },
          ]}
        >
          <Pressable style={styles.iconBtn} onPress={onBack} hitSlop={10}>
            <Ionicons name="arrow-back" size={23} color={colors.text} />
          </Pressable>
          <View style={styles.titleWrap}>
            {seriesTitle ? (
              <Text style={styles.seriesTitle} numberOfLines={1}>
                {seriesTitle}
              </Text>
            ) : null}
            <Text style={styles.bookTitle} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <SyncStatusBadge compact />
          <Pressable style={styles.iconBtn} onPress={onOpenSettings} hitSlop={10}>
            <Ionicons name="options-outline" size={22} color={colors.text} />
          </Pressable>
        </View>

        {/* Bottom bar */}
        <View
          style={[
            styles.bottomBar,
            {
              paddingBottom: getBottomInsetPadding(effectiveInsets, 14, 10),
              paddingLeft: bottomHorizontal.paddingLeft,
              paddingRight: bottomHorizontal.paddingRight,
            },
          ]}
        >
          <View style={styles.bottomRow}>
            <Pressable
              style={[styles.navBookBtn, !hasPreviousBook && styles.navDisabled]}
              onPress={onPreviousBook}
              disabled={!hasPreviousBook}
              hitSlop={8}
            >
              <Ionicons
                name="play-skip-back-outline"
                size={20}
                color={hasPreviousBook ? colors.text : colors.textMuted}
              />
            </Pressable>

            <PageScrubber
              client={client}
              bookId={bookId}
              currentPage={currentPage}
              totalPages={totalPages}
              isRtl={isRtl}
              downloadedBook={downloadedBook}
              onSeekPage={onSeekPage}
            />

            <Pressable
              style={[styles.navBookBtn, !hasNextBook && styles.navDisabled]}
              onPress={onNextBook}
              disabled={!hasNextBook}
              hitSlop={8}
            >
              <Ionicons
                name="play-skip-forward-outline"
                size={20}
                color={hasNextBook ? colors.text : colors.textMuted}
              />
            </Pressable>
          </View>

          <View style={styles.pageInfoRow}>
            <Text style={styles.pageCounter}>
              {currentPage} / {Math.max(1, totalPages)}
            </Text>
            {isBookFullyDownloaded(downloadedBook) ? (
              <Text style={styles.localTag}>{t('common.local')}</Text>
            ) : null}
            {isRtl ? <Text style={styles.rtlTag}>{t('settings.directionRtl')}</Text> : null}
          </View>
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: 'rgba(13, 15, 20, 0.90)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  titleWrap: {
    flex: 1,
  },
  seriesTitle: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  bookTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 6,
    backgroundColor: 'rgba(13, 15, 20, 0.90)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  navBookBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  navDisabled: {
    opacity: 0.4,
  },
  scrubberWrap: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
  },
  trackTouchArea: {
    height: 36,
    justifyContent: 'center',
  },
  trackBg: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  trackFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: colors.primaryLight,
    borderRadius: 3,
  },
  knob: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: colors.primary,
  },
  thumbPreview: {
    position: 'absolute',
    bottom: 42,
    width: 78,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    padding: 3,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  thumbImage: {
    width: 70,
    height: 100,
    borderRadius: 5,
  },
  thumbLabel: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  pageInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pageCounter: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  rtlTag: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '600',
  },
  localTag: {
    color: colors.success,
    fontSize: 11,
    fontWeight: '700',
  },
  conflictBanner: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: 'rgba(22, 26, 35, 0.96)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.warning,
    padding: 12,
    gap: 10,
    zIndex: 20,
  },
  conflictTextWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  conflictText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  conflictActions: {
    flexDirection: 'row',
    gap: 8,
  },
  conflictPrimaryBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  conflictPrimaryText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  conflictSecondaryBtn: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  conflictSecondaryText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
});

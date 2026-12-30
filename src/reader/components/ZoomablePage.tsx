import { Ionicons } from '@expo/vector-icons';
import { Image, type ImageContentFit } from 'expo-image';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { KomgaClient } from '@/api/komgaClient';
import type { PageDto } from '@/api/types';
import { resolvePageImageSource } from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import { useTranslation } from '@/i18n';
import type { ReaderSpread } from '@/reader/spreadEngine';
import { clampTapCoordinates } from '@/reader/tapZones';
import type { FitMode } from '@/store/settingsStore';
import { colors } from '@/theme/colors';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.2;

interface ZoomablePageProps {
  client: KomgaClient | null;
  bookId: string;
  spread: ReaderSpread;
  width: number;
  height: number;
  fitMode: FitMode;
  isDarkTheme: boolean;
  downloadedBook?: DownloadedBookRecord | null;
  isActive?: boolean;
  resetToken?: number;
  disableTransition?: boolean;
  onTap: (x: number, y: number) => void;
  onZoomChange?: (isZoomed: boolean) => void;
}

function getContentFit(fitMode: FitMode, isDouble: boolean): ImageContentFit {
  if (isDouble) {
    return 'contain';
  }
  switch (fitMode) {
    case 'width':
      return 'cover';
    case 'height':
      return 'contain';
    default:
      return 'contain';
  }
}

function clampWorklet(val: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(val, min), max);
}

const PageImageTile = memo(function PageImageTile({
  client,
  bookId,
  page,
  tileWidth,
  tileHeight,
  fitMode,
  isDouble,
  isDarkTheme,
  alignSide,
  downloadedBook,
  disableTransition = false,
}: {
  client: KomgaClient | null;
  bookId: string;
  page: PageDto;
  tileWidth: number;
  tileHeight: number;
  fitMode: FitMode;
  isDouble: boolean;
  isDarkTheme: boolean;
  alignSide: 'center' | 'left' | 'right';
  downloadedBook?: DownloadedBookRecord | null;
  disableTransition?: boolean;
}) {
  const { t } = useTranslation();
  const localUri = downloadedBook?.pageUris?.[page.number] ?? null;
  const isLocal = Boolean(localUri);
  const [loading, setLoading] = useState(!isLocal && !disableTransition);
  const [failed, setFailed] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  const source = useMemo(
    () => resolvePageImageSource(client, bookId, page.number, downloadedBook),
    [client, bookId, page.number, downloadedBook]
  );

  const imageSource = useMemo(() => {
    if (!source) return null;
    if (isLocal) {
      return { uri: source.uri };
    }
    const uri = retrySeed > 0 ? `${source.uri}?retry=${retrySeed}` : source.uri;
    return source.headers ? { uri, headers: source.headers } : { uri };
  }, [source, isLocal, retrySeed]);

  // In width-fit mode for single pages, preserve natural aspect ratio and center vertically
  const hasDims = Boolean(page.width && page.height && page.width > 0 && page.height > 0);
  const widthFitHeight =
    hasDims && page.width && page.height
      ? Math.round(tileWidth * (page.height / page.width))
      : tileHeight;

  const isWidthFitSingle = fitMode === 'width' && !isDouble;
  const imgWidth = tileWidth;
  const imgHeight = isWidthFitSingle ? widthFitHeight : tileHeight;

  const contentPosition =
    alignSide === 'right'
      ? { right: 0 }
      : alignSide === 'left'
        ? { left: 0 }
        : undefined;

  return (
    <View style={[styles.tile, { width: tileWidth, height: tileHeight }]}>
      {failed ? (
        <View style={styles.errorBox}>
          <Ionicons
            name="image-outline"
            size={36}
            color={isDarkTheme ? colors.textMuted : '#6B7280'}
          />
          <Text
            style={[
              styles.errorText,
              { color: isDarkTheme ? colors.textSecondary : '#374151' },
            ]}
          >
            {t('reader.pageLoadError', { page: page.number })}
          </Text>
          <Pressable
            style={styles.retryBtn}
            onPress={() => {
              setFailed(false);
              setLoading(true);
              setRetrySeed((s) => s + 1);
            }}
          >
            <Text style={styles.retryBtnText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Image
            key={
              disableTransition
                ? `${bookId}-slot-${alignSide}-${retrySeed}`
                : `${bookId}-${page.number}-${retrySeed}-${isLocal ? 'l' : 'r'}`
            }
            source={imageSource}
            style={{ width: imgWidth, height: imgHeight }}
            contentFit={isWidthFitSingle ? 'contain' : getContentFit(fitMode, isDouble)}
            contentPosition={contentPosition}
            cachePolicy={isLocal ? 'memory' : 'memory-disk'}
            priority="high"
            transition={isLocal || disableTransition ? 0 : 100}
            onLoadStart={() => {
              if (!isLocal && !disableTransition) setLoading(true);
            }}
            onLoadEnd={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
          />
          {loading ? (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator
                size="small"
                color={isDarkTheme ? colors.primaryLight : colors.primary}
              />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
});

export const ZoomablePage = memo(function ZoomablePage({
  client,
  bookId,
  spread,
  width,
  height,
  fitMode,
  isDarkTheme,
  downloadedBook,
  isActive = true,
  resetToken = 0,
  disableTransition = false,
  onTap,
  onZoomChange,
}: ZoomablePageProps) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  const isZoomedSV = useSharedValue(false);
  const [isZoomed, setIsZoomed] = useState(false);

  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const reportZoom = useCallback((zoomed: boolean) => {
    setIsZoomed(zoomed);
    onZoomChangeRef.current?.(zoomed);
  }, []);

  const resetKey = `${bookId}:${spread.id}:${width}x${height}:${resetToken}`;
  const prevResetKeyRef = useRef(resetKey);
  const prevIsActiveRef = useRef(isActive);

  useEffect(() => {
    const keyChanged = prevResetKeyRef.current !== resetKey;
    const becameInactive = prevIsActiveRef.current && !isActive;
    prevResetKeyRef.current = resetKey;
    prevIsActiveRef.current = isActive;

    if (!keyChanged && !becameInactive) {
      return;
    }

    scale.value = 1;
    savedScale.value = 1;
    translateX.value = 0;
    translateY.value = 0;
    savedTranslateX.value = 0;
    savedTranslateY.value = 0;
    isZoomedSV.value = false;
    setIsZoomed(false);
    if (keyChanged && isActive) {
      onZoomChangeRef.current?.(false);
    }
  }, [
    resetKey,
    isActive,
    scale,
    savedScale,
    translateX,
    translateY,
    savedTranslateX,
    savedTranslateY,
    isZoomedSV,
  ]);

  const resetZoomWorklet = () => {
    'worklet';
    scale.value = withTiming(1, { duration: 180 });
    savedScale.value = 1;
    translateX.value = withTiming(0, { duration: 180 });
    translateY.value = withTiming(0, { duration: 180 });
    savedTranslateX.value = 0;
    savedTranslateY.value = 0;
    isZoomedSV.value = false;
  };

  const pinchGesture = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      const next = clampWorklet(savedScale.value * e.scale, MIN_SCALE, MAX_SCALE);
      scale.value = next;
      const maxX = Math.max(0, (width * next - width) / 2);
      const maxY = Math.max(0, (height * next - height) / 2);
      translateX.value = clampWorklet(translateX.value, -maxX, maxX);
      translateY.value = clampWorklet(translateY.value, -maxY, maxY);
    },
    onDeactivate: () => {
      'worklet';
      if (scale.value <= 1.04) {
        resetZoomWorklet();
        scheduleOnRN(reportZoom, false);
      } else {
        savedScale.value = scale.value;
        savedTranslateX.value = translateX.value;
        savedTranslateY.value = translateY.value;
        isZoomedSV.value = true;
        scheduleOnRN(reportZoom, true);
      }
    },
  });

  // Notify JS when zoom state changes via tap/pinch completion
  const doubleTapGesture = useTapGesture({
    numberOfTaps: 2,
    maxDuration: 260,
    maxDelay: 250,
    runOnJS: true,
    onActivate: (e) => {
      if (scale.value > 1.05) {
        scale.value = withTiming(1, { duration: 180 });
        savedScale.value = 1;
        translateX.value = withTiming(0, { duration: 180 });
        translateY.value = withTiming(0, { duration: 180 });
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        isZoomedSV.value = false;
        reportZoom(false);
      } else {
        const next = DOUBLE_TAP_SCALE;
        const maxX = (width * next - width) / 2;
        const maxY = (height * next - height) / 2;
        const { x, y } = clampTapCoordinates(e.x, e.y, width, height);
        const offsetX = clampWorklet((width / 2 - x) * (next - 1), -maxX, maxX);
        const offsetY = clampWorklet((height / 2 - y) * (next - 1), -maxY, maxY);
        scale.value = withTiming(next, { duration: 200 });
        savedScale.value = next;
        translateX.value = withTiming(offsetX, { duration: 200 });
        translateY.value = withTiming(offsetY, { duration: 200 });
        savedTranslateX.value = offsetX;
        savedTranslateY.value = offsetY;
        isZoomedSV.value = true;
        reportZoom(true);
      }
    },
  });

  const singleTapGesture = useTapGesture({
    numberOfTaps: 1,
    maxDuration: 450,
    maxDistance: 18,
    runOnJS: true,
    onActivate: (e) => {
      const { x, y } = clampTapCoordinates(e.x, e.y, width, height);
      onTap(x, y);
    },
  });

  const panGesture = usePanGesture({
    enabled: isZoomed,
    minPointers: 1,
    maxPointers: 2,
    minDistance: 6,
    onUpdate: (e) => {
      'worklet';
      if (savedScale.value <= 1.04) {
        return;
      }
      const maxX = Math.max(0, (width * scale.value - width) / 2);
      const maxY = Math.max(0, (height * scale.value - height) / 2);
      translateX.value = clampWorklet(savedTranslateX.value + e.translationX, -maxX, maxX);
      translateY.value = clampWorklet(savedTranslateY.value + e.translationY, -maxY, maxY);
    },
    onDeactivate: () => {
      'worklet';
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    },
  });

  const tapExclusive = useExclusiveGestures(doubleTapGesture, singleTapGesture);
  const composed = useSimultaneousGestures(pinchGesture, panGesture, tapExclusive);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const isDouble = spread.displayPages.length === 2;
  const tileWidth = isDouble ? Math.floor(width / 2) : width;

  return (
    <GestureDetector gesture={composed}>
      <View collapsable={false} style={[styles.viewport, { width, height }]}>
        <Animated.View
          style={[
            styles.spreadRow,
            { width, height },
            animatedStyle,
          ]}
        >
          {spread.displayPages.map((page, idx) => (
            <PageImageTile
              key={
                disableTransition
                  ? `${bookId}-tile-${isDouble ? idx : 'single'}`
                  : `${bookId}-${page.number}`
              }
              client={client}
              bookId={bookId}
              page={page}
              tileWidth={tileWidth}
              tileHeight={height}
              fitMode={fitMode}
              isDouble={isDouble}
              isDarkTheme={isDarkTheme}
              alignSide={!isDouble ? 'center' : idx === 0 ? 'right' : 'left'}
              downloadedBook={downloadedBook}
              disableTransition={disableTransition}
            />
          ))}
        </Animated.View>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  viewport: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  spreadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 20,
  },
  errorText: {
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
});

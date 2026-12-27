import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { KomgaClient } from '@/api/komgaClient';
import type { DownloadedBookRecord } from '@/downloads/types';
import {
  canUseDoubleSpreadFlip,
  computeDragProgress,
  computeSinglePageTurnGeometry,
  computeSpreadFlipGeometry,
  resolveDragTarget,
  shouldCommitPageTurn,
  type TurnSide,
} from '@/reader/pageTurnMath';
import {
  findSpreadIndexForPage,
  getSyncPageForSpread,
  type ReaderSpread,
} from '@/reader/spreadEngine';
import type { FitMode } from '@/store/settingsStore';
import type { PagedReaderHandle } from './PagedReader';
import { FullSpreadStaticView, SpreadHalfRenderer } from './SpreadHalfRenderer';
import { ZoomablePage } from './ZoomablePage';

const PERSPECTIVE = 1600;
const STEP_DURATION_MS = 300;

interface ActiveTurnState {
  side: TurnSide;
  targetIndex: number | null;
  isForward: boolean;
  useDoubleFlip: boolean;
}

export interface BookPageTurnReaderProps {
  client: KomgaClient | null;
  bookId: string;
  spreads: ReaderSpread[];
  initialPage: number;
  direction: 'LTR' | 'RTL';
  width: number;
  height: number;
  fitMode: FitMode;
  isDarkTheme: boolean;
  backgroundColor: string;
  isDoubleLayout: boolean;
  animationMode: 'book' | 'cover';
  downloadedBook?: DownloadedBookRecord | null;
  onSpreadChange: (spread: ReaderSpread, spreadIndex: number) => void;
  onTap: (x: number, y: number) => void;
  onReachedEnd?: () => void;
}

function SpineGutterShadow({
  x,
  height,
  isDarkTheme,
}: {
  x: number;
  height: number;
  isDarkTheme: boolean;
}) {
  const shadeColor = isDarkTheme ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.18)';
  const edgeColor = isDarkTheme ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.08)';
  return (
    <View
      pointerEvents="none"
      style={[styles.gutterWrap, { left: x - 14, height }]}
    >
      <View style={[styles.gutterOuter, { backgroundColor: edgeColor }]} />
      <View style={[styles.gutterInner, { backgroundColor: shadeColor }]} />
      <View style={[styles.gutterOuter, { backgroundColor: edgeColor }]} />
    </View>
  );
}

/**
 * Interactive physical-book page-turn reader powered by Reanimated 4 + RNGH 3.
 *
 * - In 2-page spread mode (`isDoubleLayout` with split-capable spreads), lifts
 *   either the right or left leaf around the center spine in 3D perspective,
 *   immediately revealing the next/previous spread underneath.
 * - In single-page mode (or standalone narrow covers), supports `'book'`
 *   (3D binding-edge hinge) and `'cover'` (sliding overlay reveal).
 */
export const BookPageTurnReader = forwardRef<
  PagedReaderHandle,
  BookPageTurnReaderProps
>(function BookPageTurnReader(
  {
    client,
    bookId,
    spreads,
    initialPage,
    direction,
    width,
    height,
    fitMode,
    isDarkTheme,
    backgroundColor,
    isDoubleLayout,
    animationMode,
    downloadedBook,
    onSpreadChange,
    onTap,
    onReachedEnd,
  },
  ref
) {
  const [isZoomed, setIsZoomed] = useState(false);
  const [activeLogicalIndex, setActiveLogicalIndex] = useState<number>(() =>
    findSpreadIndexForPage(spreads, initialPage)
  );
  const [activeTurn, setActiveTurn] = useState<ActiveTurnState | null>(null);

  const currentPageRef = useRef<number>(initialPage);
  const currentLogicalRef = useRef<number>(
    findSpreadIndexForPage(spreads, initialPage)
  );
  const activeTurnRef = useRef<ActiveTurnState | null>(null);
  const zoomResetTokenRef = useRef<number>(0);
  const prevBookIdRef = useRef<string>(bookId);
  const spreadsRef = useRef<ReaderSpread[]>(spreads);
  spreadsRef.current = spreads;
  const onSpreadChangeRef = useRef(onSpreadChange);
  onSpreadChangeRef.current = onSpreadChange;
  const onReachedEndRef = useRef(onReachedEnd);
  onReachedEndRef.current = onReachedEnd;

  const progress = useSharedValue(0);
  const turnSideSV = useSharedValue(0); // 0 = right, 1 = left
  const isForwardSV = useSharedValue(1); // 1 = forward, 0 = backward
  const hasTargetSV = useSharedValue(0); // 1 = has target, 0 = boundary
  const turnLockedSV = useSharedValue(0); // 1 = drag/step active
  const currentLogicalSV = useSharedValue(currentLogicalRef.current);
  const spreadsLengthSV = useSharedValue(spreads.length);
  const animatingStepRef = useRef(false);

  useEffect(() => {
    spreadsLengthSV.value = spreads.length;
  }, [spreads.length, spreadsLengthSV]);

  useEffect(() => {
    currentLogicalSV.value = activeLogicalIndex;
  }, [activeLogicalIndex, currentLogicalSV]);

  const halfWidth = Math.floor(width / 2);

  const clearTurnImmediate = useCallback(() => {
    cancelAnimation(progress);
    animatingStepRef.current = false;
    activeTurnRef.current = null;
    setActiveTurn(null);
    progress.value = 0;
    turnLockedSV.value = 0;
  }, [progress, turnLockedSV]);

  if (prevBookIdRef.current !== bookId) {
    prevBookIdRef.current = bookId;
    currentPageRef.current = initialPage;
    currentLogicalRef.current = findSpreadIndexForPage(spreads, initialPage);
    zoomResetTokenRef.current += 1;
  }

  // Re-align cleanly on orientation / spread-mode / direction / book changes
  useEffect(() => {
    clearTurnImmediate();
    setIsZoomed(false);
    const nextLogical = findSpreadIndexForPage(spreads, currentPageRef.current);
    currentLogicalRef.current = nextLogical;
    currentLogicalSV.value = nextLogical;
    spreadsLengthSV.value = spreads.length;
    setActiveLogicalIndex(nextLogical);
  }, [spreads, width, height, direction, bookId, isDoubleLayout, clearTurnImmediate, currentLogicalSV, spreadsLengthSV]);

  const commitTurnNow = useCallback(
    (targetIndex: number) => {
      const list = spreadsRef.current;
      if (targetIndex < 0 || targetIndex >= list.length) {
        clearTurnImmediate();
        return;
      }
      cancelAnimation(progress);
      animatingStepRef.current = false;
      activeTurnRef.current = null;
      setActiveTurn(null);
      progress.value = 0;
      turnLockedSV.value = 0;

      if (targetIndex !== currentLogicalRef.current) {
        zoomResetTokenRef.current += 1;
        currentLogicalRef.current = targetIndex;
        currentLogicalSV.value = targetIndex;
        currentPageRef.current = getSyncPageForSpread(list[targetIndex]);
        setActiveLogicalIndex(targetIndex);
        onSpreadChangeRef.current(list[targetIndex], targetIndex);
      }
    },
    [clearTurnImmediate, currentLogicalSV, progress, turnLockedSV]
  );

  const cancelTurnNow = useCallback(() => {
    clearTurnImmediate();
  }, [clearTurnImmediate]);

  const beginTurnJS = useCallback(
    (side: TurnSide, targetIndex: number | null, isForward: boolean) => {
      const list = spreadsRef.current;
      const currentSpread = list[currentLogicalRef.current];
      const targetSpread = targetIndex !== null ? list[targetIndex] : null;
      const useDoubleFlip = canUseDoubleSpreadFlip(
        currentSpread,
        targetSpread,
        isDoubleLayout
      );
      const next: ActiveTurnState = {
        side,
        targetIndex,
        isForward,
        useDoubleFlip,
      };
      activeTurnRef.current = next;
      setActiveTurn(next);
    },
    [isDoubleLayout]
  );

  const triggerReachedEnd = useCallback(() => {
    onReachedEndRef.current?.();
  }, []);

  const handleZoomChange = useCallback((zoomed: boolean) => {
    setIsZoomed(zoomed);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      goToPage: (pageNumber: number, _animated = true) => {
        const list = spreadsRef.current;
        if (list.length === 0) return;
        clearTurnImmediate();
        setIsZoomed(false);
        const targetIdx = findSpreadIndexForPage(list, pageNumber);
        if (targetIdx !== currentLogicalRef.current) {
          zoomResetTokenRef.current += 1;
        }
        currentLogicalRef.current = targetIdx;
        currentLogicalSV.value = targetIdx;
        currentPageRef.current = getSyncPageForSpread(list[targetIdx]);
        setActiveLogicalIndex(targetIdx);
        onSpreadChangeRef.current(list[targetIdx], targetIdx);
      },
      stepSpread: (delta: -1 | 1) => {
        const list = spreadsRef.current;
        if (list.length === 0) return;
        setIsZoomed(false);

        // If a turn is already in-flight, finish it immediately so rapid taps feel snappy
        const pendingTurn = activeTurnRef.current;
        if (pendingTurn && pendingTurn.targetIndex !== null) {
          commitTurnNow(pendingTurn.targetIndex);
        } else if (pendingTurn) {
          clearTurnImmediate();
        }

        const baseIdx = currentLogicalRef.current;
        const targetIdx = baseIdx + delta;
        if (targetIdx >= list.length) {
          onReachedEndRef.current?.();
          return;
        }
        if (targetIdx < 0) {
          currentLogicalRef.current = 0;
          setActiveLogicalIndex(0);
          return;
        }

        const side: TurnSide =
          direction === 'LTR'
            ? delta === 1
              ? 'right'
              : 'left'
            : delta === 1
              ? 'left'
              : 'right';
        const isForward = delta === 1;
        const useDoubleFlip = canUseDoubleSpreadFlip(
          list[baseIdx],
          list[targetIdx],
          isDoubleLayout
        );

        turnSideSV.value = side === 'right' ? 0 : 1;
        isForwardSV.value = isForward ? 1 : 0;
        hasTargetSV.value = 1;
        turnLockedSV.value = 1;
        progress.value = 0;
        animatingStepRef.current = true;

        const turnState: ActiveTurnState = {
          side,
          targetIndex: targetIdx,
          isForward,
          useDoubleFlip,
        };
        activeTurnRef.current = turnState;
        setActiveTurn(turnState);

        progress.value = withTiming(
          1,
          {
            duration: STEP_DURATION_MS,
            easing: Easing.inOut(Easing.cubic),
          },
          (finished) => {
            if (finished) {
              scheduleOnRN(commitTurnNow, targetIdx);
            }
          }
        );
      },
    }),
    [
      clearTurnImmediate,
      commitTurnNow,
      direction,
      isDoubleLayout,
      hasTargetSV,
      isForwardSV,
      progress,
      turnLockedSV,
      turnSideSV,
    ]
  );

  // Gesture controller driving 60/120fps progress directly on UI thread
  const dragTargetIndexSV = useSharedValue(-1);
  const dragStartedSV = useSharedValue(0);

  const panGesture = usePanGesture({
    enabled: !isZoomed,
    activeOffsetX: [-12, 12],
    failOffsetY: [-25, 25],
    onUpdate: (e) => {
      'worklet';
      if (dragStartedSV.value === 0) {
        if (Math.abs(e.translationX) < 1) return;
        const resolved = resolveDragTarget(
          e.translationX,
          direction,
          currentLogicalSV.value,
          spreadsLengthSV.value
        );
        dragStartedSV.value = 1;
        turnLockedSV.value = 1;
        turnSideSV.value = resolved.turnSide === 'right' ? 0 : 1;
        isForwardSV.value = resolved.isForward ? 1 : 0;
        hasTargetSV.value = resolved.targetIndex !== null ? 1 : 0;
        dragTargetIndexSV.value =
          resolved.targetIndex !== null ? resolved.targetIndex : -1;
        scheduleOnRN(
          beginTurnJS,
          resolved.turnSide,
          resolved.targetIndex,
          resolved.isForward
        );
      }

      const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
      progress.value = computeDragProgress(
        e.translationX,
        width,
        side,
        hasTargetSV.value === 1
      );
    },
    onDeactivate: (e) => {
      'worklet';
      if (dragStartedSV.value === 0) return;
      const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
      const hasTarget = hasTargetSV.value === 1;
      const targetIdx = dragTargetIndexSV.value;
      const isForward = isForwardSV.value === 1;
      const p = progress.value;

      dragStartedSV.value = 0;

      if (!hasTarget) {
        const shouldNotifyEnd = isForward && p >= 0.05;
        progress.value = withTiming(
          0,
          { duration: 180, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) {
              scheduleOnRN(cancelTurnNow);
              if (shouldNotifyEnd) {
                scheduleOnRN(triggerReachedEnd);
              }
            }
          }
        );
        return;
      }

      if (shouldCommitPageTurn(p, e.velocityX, side, hasTarget)) {
        const duration = Math.max(140, Math.round((1 - p) * STEP_DURATION_MS));
        progress.value = withTiming(
          1,
          { duration, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) {
              scheduleOnRN(commitTurnNow, targetIdx);
            }
          }
        );
      } else {
        const duration = Math.max(120, Math.round(p * 240));
        progress.value = withTiming(
          0,
          { duration, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) {
              scheduleOnRN(cancelTurnNow);
            }
          }
        );
      }
    },
    onFinalize: () => {
      'worklet';
      if (dragStartedSV.value === 1) {
        dragStartedSV.value = 0;
        progress.value = withTiming(
          0,
          { duration: 180, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) {
              scheduleOnRN(cancelTurnNow);
            }
          }
        );
      }
    },
  });

  // --- Animated styles for 2-page spread center-spine flip ---
  const frontLeafStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const g = computeSpreadFlipGeometry(progress.value, side);
    const pivot = side === 'right' ? -halfWidth / 2 : halfWidth / 2;
    return {
      opacity: g.frontVisible ? 1 : 0,
      transform: [
        { perspective: PERSPECTIVE },
        { translateX: pivot },
        { rotateY: `${g.frontRotateDeg}deg` },
        { translateX: -pivot },
      ],
    };
  });

  const backLeafStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const g = computeSpreadFlipGeometry(progress.value, side);
    const pivot = side === 'right' ? halfWidth / 2 : -halfWidth / 2;
    return {
      opacity: g.backVisible ? 1 : 0,
      transform: [
        { perspective: PERSPECTIVE },
        { translateX: pivot },
        { rotateY: `${g.backRotateDeg}deg` },
        { translateX: -pivot },
      ],
    };
  });

  const revealedShadowStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const g = computeSpreadFlipGeometry(progress.value, side);
    return { opacity: g.revealedHalfShadowOpacity };
  });

  const coveredShadowStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const g = computeSpreadFlipGeometry(progress.value, side);
    return { opacity: g.coveredHalfShadowOpacity };
  });

  const leafShadeStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const g = computeSpreadFlipGeometry(progress.value, side);
    return { opacity: g.leafShadeOpacity };
  });

  // --- Animated styles for single-page `'book'` / `'cover'` reveal ---
  const singleMovingStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      animationMode,
      isForward
    );
    if (animationMode === 'cover') {
      return {
        opacity: g.topOpacity,
        transform: [{ translateX: g.topTranslateX }],
      };
    }
    const pivot = side === 'right' ? -width / 2 : width / 2;
    return {
      opacity: g.topOpacity,
      transform: [
        { perspective: PERSPECTIVE },
        { translateX: pivot },
        { rotateY: `${g.topRotateYDeg}deg` },
        { translateX: -pivot },
      ],
    };
  });

  const singleUnderStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      animationMode,
      isForward
    );
    return {
      transform: [{ scale: g.underScale }],
    };
  });

  const singleUnderShadowStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      animationMode,
      isForward
    );
    return { opacity: g.underShadowOpacity };
  });

  const singleEdgeShadowStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      animationMode,
      isForward
    );
    return { opacity: g.edgeShadowOpacity };
  });

  if (spreads.length === 0 || width <= 0 || height <= 0) {
    return <View style={styles.empty} />;
  }

  const currentSpread = spreads[activeLogicalIndex] ?? spreads[0];
  const prevSpread =
    activeLogicalIndex > 0 ? spreads[activeLogicalIndex - 1] : null;
  const nextSpread =
    activeLogicalIndex < spreads.length - 1
      ? spreads[activeLogicalIndex + 1]
      : null;
  const turnTargetSpread =
    activeTurn && activeTurn.targetIndex !== null
      ? spreads[activeTurn.targetIndex] ?? null
      : null;

  const restingVisible = activeTurn === null;
  const showDoubleGutter =
    isDoubleLayout &&
    (currentSpread.displayPages.length === 2 || currentSpread.isWide);

  const leafBorderColor = isDarkTheme
    ? 'rgba(255,255,255,0.12)'
    : 'rgba(0,0,0,0.14)';

  return (
    <GestureDetector gesture={panGesture}>
      <View
        collapsable={false}
        style={[styles.container, { width, height, backgroundColor }]}
      >
        {/* Invisible pre-warm slots keep adjacent spreads decoded in expo-image RAM */}
        {restingVisible && nextSpread ? (
          <View pointerEvents="none" style={styles.prewarmSlot}>
            <FullSpreadStaticView
              client={client}
              bookId={bookId}
              spread={nextSpread}
              width={width}
              height={height}
              fitMode={fitMode}
              backgroundColor={backgroundColor}
              downloadedBook={downloadedBook}
            />
          </View>
        ) : null}
        {restingVisible && prevSpread ? (
          <View pointerEvents="none" style={styles.prewarmSlot}>
            <FullSpreadStaticView
              client={client}
              bookId={bookId}
              spread={prevSpread}
              width={width}
              height={height}
              fitMode={fitMode}
              backgroundColor={backgroundColor}
              downloadedBook={downloadedBook}
            />
          </View>
        ) : null}

        {/* Active interactive turning layer */}
        {activeTurn ? (
          activeTurn.useDoubleFlip && turnTargetSpread ? (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor }]}
            >
              {/* Static base halves */}
              {activeTurn.side === 'right' ? (
                <>
                  {/* Left stays current spread's left half (covered during 0.5 -> 1.0) */}
                  <View
                    style={[
                      styles.halfSlot,
                      { left: 0, width: halfWidth, height },
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={currentSpread}
                      side="left"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.shadowOverlay, coveredShadowStyle]}
                    />
                  </View>

                  {/* Right reveals target spread's right half underneath immediately */}
                  <View
                    style={[
                      styles.halfSlot,
                      { left: halfWidth, width: halfWidth, height },
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={turnTargetSpread}
                      side="right"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.shadowOverlay, revealedShadowStyle]}
                    />
                  </View>

                  {/* Flipping leaf front face: current right half (0 -> -90 deg) */}
                  <Animated.View
                    style={[
                      styles.halfSlot,
                      styles.leafShadow,
                      {
                        left: halfWidth,
                        width: halfWidth,
                        height,
                        borderRightWidth: StyleSheet.hairlineWidth,
                        borderRightColor: leafBorderColor,
                      },
                      frontLeafStyle,
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={currentSpread}
                      side="right"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.leafShadeOverlay, leafShadeStyle]}
                    />
                  </Animated.View>

                  {/* Flipping leaf back face: target left half (+90 -> 0 deg) */}
                  <Animated.View
                    style={[
                      styles.halfSlot,
                      styles.leafShadow,
                      {
                        left: 0,
                        width: halfWidth,
                        height,
                        borderLeftWidth: StyleSheet.hairlineWidth,
                        borderLeftColor: leafBorderColor,
                      },
                      backLeafStyle,
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={turnTargetSpread}
                      side="left"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.leafShadeOverlay, leafShadeStyle]}
                    />
                  </Animated.View>
                </>
              ) : (
                <>
                  {/* Mirror image for left-to-right drag (RTL manga forward / LTR backward) */}
                  <View
                    style={[
                      styles.halfSlot,
                      { left: 0, width: halfWidth, height },
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={turnTargetSpread}
                      side="left"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.shadowOverlay, revealedShadowStyle]}
                    />
                  </View>

                  <View
                    style={[
                      styles.halfSlot,
                      { left: halfWidth, width: halfWidth, height },
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={currentSpread}
                      side="right"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.shadowOverlay, coveredShadowStyle]}
                    />
                  </View>

                  {/* Flipping leaf front face: current left half (0 -> +90 deg) */}
                  <Animated.View
                    style={[
                      styles.halfSlot,
                      styles.leafShadow,
                      {
                        left: 0,
                        width: halfWidth,
                        height,
                        borderLeftWidth: StyleSheet.hairlineWidth,
                        borderLeftColor: leafBorderColor,
                      },
                      frontLeafStyle,
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={currentSpread}
                      side="left"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.leafShadeOverlay, leafShadeStyle]}
                    />
                  </Animated.View>

                  {/* Flipping leaf back face: target right half (-90 -> 0 deg) */}
                  <Animated.View
                    style={[
                      styles.halfSlot,
                      styles.leafShadow,
                      {
                        left: halfWidth,
                        width: halfWidth,
                        height,
                        borderRightWidth: StyleSheet.hairlineWidth,
                        borderRightColor: leafBorderColor,
                      },
                      backLeafStyle,
                    ]}
                  >
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={turnTargetSpread}
                      side="right"
                      halfWidth={halfWidth}
                      height={height}
                      backgroundColor={backgroundColor}
                      downloadedBook={downloadedBook}
                    />
                    <Animated.View
                      style={[styles.leafShadeOverlay, leafShadeStyle]}
                    />
                  </Animated.View>
                </>
              )}
              <SpineGutterShadow
                x={halfWidth}
                height={height}
                isDarkTheme={isDarkTheme}
              />
            </View>
          ) : (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor }]}
            >
              {/* Underneath static spread */}
              {turnTargetSpread ? (
                <Animated.View
                  style={[StyleSheet.absoluteFill, singleUnderStyle]}
                >
                  <FullSpreadStaticView
                    client={client}
                    bookId={bookId}
                    spread={activeTurn.isForward ? turnTargetSpread : currentSpread}
                    width={width}
                    height={height}
                    fitMode={fitMode}
                    backgroundColor={backgroundColor}
                    downloadedBook={downloadedBook}
                  />
                  <Animated.View
                    style={[styles.shadowOverlay, singleUnderShadowStyle]}
                  />
                </Animated.View>
              ) : null}

              {/* Top moving spread (current lifts off on forward; prev folds/slides in on backward) */}
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  styles.leafShadow,
                  {
                    borderRightWidth:
                      activeTurn.side === 'right' ? StyleSheet.hairlineWidth : 0,
                    borderLeftWidth:
                      activeTurn.side === 'left' ? StyleSheet.hairlineWidth : 0,
                    borderColor: leafBorderColor,
                  },
                  singleMovingStyle,
                ]}
              >
                <FullSpreadStaticView
                  client={client}
                  bookId={bookId}
                  spread={
                    activeTurn.isForward || !turnTargetSpread
                      ? currentSpread
                      : turnTargetSpread
                  }
                  width={width}
                  height={height}
                  fitMode={fitMode}
                  backgroundColor={backgroundColor}
                  downloadedBook={downloadedBook}
                />
                <Animated.View
                  style={[styles.leafShadeOverlay, singleEdgeShadowStyle]}
                />
              </Animated.View>
            </View>
          )
        ) : null}

        {/* Resting interactive zoom/tap layer */}
        <View
          pointerEvents={restingVisible ? 'auto' : 'none'}
          style={[
            StyleSheet.absoluteFill,
            { opacity: restingVisible ? 1 : 0 },
          ]}
        >
          <ZoomablePage
            client={client}
            bookId={bookId}
            spread={currentSpread}
            width={width}
            height={height}
            fitMode={fitMode}
            isDarkTheme={isDarkTheme}
            downloadedBook={downloadedBook}
            isActive={restingVisible}
            resetToken={zoomResetTokenRef.current}
            onTap={onTap}
            onZoomChange={handleZoomChange}
          />
          {showDoubleGutter ? (
            <SpineGutterShadow
              x={halfWidth}
              height={height}
              isDarkTheme={isDarkTheme}
            />
          ) : null}
        </View>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  empty: {
    flex: 1,
  },
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  prewarmSlot: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0.001,
    zIndex: -1,
  },
  halfSlot: {
    position: 'absolute',
    top: 0,
    overflow: 'hidden',
  },
  shadowOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  leafShadeOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  leafShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  gutterWrap: {
    position: 'absolute',
    top: 0,
    width: 28,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  gutterOuter: {
    width: 8,
  },
  gutterInner: {
    width: 6,
  },
});

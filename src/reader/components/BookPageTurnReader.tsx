import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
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
  computeCurlMaskDimensions,
  computeFingerCurlTransform,
  computeRenderedBookRect,
  computeSinglePageTurnGeometry,
  constrainCurlFinger,
  mapEffectiveCurlX,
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

const STEP_DURATION_MS = 320;
const CURL_STEP_DURATION_MS = 360;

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
 * - `'book'` mode renders a real-time perpendicular-bisector curved paper bend
 *   that tracks the user's dragging finger `(x, y)` on both sides in 2-page
 *   spread mode (showing the real reverse leaf + next spread underneath) and
 *   in 1-page mode (showing paper backing + faint show-through + next page
 *   underneath).
 * - `'cover'` mode slides the current page off/on cleanly revealing the target
 *   page directly underneath.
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
  const settlingRef = useRef<boolean>(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const isDoubleFlipSV = useSharedValue(0); // 1 = double spread curl, 0 = single
  const curlFlatSV = useSharedValue(1); // 1 = flat/resting, 0 = curled
  const fingerXSV = useSharedValue(width);
  const fingerYSV = useSharedValue(height * 0.5);
  const anchorXSV = useSharedValue(width);
  const anchorYSV = useSharedValue(height * 0.5);
  const startXSV = useSharedValue(0);
  const dragTargetIndexSV = useSharedValue(-1);
  const dragStartedSV = useSharedValue(0);
  const currentLogicalSV = useSharedValue(currentLogicalRef.current);
  const spreadsLengthSV = useSharedValue(spreads.length);

  const halfWidth = Math.floor(width / 2);
  const currentSpreadForRect = spreads[activeLogicalIndex] ?? spreads[0] ?? null;
  const targetSpreadForRect =
    activeTurn && activeTurn.targetIndex !== null
      ? spreads[activeTurn.targetIndex] ?? null
      : null;

  const bookRect = useMemo(
    () =>
      computeRenderedBookRect({
        spread: currentSpreadForRect,
        targetSpread: targetSpreadForRect,
        viewportWidth: width,
        viewportHeight: height,
        isDoubleLayout,
        fitMode,
      }),
    [currentSpreadForRect, targetSpreadForRect, width, height, isDoubleLayout, fitMode]
  );

  const bookDiag = useMemo(
    () => computeCurlMaskDimensions(bookRect.width, bookRect.height),
    [bookRect.width, bookRect.height]
  );

  const bookLeftSV = useSharedValue(bookRect.left);
  const bookTopSV = useSharedValue(bookRect.top);
  const bookWidthSV = useSharedValue(bookRect.width);
  const bookHeightSV = useSharedValue(bookRect.height);
  const bookHalfWidthSV = useSharedValue(bookRect.halfWidth);

  useEffect(() => {
    bookLeftSV.value = bookRect.left;
    bookTopSV.value = bookRect.top;
    bookWidthSV.value = bookRect.width;
    bookHeightSV.value = bookRect.height;
    bookHalfWidthSV.value = bookRect.halfWidth;
  }, [
    bookRect.left,
    bookRect.top,
    bookRect.width,
    bookRect.height,
    bookRect.halfWidth,
    bookLeftSV,
    bookTopSV,
    bookWidthSV,
    bookHeightSV,
    bookHalfWidthSV,
  ]);

  useEffect(() => {
    spreadsLengthSV.value = spreads.length;
  }, [spreads.length, spreadsLengthSV]);

  useEffect(() => {
    currentLogicalSV.value = activeLogicalIndex;
  }, [activeLogicalIndex, currentLogicalSV]);

  const cancelSettleFrames = useCallback(() => {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    settlingRef.current = false;
  }, []);

  const clearTurnImmediate = useCallback(() => {
    cancelSettleFrames();
    cancelAnimation(progress);
    cancelAnimation(fingerXSV);
    cancelAnimation(fingerYSV);
    activeTurnRef.current = null;
    setActiveTurn(null);
    progress.value = 0;
    curlFlatSV.value = 1;
    dragStartedSV.value = 0;
  }, [cancelSettleFrames, progress, fingerXSV, fingerYSV, curlFlatSV, dragStartedSV]);

  // Reset shared values only AFTER React has unmounted activeTurn so the old
  // turn overlay never flashes back to progress=0 for a frame before unmount.
  useEffect(() => {
    if (activeTurn === null) {
      progress.value = 0;
      curlFlatSV.value = 1;
      dragStartedSV.value = 0;
    }
  }, [activeTurn, progress, curlFlatSV, dragStartedSV]);

  useEffect(() => {
    return () => {
      cancelSettleFrames();
    };
  }, [cancelSettleFrames]);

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
  }, [
    spreads,
    width,
    height,
    direction,
    bookId,
    isDoubleLayout,
    clearTurnImmediate,
    currentLogicalSV,
    spreadsLengthSV,
  ]);

  const commitTurnNow = useCallback(
    (targetIndex: number) => {
      const list = spreadsRef.current;
      if (targetIndex < 0 || targetIndex >= list.length) {
        clearTurnImmediate();
        return;
      }
      cancelSettleFrames();
      cancelAnimation(progress);
      cancelAnimation(fingerXSV);
      cancelAnimation(fingerYSV);
      dragStartedSV.value = 0;

      // Update the underlying ZoomablePage first while keeping the completed
      // turn overlay frozen on top for 2 frames so Android expo-image binds
      // the cached bitmap with zero black flash.
      if (targetIndex !== currentLogicalRef.current) {
        zoomResetTokenRef.current += 1;
        currentLogicalRef.current = targetIndex;
        currentLogicalSV.value = targetIndex;
        currentPageRef.current = getSyncPageForSpread(list[targetIndex]);
        setActiveLogicalIndex(targetIndex);
        onSpreadChangeRef.current(list[targetIndex], targetIndex);
      }

      settlingRef.current = true;
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        settlingRef.current = false;
        activeTurnRef.current = null;
        setActiveTurn(null);
      }, 64);
    },
    [
      cancelSettleFrames,
      clearTurnImmediate,
      currentLogicalSV,
      progress,
      fingerXSV,
      fingerYSV,
      dragStartedSV,
    ]
  );

  const cancelTurnNow = useCallback(() => {
    clearTurnImmediate();
  }, [clearTurnImmediate]);

  const beginTurnJS = useCallback(
    (
      side: TurnSide,
      targetIndex: number | null,
      isForward: boolean,
      useDoubleFlip: boolean
    ) => {
      const next: ActiveTurnState = {
        side,
        targetIndex,
        isForward,
        useDoubleFlip,
      };
      activeTurnRef.current = next;
      setActiveTurn(next);
    },
    []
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

        const pendingTurn = activeTurnRef.current;
        if (settlingRef.current) {
          // Spread was already committed; just finish clearing the settling overlay
          clearTurnImmediate();
        } else if (pendingTurn && pendingTurn.targetIndex !== null) {
          commitTurnNow(pendingTurn.targetIndex);
          clearTurnImmediate();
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
          currentLogicalSV.value = 0;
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
        isDoubleFlipSV.value = useDoubleFlip ? 1 : 0;

        const turnState: ActiveTurnState = {
          side,
          targetIndex: targetIdx,
          isForward,
          useDoubleFlip,
        };
        activeTurnRef.current = turnState;
        setActiveTurn(turnState);

        if (animationMode === 'book') {
          const bookW = bookWidthSV.value;
          const bookH = bookHeightSV.value;
          const outerX = side === 'right' ? bookW : 0;
          const grabY = bookH * 0.78;
          const targetX = useDoubleFlip
            ? side === 'right'
              ? 0
              : bookW
            : side === 'right'
              ? -bookW
              : bookW * 2;

          anchorXSV.value = outerX;
          anchorYSV.value = grabY;
          fingerXSV.value = side === 'right' ? outerX - 14 : outerX + 14;
          fingerYSV.value = Math.max(0, grabY - 12);
          curlFlatSV.value = 0;
          progress.value = 0;

          fingerYSV.value = withTiming(grabY, {
            duration: CURL_STEP_DURATION_MS,
            easing: Easing.inOut(Easing.cubic),
          });
          fingerXSV.value = withTiming(
            targetX,
            {
              duration: CURL_STEP_DURATION_MS,
              easing: Easing.inOut(Easing.cubic),
            },
            (finished) => {
              if (finished) {
                scheduleOnRN(commitTurnNow, targetIdx);
              }
            }
          );
          return;
        }

        progress.value = 0;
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
      animationMode,
      anchorXSV,
      anchorYSV,
      bookHeightSV,
      bookWidthSV,
      clearTurnImmediate,
      commitTurnNow,
      curlFlatSV,
      currentLogicalSV,
      direction,
      fingerXSV,
      fingerYSV,
      hasTargetSV,
      isDoubleFlipSV,
      isDoubleLayout,
      isForwardSV,
      progress,
      turnSideSV,
    ]
  );

  // Cache spread split capability flags in a SharedValue array-free helper via JS callback
  const beginDragFromWorklet = useCallback(
    (side: TurnSide, targetIndex: number | null, isForward: boolean) => {
      if (settlingRef.current) {
        cancelSettleFrames();
      }
      const list = spreadsRef.current;
      const curSpread = list[currentLogicalRef.current];
      const tgtSpread = targetIndex !== null ? list[targetIndex] : null;
      const useDoubleFlip = canUseDoubleSpreadFlip(
        curSpread,
        tgtSpread,
        isDoubleLayout
      );
      isDoubleFlipSV.value = useDoubleFlip ? 1 : 0;
      beginTurnJS(side, targetIndex, isForward, useDoubleFlip);
    },
    [beginTurnJS, cancelSettleFrames, isDoubleFlipSV, isDoubleLayout]
  );

  // Gesture controller driving 60/120fps finger curl directly on UI thread
  const panGesture = usePanGesture({
    enabled: !isZoomed,
    activeOffsetX: [-12, 12],
    failOffsetY: [-25, 25],
    onUpdate: (e) => {
      'worklet';
      if (dragStartedSV.value === 0) {
        const dx = e.translationX;
        const dy = e.translationY;
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 0.65) {
          return;
        }
        const resolved = resolveDragTarget(
          dx,
          direction,
          currentLogicalSV.value,
          spreadsLengthSV.value
        );
        const bookW = animationMode === 'book' ? bookWidthSV.value : width;
        const bookH = animationMode === 'book' ? bookHeightSV.value : height;
        const localX = animationMode === 'book' ? e.x - bookLeftSV.value : e.x;
        const localY = animationMode === 'book' ? e.y - bookTopSV.value : e.y;
        const outerX = resolved.turnSide === 'right' ? bookW : 0;
        const startYRaw = localY - dy;
        const clampedAnchorY = Math.max(
          4,
          Math.min(Math.max(4, bookH - 4), startYRaw)
        );
        dragStartedSV.value = 1;
        turnSideSV.value = resolved.turnSide === 'right' ? 0 : 1;
        isForwardSV.value = resolved.isForward ? 1 : 0;
        hasTargetSV.value = resolved.targetIndex !== null ? 1 : 0;
        dragTargetIndexSV.value =
          resolved.targetIndex !== null ? resolved.targetIndex : -1;
        anchorXSV.value = outerX;
        anchorYSV.value = clampedAnchorY;
        startXSV.value = localX - dx;
        isDoubleFlipSV.value = isDoubleLayout ? 1 : 0;

        scheduleOnRN(
          beginDragFromWorklet,
          resolved.turnSide,
          resolved.targetIndex,
          resolved.isForward
        );
      }

      const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
      const hasTarget = hasTargetSV.value === 1;

      if (animationMode === 'book') {
        const isDoubleFlip = isDoubleFlipSV.value === 1;
        const bookW = bookWidthSV.value;
        const bookH = bookHeightSV.value;
        const localX = e.x - bookLeftSV.value;
        const localY = e.y - bookTopSV.value;
        const pageW = isDoubleFlip ? bookW * 0.5 : bookW;
        const effectiveX = mapEffectiveCurlX(
          localX,
          startXSV.value,
          anchorXSV.value,
          pageW
        );
        const f = constrainCurlFinger({
          fx: effectiveX,
          fy: localY,
          side,
          anchorY: anchorYSV.value,
          width: bookW,
          height: bookH,
          isDoubleFlip,
          hasTarget,
        });
        curlFlatSV.value = f.flat ? 1 : 0;
        fingerXSV.value = f.x;
        fingerYSV.value = f.y;
        const maxDist = Math.max(1, isDoubleFlip ? bookW : bookW * 2);
        progress.value = f.flat
          ? 0
          : Math.min(1, Math.abs(f.x - anchorXSV.value) / maxDist);
        return;
      }

      const rawDist = side === 'right' ? -e.translationX : e.translationX;
      if (rawDist <= 0 || width <= 0) {
        progress.value = 0;
      } else {
        const norm = Math.min(1, rawDist / width);
        progress.value = hasTarget ? norm : Math.min(0.08, norm * 0.22);
      }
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

      if (animationMode === 'book' && curlFlatSV.value === 1) {
        scheduleOnRN(cancelTurnNow);
        return;
      }

      if (!hasTarget) {
        const shouldNotifyEnd = isForward && p >= 0.04;
        if (animationMode === 'book') {
          fingerYSV.value = withTiming(anchorYSV.value, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          });
          fingerXSV.value = withTiming(
            anchorXSV.value,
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

      const shouldCommit = shouldCommitPageTurn(p, e.velocityX, side, hasTarget);

      if (animationMode === 'book') {
        const isDoubleFlip = isDoubleFlipSV.value === 1;
        const bookW = bookWidthSV.value;
        if (shouldCommit) {
          const targetX = isDoubleFlip
            ? side === 'right'
              ? 0
              : bookW
            : side === 'right'
              ? -bookW
              : bookW * 2;
          const duration = Math.max(
            160,
            Math.round((1 - p) * CURL_STEP_DURATION_MS)
          );
          fingerYSV.value = withTiming(anchorYSV.value, {
            duration,
            easing: Easing.out(Easing.cubic),
          });
          fingerXSV.value = withTiming(
            targetX,
            { duration, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished) {
                scheduleOnRN(commitTurnNow, targetIdx);
              }
            }
          );
        } else {
          const duration = Math.max(130, Math.round(p * 260));
          fingerYSV.value = withTiming(anchorYSV.value, {
            duration,
            easing: Easing.out(Easing.cubic),
          });
          fingerXSV.value = withTiming(
            anchorXSV.value,
            { duration, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished) {
                scheduleOnRN(cancelTurnNow);
              }
            }
          );
        }
        return;
      }

      if (shouldCommit) {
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
        if (animationMode === 'book') {
          fingerYSV.value = withTiming(anchorYSV.value, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          });
          fingerXSV.value = withTiming(
            anchorXSV.value,
            { duration: 180, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished) {
                scheduleOnRN(cancelTurnNow);
              }
            }
          );
        } else {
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
      }
    },
  });

  // --- Animated styles for finger-tracking `'book'` curl (in bookRect local space) ---
  const curlOuterMaskStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isDoubleFlip = isDoubleFlipSV.value === 1;
    const bw = bookWidthSV.value;
    const bh = bookHeightSV.value;
    const c = computeFingerCurlTransform({
      fx: fingerXSV.value,
      fy: fingerYSV.value,
      anchorX: anchorXSV.value,
      anchorY: anchorYSV.value,
      side,
      width: bw,
      height: bh,
      diag: bookDiag,
      isDoubleFlip,
    });
    const shift = side === 'right' ? -bookDiag * 0.5 : bookDiag * 0.5;
    return {
      opacity: curlFlatSV.value === 1 || c.flat ? 0 : 1,
      transform: [
        { translateX: c.foldXAtMidY - bookDiag * 0.5 },
        { rotateZ: `${c.tiltDeg}deg` },
        { translateX: shift },
      ],
    };
  });

  const curlInnerUnpeeledStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isDoubleFlip = isDoubleFlipSV.value === 1;
    const bw = bookWidthSV.value;
    const bh = bookHeightSV.value;
    const c = computeFingerCurlTransform({
      fx: fingerXSV.value,
      fy: fingerYSV.value,
      anchorX: anchorXSV.value,
      anchorY: anchorYSV.value,
      side,
      width: bw,
      height: bh,
      diag: bookDiag,
      isDoubleFlip,
    });
    const edgeShift = side === 'right' ? bookDiag - bw * 0.5 : -bw * 0.5;
    return {
      transform: [
        { translateX: edgeShift },
        { translateY: (bookDiag - bh) * 0.5 },
        { rotateZ: `${-c.tiltDeg}deg` },
        { translateX: bw * 0.5 - c.foldXAtMidY },
      ],
    };
  });

  const curlCreaseShadowStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isDoubleFlip = isDoubleFlipSV.value === 1;
    const bw = bookWidthSV.value;
    const bh = bookHeightSV.value;
    const c = computeFingerCurlTransform({
      fx: fingerXSV.value,
      fy: fingerYSV.value,
      anchorX: anchorXSV.value,
      anchorY: anchorYSV.value,
      side,
      width: bw,
      height: bh,
      diag: bookDiag,
      isDoubleFlip,
    });
    const shadowHalf = 16;
    const shift = side === 'right' ? shadowHalf : -shadowHalf;
    return {
      opacity: curlFlatSV.value === 1 || c.flat ? 0 : c.shadowStrength,
      transform: [
        { translateX: c.foldXAtMidY - shadowHalf },
        { rotateZ: `${c.tiltDeg}deg` },
        { translateX: shift },
      ],
    };
  });

  const curlBackFlapStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isDoubleFlip = isDoubleFlipSV.value === 1;
    const bw = bookWidthSV.value;
    const bh = bookHeightSV.value;
    const flapW = isDoubleFlip ? bookHalfWidthSV.value : bw;
    const c = computeFingerCurlTransform({
      fx: fingerXSV.value,
      fy: fingerYSV.value,
      anchorX: anchorXSV.value,
      anchorY: anchorYSV.value,
      side,
      width: bw,
      height: bh,
      diag: bookDiag,
      isDoubleFlip,
    });

    const relEdgeX = side === 'right' ? -flapW * 0.5 : flapW * 0.5;
    const relEdgeY = anchorYSV.value - bh * 0.5;
    const cosT = Math.cos(c.tiltRad);
    const sinT = Math.sin(c.tiltRad);
    const rotEdgeX = relEdgeX * cosT - relEdgeY * sinT;
    const rotEdgeY = relEdgeX * sinT + relEdgeY * cosT;

    const tx = c.fxInMask - flapW * 0.5 - rotEdgeX;
    const ty = c.fyInMask - bh * 0.5 - rotEdgeY;

    return {
      transform: [
        { translateX: tx },
        { translateY: ty },
        { rotateZ: `${c.tiltDeg}deg` },
      ],
    };
  });

  const curlRollHighlightStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isDoubleFlip = isDoubleFlipSV.value === 1;
    const bw = bookWidthSV.value;
    const bh = bookHeightSV.value;
    const c = computeFingerCurlTransform({
      fx: fingerXSV.value,
      fy: fingerYSV.value,
      anchorX: anchorXSV.value,
      anchorY: anchorYSV.value,
      side,
      width: bw,
      height: bh,
      diag: bookDiag,
      isDoubleFlip,
    });
    return {
      opacity: curlFlatSV.value === 1 || c.flat ? 0 : c.shadowStrength * 0.85,
    };
  });

  // --- Animated styles for `'cover'` sliding reveal ---
  const singleMovingStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      'cover',
      isForward
    );
    return {
      opacity: g.topOpacity,
      transform: [{ translateX: g.topTranslateX }],
    };
  });

  const singleUnderStyle = useAnimatedStyle(() => {
    const side: TurnSide = turnSideSV.value === 0 ? 'right' : 'left';
    const isForward = isForwardSV.value === 1;
    const g = computeSinglePageTurnGeometry(
      progress.value,
      side,
      width,
      'cover',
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
      'cover',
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
      'cover',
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

  const paperBackColor = isDarkTheme ? '#181a20' : '#f4f0e6';
  const leafBorderColor = isDarkTheme
    ? 'rgba(255,255,255,0.18)'
    : 'rgba(0,0,0,0.16)';

  const flapPageW = activeTurn?.useDoubleFlip ? bookRect.halfWidth : bookRect.width;

  return (
    <GestureDetector gesture={panGesture}>
      <View
        collapsable={false}
        style={[styles.container, { width, height, backgroundColor }]}
      >
        {/* Invisible pre-warm slots keep adjacent spreads decoded in expo-image RAM continuously */}
        {nextSpread ? (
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
        {prevSpread ? (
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

        {/* Resting interactive zoom/tap layer stays mounted and opaque behind the turning overlay */}
        <View
          pointerEvents={restingVisible ? 'auto' : 'none'}
          style={StyleSheet.absoluteFill}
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
            disableTransition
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

        {/* Active interactive turning layer renders on top of ZoomablePage */}
        {activeTurn ? (
          animationMode === 'book' ? (
            <View
              pointerEvents="none"
              style={[
                styles.bookStage,
                {
                  left: bookRect.left,
                  top: bookRect.top,
                  width: bookRect.width,
                  height: bookRect.height,
                  backgroundColor,
                },
              ]}
            >
              {/* Layer 1: Revealed page underneath (strictly confined to rendered book rect) */}
              {activeTurn.useDoubleFlip && turnTargetSpread ? (
                <View style={[styles.fullAbs, { width: bookRect.width, height: bookRect.height }]}>
                  {activeTurn.side === 'right' ? (
                    <>
                      <View
                        style={[
                          styles.halfSlot,
                          { left: 0, width: bookRect.halfWidth, height: bookRect.height },
                        ]}
                      >
                        <SpreadHalfRenderer
                          client={client}
                          bookId={bookId}
                          spread={currentSpread}
                          side="left"
                          halfWidth={bookRect.halfWidth}
                          height={bookRect.height}
                          backgroundColor={backgroundColor}
                          downloadedBook={downloadedBook}
                        />
                      </View>
                      <View
                        style={[
                          styles.halfSlot,
                          {
                            left: bookRect.halfWidth,
                            width: bookRect.halfWidth,
                            height: bookRect.height,
                          },
                        ]}
                      >
                        <SpreadHalfRenderer
                          client={client}
                          bookId={bookId}
                          spread={turnTargetSpread}
                          side="right"
                          halfWidth={bookRect.halfWidth}
                          height={bookRect.height}
                          backgroundColor={backgroundColor}
                          downloadedBook={downloadedBook}
                        />
                      </View>
                    </>
                  ) : (
                    <>
                      <View
                        style={[
                          styles.halfSlot,
                          { left: 0, width: bookRect.halfWidth, height: bookRect.height },
                        ]}
                      >
                        <SpreadHalfRenderer
                          client={client}
                          bookId={bookId}
                          spread={turnTargetSpread}
                          side="left"
                          halfWidth={bookRect.halfWidth}
                          height={bookRect.height}
                          backgroundColor={backgroundColor}
                          downloadedBook={downloadedBook}
                        />
                      </View>
                      <View
                        style={[
                          styles.halfSlot,
                          {
                            left: bookRect.halfWidth,
                            width: bookRect.halfWidth,
                            height: bookRect.height,
                          },
                        ]}
                      >
                        <SpreadHalfRenderer
                          client={client}
                          bookId={bookId}
                          spread={currentSpread}
                          side="right"
                          halfWidth={bookRect.halfWidth}
                          height={bookRect.height}
                          backgroundColor={backgroundColor}
                          downloadedBook={downloadedBook}
                        />
                      </View>
                    </>
                  )}
                </View>
              ) : turnTargetSpread ? (
                <FullSpreadStaticView
                  client={client}
                  bookId={bookId}
                  spread={turnTargetSpread}
                  width={bookRect.width}
                  height={bookRect.height}
                  fitMode={fitMode}
                  backgroundColor={backgroundColor}
                  downloadedBook={downloadedBook}
                />
              ) : (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: paperBackColor },
                  ]}
                />
              )}

              {/* Layer 2: Unpeeled flat current page clipped strictly along diagonal crease L */}
              <Animated.View
                collapsable={false}
                style={[
                  styles.creaseMask,
                  {
                    top: (bookRect.height - bookDiag) * 0.5,
                    width: bookDiag,
                    height: bookDiag,
                  },
                  curlOuterMaskStyle,
                ]}
              >
                <Animated.View
                  style={[
                    styles.innerFull,
                    { width: bookRect.width, height: bookRect.height },
                    curlInnerUnpeeledStyle,
                  ]}
                >
                  <FullSpreadStaticView
                    client={client}
                    bookId={bookId}
                    spread={currentSpread}
                    width={bookRect.width}
                    height={bookRect.height}
                    fitMode={fitMode}
                    backgroundColor={backgroundColor}
                    downloadedBook={downloadedBook}
                  />
                </Animated.View>
              </Animated.View>

              {/* Keep center spine gutter over the seam in 2-page spread mode */}
              {activeTurn.useDoubleFlip ? (
                <SpineGutterShadow
                  x={bookRect.halfWidth}
                  height={bookRect.height}
                  isDarkTheme={isDarkTheme}
                />
              ) : null}

              {/* Layer 3: Soft feathered under-crease cast shadow onto the revealed page */}
              <Animated.View
                style={[
                  styles.creaseShadowWrap,
                  {
                    top: (bookRect.height - bookDiag) * 0.5,
                    height: bookDiag,
                    flexDirection:
                      activeTurn.side === 'right' ? 'row' : 'row-reverse',
                  },
                  curlCreaseShadowStyle,
                ]}
              >
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.34)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.24)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.17)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.11)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.07)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.04)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.02)' }]} />
                <View style={[styles.shadowBand, { width: 4, backgroundColor: 'rgba(0,0,0,0.01)' }]} />
              </Animated.View>

              {/* Layer 4: Curled-over back flap clipped flush to the exact fold line L */}
              <Animated.View
                collapsable={false}
                style={[
                  styles.creaseMask,
                  {
                    top: (bookRect.height - bookDiag) * 0.5,
                    width: bookDiag,
                    height: bookDiag,
                  },
                  curlOuterMaskStyle,
                ]}
              >
                <Animated.View
                  style={[
                    styles.innerFlap,
                    styles.leafShadow,
                    {
                      width: flapPageW,
                      height: bookRect.height,
                      backgroundColor: paperBackColor,
                      borderColor: leafBorderColor,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                    curlBackFlapStyle,
                  ]}
                >
                  {activeTurn.useDoubleFlip && turnTargetSpread ? (
                    <SpreadHalfRenderer
                      client={client}
                      bookId={bookId}
                      spread={turnTargetSpread}
                      side={activeTurn.side === 'right' ? 'left' : 'right'}
                      halfWidth={bookRect.halfWidth}
                      height={bookRect.height}
                      backgroundColor={paperBackColor}
                      downloadedBook={downloadedBook}
                    />
                  ) : (
                    <View
                      style={[
                        styles.fullAbs,
                        {
                          width: flapPageW,
                          height: bookRect.height,
                          backgroundColor: paperBackColor,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.fullAbs,
                          {
                            width: flapPageW,
                            height: bookRect.height,
                            opacity: 0.16,
                            transform: [{ scaleX: -1 }],
                          },
                        ]}
                      >
                        <FullSpreadStaticView
                          client={client}
                          bookId={bookId}
                          spread={currentSpread}
                          width={flapPageW}
                          height={bookRect.height}
                          fitMode={fitMode}
                          backgroundColor={paperBackColor}
                          downloadedBook={downloadedBook}
                        />
                      </View>
                    </View>
                  )}
                </Animated.View>

                {/* Soft feathered cylindrical paper-bend highlight running along crease L */}
                <Animated.View
                  style={[
                    styles.rollHighlightWrap,
                    {
                      left: activeTurn.side === 'right' ? bookDiag - 36 : 0,
                      height: bookDiag,
                      flexDirection:
                        activeTurn.side === 'right' ? 'row-reverse' : 'row',
                    },
                    curlRollHighlightStyle,
                  ]}
                >
                  <View style={{ width: 4, backgroundColor: 'rgba(0,0,0,0.22)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(0,0,0,0.10)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(255,255,255,0.16)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(255,255,255,0.20)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(255,255,255,0.12)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(255,255,255,0.05)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(0,0,0,0.06)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(0,0,0,0.03)' }} />
                  <View style={{ width: 4, backgroundColor: 'rgba(0,0,0,0.01)' }} />
                </Animated.View>
              </Animated.View>
            </View>
          ) : (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor }]}
            >
              {/* Underneath static spread */}
              {turnTargetSpread ? (
                <Animated.View style={[StyleSheet.absoluteFill, singleUnderStyle]}>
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

              {/* Top moving spread */}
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
  bookStage: {
    position: 'absolute',
    overflow: 'hidden',
  },
  fullAbs: {
    position: 'absolute',
    top: 0,
    left: 0,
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
  creaseMask: {
    position: 'absolute',
    left: 0,
    overflow: 'hidden',
  },
  innerFull: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  innerFlap: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
  },
  creaseShadowWrap: {
    position: 'absolute',
    left: 0,
    width: 32,
  },
  shadowBand: {
    height: '100%',
  },
  rollHighlightWrap: {
    position: 'absolute',
    top: 0,
    width: 36,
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

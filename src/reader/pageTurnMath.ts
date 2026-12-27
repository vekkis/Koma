import type { ReaderSpread } from '@/reader/spreadEngine';

export type TurnSide = 'left' | 'right';

export interface DragTargetResolution {
  turnSide: TurnSide;
  delta: -1 | 1;
  targetIndex: number | null;
  isForward: boolean;
}

export interface SpreadFlipGeometry {
  frontRotateDeg: number;
  backRotateDeg: number;
  frontVisible: boolean;
  backVisible: boolean;
  revealedHalfShadowOpacity: number;
  coveredHalfShadowOpacity: number;
  leafShadeOpacity: number;
}

export interface SinglePageTurnGeometry {
  topTranslateX: number;
  topRotateYDeg: number;
  topOpacity: number;
  underScale: number;
  underShadowOpacity: number;
  edgeShadowOpacity: number;
  isIncomingOverTop: boolean;
}

function clamp01(value: number): number {
  'worklet';
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Resolves which side of the book is being lifted/dragged and which spread
 * index is targeted, respecting LTR and RTL reading directions.
 */
export function resolveDragTarget(
  dragDeltaX: number,
  direction: 'LTR' | 'RTL',
  currentIndex: number,
  totalSpreads: number
): DragTargetResolution {
  'worklet';
  const turnSide: TurnSide = dragDeltaX < 0 ? 'right' : 'left';
  const delta: -1 | 1 =
    direction === 'LTR'
      ? turnSide === 'right'
        ? 1
        : -1
      : turnSide === 'left'
        ? 1
        : -1;
  const candidate = currentIndex + delta;
  const targetIndex =
    candidate >= 0 && candidate < totalSpreads ? candidate : null;

  return {
    turnSide,
    delta,
    targetIndex,
    isForward: delta === 1,
  };
}

/**
 * Maps raw horizontal pan translation into normalized turn progress [0, 1].
 * Applies gentle rubber-band resistance at book boundaries (when !hasTarget).
 */
export function computeDragProgress(
  translationX: number,
  viewportWidth: number,
  turnSide: TurnSide,
  hasTarget: boolean
): number {
  'worklet';
  if (viewportWidth <= 0) return 0;
  const rawDist = turnSide === 'right' ? -translationX : translationX;
  if (rawDist <= 0) return 0;

  const normalized = Math.min(1, rawDist / viewportWidth);
  if (!hasTarget) {
    return Math.min(0.08, normalized * 0.22);
  }
  return normalized;
}

/**
 * Decides whether a released page turn should finish turning or spring back.
 */
export function shouldCommitPageTurn(
  progress: number,
  velocityX: number,
  turnSide: TurnSide,
  hasTarget: boolean
): boolean {
  'worklet';
  if (!hasTarget) return false;
  const dirVelocity = turnSide === 'right' ? -velocityX : velocityX;
  return progress >= 0.28 || (progress >= 0.05 && dirVelocity >= 450);
}

/**
 * Computes 3D center-spine flip angles, visibility handoff, and dynamic shadow
 * opacities for a 2-page spread turn.
 */
export function computeSpreadFlipGeometry(
  progress: number,
  turnSide: TurnSide
): SpreadFlipGeometry {
  'worklet';
  const p = clamp01(progress);
  const frontVisible = p < 0.5;
  const backVisible = !frontVisible;

  const frontRotateDeg =
    turnSide === 'right' ? -180 * p : 180 * p;
  const backRotateDeg =
    turnSide === 'right' ? 180 * (1 - p) : -180 * (1 - p);

  const revealedHalfShadowOpacity =
    p >= 0.55 ? 0 : 0.42 * (1 - p / 0.55);
  const coveredHalfShadowOpacity =
    p <= 0.45 ? 0 : 0.42 * ((p - 0.45) / 0.55);
  const leafShadeOpacity = 0.26 * Math.sin(p * Math.PI);

  return {
    frontRotateDeg,
    backRotateDeg,
    frontVisible,
    backVisible,
    revealedHalfShadowOpacity,
    coveredHalfShadowOpacity,
    leafShadeOpacity,
  };
}

/**
 * Computes transform & shadow geometry for single-page `'book'` (3D hinge)
 * and `'cover'` (sliding overlay reveal) modes.
 */
export function computeSinglePageTurnGeometry(
  progress: number,
  turnSide: TurnSide,
  width: number,
  mode: 'book' | 'cover',
  isForward: boolean
): SinglePageTurnGeometry {
  'worklet';
  const p = clamp01(progress);
  const isIncomingOverTop = !isForward;
  const edgeShadowOpacity =
    mode === 'cover'
      ? 0.32 * Math.sin(p * Math.PI)
      : 0.28 * Math.sin(p * Math.PI);

  if (mode === 'cover') {
    if (isForward) {
      const topTranslateX = turnSide === 'right' ? -width * p : width * p;
      return {
        topTranslateX,
        topRotateYDeg: 0,
        topOpacity: 1,
        underScale: 0.985 + 0.015 * p,
        underShadowOpacity: 0.35 * (1 - p),
        edgeShadowOpacity,
        isIncomingOverTop: false,
      };
    }

    const startX = turnSide === 'right' ? width : -width;
    const topTranslateX = startX * (1 - p);
    return {
      topTranslateX,
      topRotateYDeg: 0,
      topOpacity: 1,
      underScale: 1 - 0.015 * p,
      underShadowOpacity: 0.35 * p,
      edgeShadowOpacity,
      isIncomingOverTop: true,
    };
  }

  // mode === 'book' (3D hinge around binding edge)
  const targetAngle = turnSide === 'right' ? -92 : 92;
  if (isForward) {
    return {
      topTranslateX: 0,
      topRotateYDeg: targetAngle * p,
      topOpacity: p < 0.96 ? 1 : 0,
      underScale: 0.99 + 0.01 * p,
      underShadowOpacity: 0.42 * (1 - p),
      edgeShadowOpacity,
      isIncomingOverTop: false,
    };
  }

  return {
    topTranslateX: 0,
    topRotateYDeg: targetAngle * (1 - p),
    topOpacity: p > 0.04 ? 1 : 0,
    underScale: 1 - 0.01 * p,
    underShadowOpacity: 0.42 * p,
    edgeShadowOpacity,
    isIncomingOverTop: true,
  };
}

/**
 * Returns true when both current and target spreads can be cleanly split down
 * the center spine (each is a 2-page spread or a single wide double-page image).
 * Falls back to full-spread reveal/book turn for narrow standalone pages (e.g. cover).
 */
export function canUseDoubleSpreadFlip(
  currentSpread: ReaderSpread | null | undefined,
  targetSpread: ReaderSpread | null | undefined,
  isDoubleLayout: boolean
): boolean {
  if (!isDoubleLayout || !currentSpread || !targetSpread) {
    return false;
  }
  const currentCanSplit =
    currentSpread.displayPages.length === 2 || currentSpread.isWide;
  const targetCanSplit =
    targetSpread.displayPages.length === 2 || targetSpread.isWide;
  return currentCanSplit && targetCanSplit;
}

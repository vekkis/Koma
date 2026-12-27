import type { ReaderSpread } from '@/reader/spreadEngine';
import type { FitMode } from '@/store/settingsStore';

export type TurnSide = 'left' | 'right';

export interface RenderedBookRect {
  left: number;
  top: number;
  width: number;
  height: number;
  halfWidth: number;
}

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

export interface ConstrainedCurlFinger {
  flat: boolean;
  x: number;
  y: number;
}

export interface FingerCurlTransformState {
  flat: boolean;
  foldXAtMidY: number;
  tiltDeg: number;
  tiltRad: number;
  fxInMask: number;
  fyInMask: number;
  progress: number;
  shadowStrength: number;
}

function clampWorkletRange(val: number, min: number, max: number): number {
  'worklet';
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

/**
 * Returns a square mask dimension large enough to enclose the viewport at any
 * diagonal curl tilt angle without clipping any corner.
 */
export function computeCurlMaskDimensions(width: number, height: number): number {
  'worklet';
  return Math.ceil(Math.hypot(Math.max(1, width), Math.max(1, height))) + 64;
}

/**
 * Blends raw pointer X near the outer edge with drag-relative X deeper inside
 * the page so grabbing anywhere on the book starts curling smoothly.
 */
export function mapEffectiveCurlX(
  pointerX: number,
  startX: number,
  outerX: number,
  pageWidth: number
): number {
  'worklet';
  const edgeDist = Math.abs(startX - outerX);
  const nearEdgeBlend = clamp01(edgeDist / Math.max(1, pageWidth * 0.35));
  const relativeX = outerX + (pointerX - startX);
  return pointerX * (1 - nearEdgeBlend) + relativeX * nearEdgeBlend;
}

/**
 * Constrains fingertip position so vertical drags never pull X inward or roll
 * the whole page, while preserving natural corner-peel bend and spine limits.
 */
export function constrainCurlFinger(params: {
  fx: number;
  fy: number;
  side: TurnSide;
  anchorY: number;
  width: number;
  height: number;
  isDoubleFlip: boolean;
  hasTarget: boolean;
}): ConstrainedCurlFinger {
  'worklet';
  const { fx, fy, side, anchorY, width, height, isDoubleFlip, hasTarget } = params;
  const pageW = isDoubleFlip ? width * 0.5 : width;
  const spineX = isDoubleFlip ? pageW : side === 'right' ? 0 : pageW;
  const outerX = side === 'right' ? width : 0;
  const maxTravel = isDoubleFlip ? width : width * 2;

  const rawInward = side === 'right' ? outerX - fx : fx - outerX;
  if (rawInward <= 1.5 || width <= 0 || height <= 0) {
    return { flat: true, x: outerX, y: anchorY };
  }

  if (!hasTarget) {
    const maxPeek = pageW * 0.14;
    const clampedInward = Math.min(maxPeek, rawInward);
    const x = side === 'right' ? outerX - clampedInward : outerX + clampedInward;
    const maxDy = Math.min(height * 0.16, clampedInward * 0.3);
    const dy = clampWorkletRange((fy - anchorY) * 0.35, -maxDy, maxDy);
    return { flat: false, x, y: clampWorkletRange(anchorY + dy, 0, height) };
  }

  // Strictly clamp horizontal inward travel; vertical motion never modifies x.
  const inward = Math.min(maxTravel, rawInward);
  const x = side === 'right' ? outerX - inward : outerX + inward;

  // Soften vertical drag and add subtle corner-peel bias from initial grab height.
  const midY = height * 0.5;
  const normFromCenter = clampWorkletRange(
    (anchorY - midY) / Math.max(1, midY),
    -1,
    1
  );
  const cornerBias =
    -normFromCenter *
    Math.min(
      height * 0.14,
      inward * 0.22,
      Math.max(0, (maxTravel - inward) * 0.32)
    );
  const softenedDy = (fy - anchorY) * 0.35 + cornerBias;

  const maxDy = Math.min(
    height * 0.22,
    inward * 0.3,
    Math.max(0, (maxTravel - inward) * 0.42)
  );

  // Enforce spine radius by clamping ONLY y (never pulling x inward).
  const maxR = Math.abs(outerX - spineX);
  const dxS = x - spineX;
  const maxYFromSpine = Math.sqrt(Math.max(0, maxR * maxR - dxS * dxS));
  const limitY = Math.min(maxDy, maxYFromSpine);

  const y = clampWorkletRange(
    anchorY + clampWorkletRange(softenedDy, -limitY, limitY),
    0,
    height
  );

  return { flat: false, x, y };
}

/**
 * Computes the perpendicular-bisector crease line and back-flap placement for
 * a real-time finger-tracking curved page turn.
 */
export function computeFingerCurlTransform(params: {
  fx: number;
  fy: number;
  anchorX: number;
  anchorY: number;
  side: TurnSide;
  width: number;
  height: number;
  diag: number;
  isDoubleFlip: boolean;
}): FingerCurlTransformState {
  'worklet';
  const { fx, fy, anchorX, anchorY, side, width, height, diag, isDoubleFlip } =
    params;

  const mx = (anchorX + fx) * 0.5;
  const my = (anchorY + fy) * 0.5;
  const dx = fx - anchorX;
  const dy = fy - anchorY;
  const len = Math.hypot(dx, dy);

  const edgeX = side === 'right' ? diag : 0;

  if (len < 1.5 || width <= 0 || height <= 0) {
    return {
      flat: true,
      foldXAtMidY: anchorX,
      tiltDeg: 0,
      tiltRad: 0,
      fxInMask: edgeX,
      fyInMask: diag * 0.5,
      progress: 0,
      shadowStrength: 0,
    };
  }

  const ux = dx / len;
  const uy = dy / len;

  const tiltRad = side === 'right' ? Math.atan2(-uy, -ux) : Math.atan2(uy, ux);
  const tiltDeg = (tiltRad * 180) / Math.PI;

  const uxSafe =
    Math.abs(ux) < 0.05 ? (side === 'right' ? -0.05 : 0.05) : ux;
  const foldXAtMidY = mx - ((height * 0.5 - my) * uy) / uxSafe;

  // Map fingertip F into the rotated outer crease-mask local coordinate frame.
  const relX = fx - foldXAtMidY;
  const relY = fy - height * 0.5;
  const cosN = Math.cos(-tiltRad);
  const sinN = Math.sin(-tiltRad);
  const fxInMask = edgeX + relX * cosN - relY * sinN;
  const fyInMask = diag * 0.5 + relX * sinN + relY * cosN;

  const maxTravel = isDoubleFlip ? width : width * 2;
  const progress = clamp01(len / Math.max(1, maxTravel));
  const bendEnv = Math.sin(Math.min(1, progress * 1.15) * Math.PI);
  const ramp = progress < 0.02 ? progress / 0.02 : 1;
  const shadowStrength = Math.max(0.15, bendEnv) * ramp;

  return {
    flat: false,
    foldXAtMidY,
    tiltDeg,
    tiltRad,
    fxInMask,
    fyInMask,
    progress,
    shadowStrength,
  };
}

const DEFAULT_SINGLE_ASPECT = 0.68;
const DEFAULT_WIDE_ASPECT = 1.36;

/**
 * Computes the exact pixel rectangle where `<ZoomablePage>` renders the comic
 * or manga page(s) inside the viewport so page-curl physics always start on
 * the actual page edges rather than black pillarbox/letterbox margins.
 */
export function computeRenderedBookRect(params: {
  spread: ReaderSpread | null | undefined;
  targetSpread?: ReaderSpread | null | undefined;
  viewportWidth: number;
  viewportHeight: number;
  isDoubleLayout: boolean;
  fitMode: FitMode;
}): RenderedBookRect {
  const {
    spread,
    targetSpread,
    viewportWidth,
    viewportHeight,
    isDoubleLayout,
    fitMode,
  } = params;

  const safeW = Math.max(0, viewportWidth);
  const safeH = Math.max(0, viewportHeight);
  if (safeW <= 0 || safeH <= 0 || !spread || spread.displayPages.length === 0) {
    return {
      left: 0,
      top: 0,
      width: safeW,
      height: safeH,
      halfWidth: Math.floor(safeW / 2),
    };
  }

  const isDouble =
    isDoubleLayout &&
    spread.displayPages.length === 2;

  if (isDouble) {
    const tileW = Math.floor(safeW / 2);
    const pagesToMeasure = [...spread.displayPages];
    if (targetSpread && targetSpread.displayPages.length === 2) {
      pagesToMeasure.push(...targetSpread.displayPages);
    }

    let maxRw = 1;
    let maxRh = 1;
    for (const page of pagesToMeasure) {
      const hasDims = Boolean(
        page.width && page.height && page.width > 0 && page.height > 0
      );
      const pw = hasDims ? page.width! : DEFAULT_SINGLE_ASPECT * 1000;
      const ph = hasDims ? page.height! : 1000;
      const scale = Math.min(tileW / pw, safeH / ph);
      const rw = Math.round(pw * scale);
      const rh = Math.round(ph * scale);
      if (rw > maxRw) maxRw = rw;
      if (rh > maxRh) maxRh = rh;
    }

    const halfWidth = Math.max(1, Math.min(tileW, maxRw));
    const bookHeight = Math.max(1, Math.min(safeH, maxRh));
    const left = Math.max(0, tileW - halfWidth);
    const top = Math.max(0, Math.round((safeH - bookHeight) / 2));

    return {
      left,
      top,
      width: halfWidth * 2,
      height: bookHeight,
      halfWidth,
    };
  }

  // Single page or wide double-page image
  const page = spread.displayPages[0];
  const hasDims = Boolean(
    page.width && page.height && page.width > 0 && page.height > 0
  );
  const pw = hasDims
    ? page.width!
    : (spread.isWide ? DEFAULT_WIDE_ASPECT : DEFAULT_SINGLE_ASPECT) * 1000;
  const ph = hasDims ? page.height! : 1000;

  if (fitMode === 'width' && !spread.isWide) {
    const bookHeight = hasDims
      ? Math.max(1, Math.min(safeH, Math.round(safeW * (ph / pw))))
      : safeH;
    return {
      left: 0,
      top: Math.max(0, Math.round((safeH - bookHeight) / 2)),
      width: safeW,
      height: bookHeight,
      halfWidth: Math.floor(safeW / 2),
    };
  }

  const scale = Math.min(safeW / pw, safeH / ph);
  const bookW = Math.max(1, Math.min(safeW, Math.round(pw * scale)));
  const bookH = Math.max(1, Math.min(safeH, Math.round(ph * scale)));

  return {
    left: Math.max(0, Math.round((safeW - bookW) / 2)),
    top: Math.max(0, Math.round((safeH - bookH) / 2)),
    width: bookW,
    height: bookH,
    halfWidth: Math.floor(bookW / 2),
  };
}

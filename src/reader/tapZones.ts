export type ReaderDirection = 'LTR' | 'RTL' | 'WEBTOON';
export type TapZoneLayout = 'standard' | 'l-shaped' | 'swipe-only';
export type TapAction = 'prev' | 'next' | 'toggleHud';

export interface TapZoneInput {
  x: number;
  y: number;
  width: number;
  height: number;
  direction: ReaderDirection;
  layout: TapZoneLayout;
}

export function isLandscapeViewport(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > height && width > 0 && height > 0;
}

export function clampTapCoordinates(
  x: number,
  y: number,
  width: number,
  height: number
): { x: number; y: number } {
  const safeWidth = Math.max(0, width);
  const safeHeight = Math.max(0, height);
  return {
    x: Math.max(0, Math.min(safeWidth, x)),
    y: Math.max(0, Math.min(safeHeight, y)),
  };
}

export function tapActionToSpreadDelta(action: TapAction): -1 | 0 | 1 {
  switch (action) {
    case 'prev':
      return -1;
    case 'next':
      return 1;
    default:
      return 0;
  }
}

/**
 * Maps a tap position to a reader navigation action based on reading direction
 * and chosen tap zone preset.
 */
export function resolveTapAction(input: TapZoneInput): TapAction {
  const { x, y, width, height, direction, layout } = input;

  if (
    layout === 'swipe-only' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    width <= 0 ||
    height <= 0
  ) {
    return 'toggleHud';
  }

  const clamped = clampTapCoordinates(x, y, width, height);
  const rx = clamped.x / width;
  const ry = clamped.y / height;

  if (direction === 'WEBTOON') {
    if (layout === 'l-shaped') {
      if (ry < 0.22 && rx < 0.35) return 'prev';
      if (ry > 0.72) return 'next';
      return 'toggleHud';
    }
    if (ry < 0.25) return 'prev';
    if (ry > 0.75) return 'next';
    return 'toggleHud';
  }

  const isRtl = direction === 'RTL';

  if (layout === 'l-shaped') {
    // Top-left corner goes back (mirrored for RTL).
    const inPrevCorner = isRtl ? rx > 0.65 && ry < 0.28 : rx < 0.35 && ry < 0.28;
    if (inPrevCorner) {
      return 'prev';
    }

    // Bottom strip or forward side edge goes next.
    const inForwardEdge = isRtl ? rx < 0.28 : rx > 0.72;
    if (inForwardEdge || ry > 0.72) {
      return 'next';
    }

    return 'toggleHud';
  }

  // Standard 3-column layout: left 28% | center 44% (HUD) | right 28%
  if (rx < 0.28) {
    return isRtl ? 'next' : 'prev';
  }
  if (rx > 0.72) {
    return isRtl ? 'prev' : 'next';
  }
  return 'toggleHud';
}

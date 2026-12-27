export interface EdgeInsetsLike {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type SafeAreaOrientation = 'portrait' | 'landscape';

export interface OrientationInsetCache {
  portrait: EdgeInsetsLike | null;
  landscape: EdgeInsetsLike | null;
}

function sanitizeInset(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function cloneInsets(insets: EdgeInsetsLike): EdgeInsetsLike {
  return {
    top: sanitizeInset(insets.top),
    right: sanitizeInset(insets.right),
    bottom: sanitizeInset(insets.bottom),
    left: sanitizeInset(insets.left),
  };
}

/**
 * Returns bottom padding that guarantees at least `minPadding` and clears any
 * non-zero system navigation bar / home indicator inset by `extraOffset`.
 */
export function getBottomInsetPadding(
  insets: EdgeInsetsLike,
  minPadding: number,
  extraOffset = 8
): number {
  const bottom = sanitizeInset(insets.bottom);
  return Math.max(minPadding, bottom + extraOffset);
}

/**
 * Computes React Navigation bottom tab bar dimensions and padding so the tab
 * icons/labels sit completely above Android gesture or 3-button navigation bars
 * in portrait and clear side navigation bars / cutouts in landscape.
 */
export function getTabBarMetrics(insets: EdgeInsetsLike): {
  height: number;
  paddingBottom: number;
  paddingTop: number;
  paddingLeft: number;
  paddingRight: number;
} {
  const paddingTop = 6;
  const paddingBottom = Math.max(sanitizeInset(insets.bottom), 6);
  return {
    height: 58 + paddingBottom,
    paddingBottom,
    paddingTop,
    paddingLeft: sanitizeInset(insets.left),
    paddingRight: sanitizeInset(insets.right),
  };
}

/**
 * Computes horizontal padding that respects both the layout base padding and
 * landscape system navigation bar / display cutout insets.
 */
export function getHorizontalSafePadding(
  insets: EdgeInsetsLike,
  basePadding: number
): { paddingLeft: number; paddingRight: number } {
  return {
    paddingLeft: Math.max(basePadding, sanitizeInset(insets.left)),
    paddingRight: Math.max(basePadding, sanitizeInset(insets.right)),
  };
}

/**
 * Shrinks grid card width when landscape horizontal safe-area insets exceed
 * the base horizontal padding so multi-column grids never clip off-screen.
 */
export function getAdjustedGridCardWidth(
  cardWidth: number,
  gridColumns: number,
  baseHorizontalPadding: number,
  safeHorizontal: { paddingLeft: number; paddingRight: number }
): number {
  const cols = Math.max(1, gridColumns);
  const extraHorizontal =
    Math.max(0, safeHorizontal.paddingLeft - baseHorizontalPadding) +
    Math.max(0, safeHorizontal.paddingRight - baseHorizontalPadding);
  if (extraHorizontal <= 0) {
    return cardWidth;
  }
  return Math.max(96, cardWidth - Math.ceil(extraHorizontal / cols));
}

/**
 * Creates an orientation-keyed safe-area inset cache so portrait bottom insets
 * (e.g. Android 3-button nav bar) never leak into landscape mode.
 */
export function createOrientationInsetCache(): OrientationInsetCache {
  return {
    portrait: null,
    landscape: null,
  };
}

/**
 * Resolves effective insets for the current orientation, caching each edge
 * (`top`, `right`, `bottom`, `left`) independently per orientation when positive
 * and falling back to the cached edge of the *same* orientation when system
 * bars temporarily hide (e.g. bottom gesture bar hidden while a landscape
 * display cutout remains non-zero).
 */
export function resolveOrientationInsets(
  insets: EdgeInsetsLike,
  isLandscape: boolean,
  cache: OrientationInsetCache
): EdgeInsetsLike {
  const orientation: SafeAreaOrientation = isLandscape ? 'landscape' : 'portrait';
  const live = cloneInsets(insets);
  const cached = cache[orientation];

  if (!cached) {
    if (live.top > 0 || live.right > 0 || live.bottom > 0 || live.left > 0) {
      cache[orientation] = { ...live };
    }
    return live;
  }

  const resolved: EdgeInsetsLike = {
    top: live.top > 0 ? live.top : cached.top,
    right: live.right > 0 ? live.right : cached.right,
    bottom: live.bottom > 0 ? live.bottom : cached.bottom,
    left: live.left > 0 ? live.left : cached.left,
  };
  cache[orientation] = { ...resolved };
  return resolved;
}

export const resolveSafeAreaWithOrientationCache = resolveOrientationInsets;

import type { PageDto } from '@/api/types';
import {
  canUseDoubleSpreadFlip,
  computeCurlMaskDimensions,
  computeDragProgress,
  computeFingerCurlTransform,
  computeRenderedBookRect,
  computeSinglePageTurnGeometry,
  computeSpreadFlipGeometry,
  constrainCurlFinger,
  mapEffectiveCurlX,
  resolveDragTarget,
  shouldCommitPageTurn,
} from '@/reader/pageTurnMath';
import { buildSpreads } from '@/reader/spreadEngine';

function makePage(number: number, width = 800, height = 1200): PageDto {
  return {
    number,
    fileName: `page_${number}.jpg`,
    mediaType: 'image/jpeg',
    width,
    height,
  };
}

describe('resolveDragTarget', () => {
  test('LTR: drag right-to-left (negative dx) lifts right side forward', () => {
    expect(resolveDragTarget(-20, 'LTR', 1, 5)).toEqual({
      turnSide: 'right',
      delta: 1,
      targetIndex: 2,
      isForward: true,
    });
  });

  test('LTR: drag left-to-right (positive dx) lifts left side backward', () => {
    expect(resolveDragTarget(20, 'LTR', 2, 5)).toEqual({
      turnSide: 'left',
      delta: -1,
      targetIndex: 1,
      isForward: false,
    });
  });

  test('RTL (manga): drag left-to-right (positive dx) lifts left side forward', () => {
    expect(resolveDragTarget(20, 'RTL', 1, 5)).toEqual({
      turnSide: 'left',
      delta: 1,
      targetIndex: 2,
      isForward: true,
    });
  });

  test('RTL (manga): drag right-to-left (negative dx) lifts right side backward', () => {
    expect(resolveDragTarget(-20, 'RTL', 2, 5)).toEqual({
      turnSide: 'right',
      delta: -1,
      targetIndex: 1,
      isForward: false,
    });
  });

  test('returns null targetIndex at first and last spread boundaries', () => {
    expect(resolveDragTarget(25, 'LTR', 0, 4).targetIndex).toBeNull();
    expect(resolveDragTarget(-25, 'LTR', 3, 4).targetIndex).toBeNull();
    expect(resolveDragTarget(-25, 'RTL', 0, 4).targetIndex).toBeNull();
    expect(resolveDragTarget(25, 'RTL', 3, 4).targetIndex).toBeNull();
  });
});

describe('computeDragProgress', () => {
  test('maps drag translation along turn direction to [0, 1]', () => {
    expect(computeDragProgress(-200, 400, 'right', true)).toBeCloseTo(0.5);
    expect(computeDragProgress(-800, 400, 'right', true)).toBe(1);
    expect(computeDragProgress(100, 400, 'left', true)).toBeCloseTo(0.25);
  });

  test('clamps reverse-direction drag and zero viewport width to 0', () => {
    expect(computeDragProgress(50, 400, 'right', true)).toBe(0);
    expect(computeDragProgress(-50, 400, 'left', true)).toBe(0);
    expect(computeDragProgress(-100, 0, 'right', true)).toBe(0);
  });

  test('applies rubber-band resistance capped at 0.08 when no target exists', () => {
    const partial = computeDragProgress(-100, 400, 'right', false);
    const full = computeDragProgress(-400, 400, 'right', false);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThanOrEqual(0.08);
    expect(full).toBe(0.08);
  });
});

describe('shouldCommitPageTurn', () => {
  test('never commits without a target spread', () => {
    expect(shouldCommitPageTurn(0.9, -1500, 'right', false)).toBe(false);
    expect(shouldCommitPageTurn(0.9, 1500, 'left', false)).toBe(false);
  });

  test('commits when drag distance reaches 28% threshold', () => {
    expect(shouldCommitPageTurn(0.28, 0, 'right', true)).toBe(true);
    expect(shouldCommitPageTurn(0.27, 0, 'right', true)).toBe(false);
  });

  test('commits on fast directional flick above 450 px/s', () => {
    expect(shouldCommitPageTurn(0.1, -500, 'right', true)).toBe(true);
    expect(shouldCommitPageTurn(0.1, 500, 'left', true)).toBe(true);
    // Wrong velocity direction does not commit a short drag
    expect(shouldCommitPageTurn(0.1, 500, 'right', true)).toBe(false);
    expect(shouldCommitPageTurn(0.02, -800, 'right', true)).toBe(false);
  });
});

describe('computeSpreadFlipGeometry', () => {
  test('right-side flip rotates front 0 -> -90 and back +90 -> 0 with midpoint handoff', () => {
    const g0 = computeSpreadFlipGeometry(0, 'right');
    expect(g0.frontVisible).toBe(true);
    expect(g0.backVisible).toBe(false);
    expect(g0.frontRotateDeg).toBeCloseTo(0);
    expect(g0.revealedHalfShadowOpacity).toBeCloseTo(0.42);
    expect(g0.coveredHalfShadowOpacity).toBe(0);

    const g25 = computeSpreadFlipGeometry(0.25, 'right');
    expect(g25.frontVisible).toBe(true);
    expect(g25.frontRotateDeg).toBeCloseTo(-45);
    expect(g25.revealedHalfShadowOpacity).toBeLessThan(g0.revealedHalfShadowOpacity);
    expect(g25.leafShadeOpacity).toBeGreaterThan(0);

    const g50 = computeSpreadFlipGeometry(0.5, 'right');
    expect(g50.frontVisible).toBe(false);
    expect(g50.backVisible).toBe(true);
    expect(g50.backRotateDeg).toBeCloseTo(90);

    const g75 = computeSpreadFlipGeometry(0.75, 'right');
    expect(g75.backVisible).toBe(true);
    expect(g75.backRotateDeg).toBeCloseTo(45);
    expect(g75.coveredHalfShadowOpacity).toBeGreaterThan(0);

    const g100 = computeSpreadFlipGeometry(1, 'right');
    expect(g100.backVisible).toBe(true);
    expect(g100.backRotateDeg).toBeCloseTo(0);
    expect(g100.revealedHalfShadowOpacity).toBe(0);
    expect(g100.coveredHalfShadowOpacity).toBeCloseTo(0.42);
  });

  test('left-side flip mirrors angles symmetrically', () => {
    const g25 = computeSpreadFlipGeometry(0.25, 'left');
    expect(g25.frontVisible).toBe(true);
    expect(g25.frontRotateDeg).toBeCloseTo(45);

    const g75 = computeSpreadFlipGeometry(0.75, 'left');
    expect(g75.backVisible).toBe(true);
    expect(g75.backRotateDeg).toBeCloseTo(-45);
  });

  test('shadow opacities remain clamped within [0, 1] for out-of-range progress', () => {
    for (const p of [-0.5, 0, 0.5, 1, 1.5]) {
      const g = computeSpreadFlipGeometry(p, 'right');
      expect(g.revealedHalfShadowOpacity).toBeGreaterThanOrEqual(0);
      expect(g.revealedHalfShadowOpacity).toBeLessThanOrEqual(1);
      expect(g.coveredHalfShadowOpacity).toBeGreaterThanOrEqual(0);
      expect(g.coveredHalfShadowOpacity).toBeLessThanOrEqual(1);
      expect(g.leafShadeOpacity).toBeGreaterThanOrEqual(0);
      expect(g.leafShadeOpacity).toBeLessThanOrEqual(1);
    }
  });
});

describe('computeSinglePageTurnGeometry', () => {
  test('cover mode slides current page off on forward turn and prev page in on backward', () => {
    const fwdMid = computeSinglePageTurnGeometry(0.5, 'right', 400, 'cover', true);
    expect(fwdMid.isIncomingOverTop).toBe(false);
    expect(fwdMid.topTranslateX).toBeCloseTo(-200);
    expect(fwdMid.topRotateYDeg).toBe(0);

    const bwdStart = computeSinglePageTurnGeometry(0, 'left', 400, 'cover', false);
    const bwdEnd = computeSinglePageTurnGeometry(1, 'left', 400, 'cover', false);
    expect(bwdStart.isIncomingOverTop).toBe(true);
    expect(bwdStart.topTranslateX).toBeCloseTo(-400);
    expect(bwdEnd.topTranslateX).toBeCloseTo(0);
  });

  test('book mode hinges single page in 3D around binding edge', () => {
    const fwd = computeSinglePageTurnGeometry(0.5, 'right', 400, 'book', true);
    expect(fwd.topRotateYDeg).toBeCloseTo(-46);
    expect(fwd.topOpacity).toBe(1);
    expect(fwd.underShadowOpacity).toBeCloseTo(0.21);

    const fwdEnd = computeSinglePageTurnGeometry(1, 'right', 400, 'book', true);
    expect(fwdEnd.topOpacity).toBe(0);
    expect(fwdEnd.underScale).toBeCloseTo(1);

    const bwd = computeSinglePageTurnGeometry(0.5, 'left', 400, 'book', false);
    expect(bwd.isIncomingOverTop).toBe(true);
    expect(bwd.topRotateYDeg).toBeCloseTo(46);
  });
});

describe('canUseDoubleSpreadFlip', () => {
  test('returns true for two-page spreads and wide double images, false for narrow cover', () => {
    const pages = [
      makePage(1, 800, 1200), // narrow cover
      makePage(2, 800, 1200),
      makePage(3, 800, 1200),
      makePage(4, 1600, 1100), // wide double-page image
      makePage(5, 800, 1200),
      makePage(6, 800, 1200),
    ];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });

    // spreads: [1] (narrow), [2,3] (double), [4] (wide), [5,6] (double)
    expect(canUseDoubleSpreadFlip(spreads[0], spreads[1], true)).toBe(false);
    expect(canUseDoubleSpreadFlip(spreads[1], spreads[2], true)).toBe(true);
    expect(canUseDoubleSpreadFlip(spreads[2], spreads[3], true)).toBe(true);
    expect(canUseDoubleSpreadFlip(spreads[1], spreads[3], false)).toBe(false);
    expect(canUseDoubleSpreadFlip(spreads[1], null, true)).toBe(false);
  });
});

describe('constrainCurlFinger', () => {
  test('returns flat when dragged back past the outer edge', () => {
    expect(
      constrainCurlFinger({
        fx: 1020,
        fy: 350,
        side: 'right',
        anchorY: 350,
        width: 1000,
        height: 700,
        isDoubleFlip: true,
        hasTarget: true,
      })
    ).toEqual({ flat: true, x: 1000, y: 350 });

    expect(
      constrainCurlFinger({
        fx: -40,
        fy: 350,
        side: 'left',
        anchorY: 350,
        width: 1000,
        height: 700,
        isDoubleFlip: true,
        hasTarget: true,
      })
    ).toEqual({ flat: true, x: 0, y: 350 });
  });

  test('vertical drag never pulls x inward', () => {
    const mid = constrainCurlFinger({
      fx: 820,
      fy: 350,
      side: 'right',
      anchorY: 350,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: true,
    });
    const wayUp = constrainCurlFinger({
      fx: 820,
      fy: 10,
      side: 'right',
      anchorY: 350,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: true,
    });
    const wayDown = constrainCurlFinger({
      fx: 820,
      fy: 690,
      side: 'right',
      anchorY: 350,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: true,
    });

    expect(mid.flat).toBe(false);
    expect(wayUp.x).toBe(mid.x);
    expect(wayDown.x).toBe(mid.x);
    expect(wayUp.y).toBeLessThan(mid.y);
    expect(wayDown.y).toBeGreaterThan(mid.y);
  });

  test('boundary peek caps pull to <= 14% of page width', () => {
    const res = constrainCurlFinger({
      fx: 200,
      fy: 350,
      side: 'right',
      anchorY: 350,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: false,
    });
    expect(res.flat).toBe(false);
    expect(1000 - res.x).toBeLessThanOrEqual(500 * 0.14 + 0.001);
  });

  test('corner bias peels top and bottom grabs in opposite directions', () => {
    const topGrab = constrainCurlFinger({
      fx: 700,
      fy: 80,
      side: 'right',
      anchorY: 80,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: true,
    });
    const botGrab = constrainCurlFinger({
      fx: 700,
      fy: 620,
      side: 'right',
      anchorY: 620,
      width: 1000,
      height: 700,
      isDoubleFlip: true,
      hasTarget: true,
    });

    // Top grab bends downward slightly; bottom grab bends upward slightly
    expect(topGrab.y - 80).toBeGreaterThan(0);
    expect(botGrab.y - 620).toBeLessThan(0);
  });
});

describe('computeFingerCurlTransform', () => {
  test('pure horizontal midpoint pull produces flat 0 deg crease at midpoint', () => {
    const diag = computeCurlMaskDimensions(1000, 700);
    const t = computeFingerCurlTransform({
      fx: 500,
      fy: 350,
      anchorX: 1000,
      anchorY: 350,
      side: 'right',
      width: 1000,
      height: 700,
      diag,
      isDoubleFlip: true,
    });
    expect(t.flat).toBe(false);
    expect(t.foldXAtMidY).toBeCloseTo(750);
    expect(t.tiltDeg).toBeCloseTo(0);
    expect(t.progress).toBeCloseTo(0.5);
    expect(t.shadowStrength).toBeGreaterThan(0);
  });

  test('diagonal pull tilts crease symmetrically for right and left sides', () => {
    const diag = computeCurlMaskDimensions(1000, 700);
    const rightUp = computeFingerCurlTransform({
      fx: 600,
      fy: 280,
      anchorX: 1000,
      anchorY: 350,
      side: 'right',
      width: 1000,
      height: 700,
      diag,
      isDoubleFlip: true,
    });
    const rightDown = computeFingerCurlTransform({
      fx: 600,
      fy: 420,
      anchorX: 1000,
      anchorY: 350,
      side: 'right',
      width: 1000,
      height: 700,
      diag,
      isDoubleFlip: true,
    });
    expect(rightUp.tiltDeg).toBeCloseTo(-rightDown.tiltDeg);
    expect(Math.abs(rightUp.tiltDeg)).toBeGreaterThan(5);
    expect(Math.abs(rightUp.tiltDeg)).toBeLessThan(25);
  });

  test('completed double-page curl lands cleanly at spine with 0 deg tilt', () => {
    const diag = computeCurlMaskDimensions(1000, 700);
    const done = computeFingerCurlTransform({
      fx: 0,
      fy: 350,
      anchorX: 1000,
      anchorY: 350,
      side: 'right',
      width: 1000,
      height: 700,
      diag,
      isDoubleFlip: true,
    });
    expect(done.foldXAtMidY).toBeCloseTo(500);
    expect(done.tiltDeg).toBeCloseTo(0);
    expect(done.progress).toBeCloseTo(1);
  });

  test('mapEffectiveCurlX blends near-edge raw X with interior drag-relative X', () => {
    expect(mapEffectiveCurlX(900, 998, 1000, 500)).toBeCloseTo(900, 0);
    expect(mapEffectiveCurlX(400, 500, 1000, 500)).toBeCloseTo(900);
  });
});

describe('computeRenderedBookRect', () => {
  test('excludes black pillarbox bars on wide 20:9 landscape phone with 2 manga pages', () => {
    const pages = [makePage(2, 800, 1200), makePage(3, 800, 1200)];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: false,
      direction: 'RTL',
    });
    const rect = computeRenderedBookRect({
      spread: spreads[0],
      viewportWidth: 915,
      viewportHeight: 412,
      isDoubleLayout: true,
      fitMode: 'contain',
    });
    const expectedHalf = Math.round(412 * (800 / 1200));
    expect(rect.halfWidth).toBe(expectedHalf);
    expect(rect.width).toBe(expectedHalf * 2);
    expect(rect.height).toBe(412);
    expect(rect.left).toBe(Math.floor(915 / 2) - expectedHalf);
    expect(rect.left).toBeGreaterThan(100);
    expect(rect.top).toBe(0);
  });

  test('excludes black letterbox bars on portrait phone with single page (contain)', () => {
    const spreads = buildSpreads([makePage(1, 800, 1200)], {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });
    const rect = computeRenderedBookRect({
      spread: spreads[0],
      viewportWidth: 412,
      viewportHeight: 915,
      isDoubleLayout: false,
      fitMode: 'contain',
    });
    expect(rect.left).toBe(0);
    expect(rect.width).toBe(412);
    expect(rect.height).toBe(Math.round(412 * (1200 / 800)));
    expect(rect.top).toBeGreaterThan(100);
  });

  test('handles wide double-page spread and missing dimensions gracefully', () => {
    const wide = buildSpreads([makePage(4, 1600, 1100)], {
      mode: 'double',
      separateCover: false,
      direction: 'LTR',
    });
    const wideRect = computeRenderedBookRect({
      spread: wide[0],
      viewportWidth: 915,
      viewportHeight: 412,
      isDoubleLayout: true,
      fitMode: 'contain',
    });
    expect(wideRect.width).toBe(Math.round(412 * (1600 / 1100)));
    expect(wideRect.left).toBeGreaterThan(0);

    const noDimsSpread = buildSpreads(
      [{ number: 1, fileName: 'p1.jpg', mediaType: 'image/jpeg', width: 0, height: 0 }],
      { mode: 'single', separateCover: true, direction: 'LTR' }
    );
    const fallbackRect = computeRenderedBookRect({
      spread: noDimsSpread[0],
      viewportWidth: 915,
      viewportHeight: 412,
      isDoubleLayout: false,
      fitMode: 'contain',
    });
    expect(fallbackRect.width).toBeLessThan(915);
    expect(fallbackRect.left).toBeGreaterThan(0);
  });
});

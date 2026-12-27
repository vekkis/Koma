import {
  clampTapCoordinates,
  isLandscapeViewport,
  resolveTapAction,
  tapActionToSpreadDelta,
} from '@/reader/tapZones';

describe('tapZones', () => {
  const base = { width: 1000, height: 1500 };

  test('standard LTR maps left=prev, center=toggleHud, right=next', () => {
    expect(resolveTapAction({ ...base, x: 100, y: 750, direction: 'LTR', layout: 'standard' })).toBe('prev');
    expect(resolveTapAction({ ...base, x: 500, y: 750, direction: 'LTR', layout: 'standard' })).toBe('toggleHud');
    expect(resolveTapAction({ ...base, x: 900, y: 750, direction: 'LTR', layout: 'standard' })).toBe('next');
  });

  test('standard RTL inverts left and right zones for manga', () => {
    expect(resolveTapAction({ ...base, x: 100, y: 750, direction: 'RTL', layout: 'standard' })).toBe('next');
    expect(resolveTapAction({ ...base, x: 500, y: 750, direction: 'RTL', layout: 'standard' })).toBe('toggleHud');
    expect(resolveTapAction({ ...base, x: 900, y: 750, direction: 'RTL', layout: 'standard' })).toBe('prev');
  });

  test('webtoon uses vertical top=prev, middle=toggleHud, bottom=next', () => {
    expect(resolveTapAction({ ...base, x: 500, y: 150, direction: 'WEBTOON', layout: 'standard' })).toBe('prev');
    expect(resolveTapAction({ ...base, x: 500, y: 750, direction: 'WEBTOON', layout: 'standard' })).toBe('toggleHud');
    expect(resolveTapAction({ ...base, x: 500, y: 1350, direction: 'WEBTOON', layout: 'standard' })).toBe('next');
  });

  test('swipe-only always toggles HUD', () => {
    expect(resolveTapAction({ ...base, x: 50, y: 750, direction: 'LTR', layout: 'swipe-only' })).toBe('toggleHud');
    expect(resolveTapAction({ ...base, x: 950, y: 750, direction: 'RTL', layout: 'swipe-only' })).toBe('toggleHud');
  });

  test('l-shaped layout puts forward on bottom and forward edge, prev in top corner', () => {
    expect(resolveTapAction({ ...base, x: 150, y: 150, direction: 'LTR', layout: 'l-shaped' })).toBe('prev');
    expect(resolveTapAction({ ...base, x: 200, y: 1300, direction: 'LTR', layout: 'l-shaped' })).toBe('next');
    expect(resolveTapAction({ ...base, x: 850, y: 600, direction: 'LTR', layout: 'l-shaped' })).toBe('next');
    expect(resolveTapAction({ ...base, x: 500, y: 600, direction: 'LTR', layout: 'l-shaped' })).toBe('toggleHud');

    // Mirrored for RTL
    expect(resolveTapAction({ ...base, x: 850, y: 150, direction: 'RTL', layout: 'l-shaped' })).toBe('prev');
    expect(resolveTapAction({ ...base, x: 150, y: 600, direction: 'RTL', layout: 'l-shaped' })).toBe('next');
  });

  describe('landscape viewports', () => {
    const landscapeViewports = [
      { name: 'phone 800x400', width: 800, height: 400 },
      { name: 'phone 920x420', width: 920, height: 420 },
      { name: 'tablet 1200x800', width: 1200, height: 800 },
    ];

    test.each(landscapeViewports)(
      'standard LTR and RTL side tap zones scale cleanly on $name',
      ({ width, height }) => {
        const leftX = Math.round(width * 0.12);
        const midX = Math.round(width * 0.5);
        const rightX = Math.round(width * 0.88);
        const midY = Math.round(height * 0.5);

        expect(
          resolveTapAction({ width, height, x: leftX, y: midY, direction: 'LTR', layout: 'standard' })
        ).toBe('prev');
        expect(
          resolveTapAction({ width, height, x: midX, y: midY, direction: 'LTR', layout: 'standard' })
        ).toBe('toggleHud');
        expect(
          resolveTapAction({ width, height, x: rightX, y: midY, direction: 'LTR', layout: 'standard' })
        ).toBe('next');

        expect(
          resolveTapAction({ width, height, x: leftX, y: midY, direction: 'RTL', layout: 'standard' })
        ).toBe('next');
        expect(
          resolveTapAction({ width, height, x: midX, y: midY, direction: 'RTL', layout: 'standard' })
        ).toBe('toggleHud');
        expect(
          resolveTapAction({ width, height, x: rightX, y: midY, direction: 'RTL', layout: 'standard' })
        ).toBe('prev');
      }
    );

    test.each(landscapeViewports)(
      'l-shaped, WEBTOON, and swipe-only resolve cleanly on $name',
      ({ width, height }) => {
        // l-shaped LTR
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.15),
            y: Math.round(height * 0.15),
            direction: 'LTR',
            layout: 'l-shaped',
          })
        ).toBe('prev');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.85),
            y: Math.round(height * 0.5),
            direction: 'LTR',
            layout: 'l-shaped',
          })
        ).toBe('next');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.5),
            y: Math.round(height * 0.85),
            direction: 'LTR',
            layout: 'l-shaped',
          })
        ).toBe('next');

        // l-shaped RTL
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.85),
            y: Math.round(height * 0.15),
            direction: 'RTL',
            layout: 'l-shaped',
          })
        ).toBe('prev');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.15),
            y: Math.round(height * 0.5),
            direction: 'RTL',
            layout: 'l-shaped',
          })
        ).toBe('next');

        // WEBTOON
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.5),
            y: Math.round(height * 0.15),
            direction: 'WEBTOON',
            layout: 'standard',
          })
        ).toBe('prev');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.5),
            y: Math.round(height * 0.5),
            direction: 'WEBTOON',
            layout: 'standard',
          })
        ).toBe('toggleHud');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.5),
            y: Math.round(height * 0.85),
            direction: 'WEBTOON',
            layout: 'standard',
          })
        ).toBe('next');

        // swipe-only
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.1),
            y: Math.round(height * 0.5),
            direction: 'LTR',
            layout: 'swipe-only',
          })
        ).toBe('toggleHud');
        expect(
          resolveTapAction({
            width,
            height,
            x: Math.round(width * 0.9),
            y: Math.round(height * 0.5),
            direction: 'RTL',
            layout: 'swipe-only',
          })
        ).toBe('toggleHud');
      }
    );

    test('edge subpixel coordinates clamp cleanly inside landscape viewport', () => {
      expect(clampTapCoordinates(-4, 200, 920, 420)).toEqual({ x: 0, y: 200 });
      expect(clampTapCoordinates(925, 450, 920, 420)).toEqual({ x: 920, y: 420 });
      expect(
        resolveTapAction({
          width: 920,
          height: 420,
          x: -2,
          y: 210,
          direction: 'LTR',
          layout: 'standard',
        })
      ).toBe('prev');
      expect(
        resolveTapAction({
          width: 920,
          height: 420,
          x: 924,
          y: 210,
          direction: 'LTR',
          layout: 'standard',
        })
      ).toBe('next');
      expect(isLandscapeViewport(920, 420)).toBe(true);
      expect(isLandscapeViewport(420, 920)).toBe(false);
      expect(tapActionToSpreadDelta('prev')).toBe(-1);
      expect(tapActionToSpreadDelta('next')).toBe(1);
      expect(tapActionToSpreadDelta('toggleHud')).toBe(0);
    });
  });
});

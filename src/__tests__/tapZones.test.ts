import { resolveTapAction } from '@/reader/tapZones';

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
});

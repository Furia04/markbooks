import { describe, expect, it } from 'vitest';
import {
  calculateSpreadOffsetPx,
  calculateTotalSpreads,
  clampSpreadIndex,
  findSpreadForElementOffset,
} from '../reader/paginator';

describe('paginator math', () => {
  it('calculates total spreads accurately with column gap', () => {
    // Viewport 1000px, gap 64px => stride = 1064px
    expect(calculateTotalSpreads(1000, 1000, 64)).toBe(1);
    expect(calculateTotalSpreads(2064, 1000, 64)).toBe(2);
    expect(calculateTotalSpreads(2128, 1000, 64)).toBe(2);
    expect(calculateTotalSpreads(2132, 1000, 64)).toBe(3);
  });

  it('handles zero or negative viewport width safely', () => {
    expect(calculateTotalSpreads(1200, 0, 40)).toBe(1);
    expect(calculateTotalSpreads(0, 800, 40)).toBe(1);
  });

  it('clamps spread index within [0, totalSpreads - 1]', () => {
    expect(clampSpreadIndex(-3, 5)).toBe(0);
    expect(clampSpreadIndex(2.4, 5)).toBe(2);
    expect(clampSpreadIndex(9, 5)).toBe(4);
    expect(clampSpreadIndex(1, 1)).toBe(0);
  });

  it('calculates horizontal translate offset per spread', () => {
    expect(calculateSpreadOffsetPx(0, 960, 48)).toBe(0);
    expect(calculateSpreadOffsetPx(1, 960, 48)).toBe(1008);
    expect(calculateSpreadOffsetPx(3, 960, 48)).toBe(3024);
  });

  it('maps element offsetLeft to the right spread index', () => {
    // stride = 900 + 60 = 960
    expect(findSpreadForElementOffset(0, 900, 60, 4)).toBe(0);
    expect(findSpreadForElementOffset(450, 900, 60, 4)).toBe(0);
    expect(findSpreadForElementOffset(960, 900, 60, 4)).toBe(1);
    expect(findSpreadForElementOffset(1950, 900, 60, 4)).toBe(2);
    expect(findSpreadForElementOffset(9999, 900, 60, 4)).toBe(3);
  });
});

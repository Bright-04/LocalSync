import { describe, expect, it } from 'vitest';
import { itemCentre, keepSelected, layoutFor } from '../src/menu/layout.ts';

const SIZES = [
  [375, 720],
  [780, 360],
  [1440, 820],
  [320, 420],
  [768, 1000],
  [2200, 900],
  [320, 256],
] as const;

describe('layoutFor', () => {
  it('keeps the approved sizes on a laptop and a phone', () => {
    const laptop = layoutFor(1440, 820);
    expect(laptop.title).toBeCloseTo(21.8, 0);
    expect(laptop.icon).toBeCloseTo(68.6, 0);
    const phone = layoutFor(375, 720);
    expect(phone.title).toBe(17);
    expect(phone.icon).toBe(46);
  });

  it.each(SIZES)('has room for the selected item and tall enough rows at %i x %i', (w, h) => {
    const layout = layoutFor(w, h);
    expect(layout.rowHeight).toBeGreaterThanOrEqual(44);
    expect(layout.first).toBeGreaterThanOrEqual(layout.rowHeight);
    expect(layout.row).toBeGreaterThanOrEqual(layout.rowHeight);
    // The selected item sits below the bar, and all of it is on screen.
    const centre = itemCentre(0, layout);
    expect(centre - layout.rowHeight / 2).toBeGreaterThan(layout.y + layout.icon / 2);
    expect(centre + layout.rowHeight / 2).toBeLessThan(h);
  });
});

describe('itemCentre', () => {
  it('moves without jumps past the bar', () => {
    const layout = layoutFor(1440, 820);
    for (const at of [-2, -1, 0, 1, 2]) {
      expect(itemCentre(at - 1e-6, layout)).toBeCloseTo(itemCentre(at + 1e-6, layout), 2);
    }
    expect(itemCentre(-1, layout)).toBeLessThan(layout.y);
  });
});

describe('keepSelected', () => {
  it('follows an item when others are added above it', () => {
    expect(keepSelected(['new', 'a', 'b'], 'b', 1)).toBe(2);
  });

  it('takes the nearest place when the item is gone', () => {
    expect(keepSelected(['a', 'b'], 'c', 2)).toBe(1);
    expect(keepSelected(['a', 'b', 'd'], 'c', 1)).toBe(1);
    expect(keepSelected([], 'c', 3)).toBe(0);
    expect(keepSelected(['a'], undefined, 0)).toBe(0);
  });
});

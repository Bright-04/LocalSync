/** Sizes and positions of the menu, in CSS pixels. Pure, so that it can be tested. */
export interface Layout {
  width: number;
  height: number;
  /** Where the selected category sits. The menu moves, this point does not. */
  x: number;
  y: number;
  /** From the category bar down to the selected item. */
  gap: number;
  /** Between two categories. */
  pitch: number;
  /** From the selected item to the next one, and between the ones after it. */
  first: number;
  row: number;
  /** From the category bar up to the item before the selected one. */
  above: number;
  icon: number;
  tile: number;
  title: number;
  detail: number;
  label: number;
  space: number;
  rowHeight: number;
  rowWidth: number;
}

const clamp = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

export function layoutFor(width: number, height: number): Layout {
  const wide = width / height > 1.15;
  const scale = wide
    ? clamp(0.58, Math.min(width / 960, height / 544) * 0.52, 0.9)
    : clamp(0.8, Math.min(width / 375, height / 640), 1.25);
  const base = wide
    ? {
        x: Math.max(width * 0.226, 56),
        y: height * 0.26,
        gap: 130 * scale,
        pitch: 165 * scale,
        first: 116 * scale,
        row: Math.max(50, 90 * scale),
        above: 112 * scale,
        tile: 60 * scale,
        icon: 88 * scale,
        title: Math.max(16, 28 * scale),
        detail: Math.max(13, 19 * scale),
        label: Math.max(13, 19 * scale),
        space: 28 * scale,
      }
    : {
        x: Math.max(56, width * 0.16),
        y: Math.max(84, height * 0.2),
        gap: 86 * scale,
        pitch: Math.max(58, 72 * scale),
        first: 70 * scale,
        row: Math.max(50, 56 * scale),
        above: 70 * scale,
        tile: 36 * scale,
        icon: 46 * scale,
        title: Math.max(16, 17 * scale),
        detail: 13 * Math.max(1, scale),
        label: 13 * Math.max(1, scale),
        space: 16 * scale,
      };
  const rowHeight = Math.max(44, base.tile, base.title * 1.3 + base.detail * 1.35 + 10);
  return {
    ...base,
    width,
    height,
    gap: Math.max(base.gap, base.icon / 2 + base.label * 1.4 + base.tile * 0.62),
    first: Math.max(base.first, rowHeight),
    row: Math.max(base.row, rowHeight),
    rowHeight,
    rowWidth: width - base.x + base.tile / 2 - 10,
  };
}

/** Centre of an item, `offset` places after the selected one. Fractions are between places. */
export function itemCentre(offset: number, { y, gap, above, first, row }: Layout): number {
  const selected = y + gap;
  if (offset >= 1) return selected + first + (offset - 1) * row;
  if (offset >= 0) return selected + offset * first;
  if (offset > -1) return selected + (gap + above) * offset;
  return y - above + (offset + 1) * row;
}

/** Where the selected item is now, or the nearest place when it is gone. */
export function keepSelected(
  ids: readonly string[],
  wanted: string | undefined,
  before: number,
): number {
  const index = wanted === undefined ? -1 : ids.indexOf(wanted);
  return index >= 0 ? index : clamp(0, before, Math.max(0, ids.length - 1));
}

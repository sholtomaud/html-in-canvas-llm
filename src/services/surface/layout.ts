import type { Length } from './scene.ts';

export interface Viewport {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolveLength(length: Length, total: number): number {
  if (typeof length === 'number') return length;
  const value = parseFloat(length);
  if (!Number.isFinite(value)) return 0;
  return length.trim().endsWith('%') ? (value / 100) * total : value;
}

export function resolveRect(
  box: { x: Length; y: Length; w: Length; h: Length },
  viewport: Viewport
): Rect {
  return {
    x: resolveLength(box.x, viewport.width),
    y: resolveLength(box.y, viewport.height),
    width: resolveLength(box.w, viewport.width),
    height: resolveLength(box.h, viewport.height),
  };
}

export type Arrangement = 'grid' | 'columns' | 'rows' | 'focus';

interface ArrangeOptions {
  gap?: number;
  /** Space to leave free at the top and right (e.g. for the chat). */
  top?: number;
  right?: number;
}

type Box = { x: number; y: number; w: number; h: number };

/** Computes pixel rects that tile the free area of the viewport. */
export function arrange(
  ids: string[],
  arrangement: Arrangement,
  viewport: Viewport,
  { gap = 16, top = 0, right = 0 }: ArrangeOptions = {}
): Record<string, Box> {
  const area = {
    x: 0,
    y: top,
    w: viewport.width - right,
    h: viewport.height - top,
  };
  const out: Record<string, Box> = {};
  const n = ids.length;
  if (!n) return out;

  const cells = (cols: number, rows: number, region = area) => {
    const w = (region.w - gap * (cols + 1)) / cols;
    const h = (region.h - gap * (rows + 1)) / rows;
    return (i: number): Box => ({
      x: region.x + gap + (i % cols) * (w + gap),
      y: region.y + gap + Math.floor(i / cols) * (h + gap),
      w,
      h,
    });
  };

  if (arrangement === 'columns')
    ids.forEach((id, i) => (out[id] = cells(n, 1)(i)));
  else if (arrangement === 'rows')
    ids.forEach((id, i) => (out[id] = cells(1, n)(i)));
  else if (arrangement === 'focus' && n > 1) {
    const mainW = Math.round(area.w * 0.7);
    out[ids[0]] = cells(1, 1, { ...area, w: mainW })(0);
    const side = cells(1, n - 1, {
      ...area,
      x: area.x + mainW,
      w: area.w - mainW,
    });
    ids.slice(1).forEach((id, i) => (out[id] = side(i)));
  } else {
    // As square as possible; a spare row stays empty.
    const c = Math.min(n, Math.ceil(Math.sqrt(n)));
    const grid = cells(c, Math.ceil(n / c));
    ids.forEach((id, i) => (out[id] = grid(i)));
  }
  return out;
}

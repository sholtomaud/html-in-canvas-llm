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

/** The part of the viewport the chat leaves free, in the tools' x/y/w/h form. */
export function freeArea(
  viewport: Viewport,
  { top = 0, right = 0 }: { top?: number; right?: number }
): Box {
  return {
    x: 0,
    y: top,
    w: Math.max(0, viewport.width - right),
    h: Math.max(0, viewport.height - top),
  };
}

/** How far a panel's content exceeds its box, in CSS pixels (0 if it fits). */
export interface Overflow {
  overflowX: number;
  overflowY: number;
}

// Overlaps, edges and overflow smaller than this are rounding or borders.
const SLACK = 4;

/**
 * Plain-language problems with one panel's place on the page, for the model,
 * which cannot see the result: it overlaps other panels, reaches under the
 * chat or off the viewport, or its content does not fit. Empty when fine.
 */
export function layoutWarnings(
  id: string,
  rects: Record<string, Rect>,
  viewport: Viewport,
  reserved: { top?: number; right?: number },
  overflow?: Overflow
): string[] {
  const r = rects[id];
  if (!r) return [];
  const round = Math.round;
  const warnings: string[] = [];
  const free = freeArea(viewport, reserved);

  for (const [other, o] of Object.entries(rects)) {
    if (other === id) continue;
    const w = Math.min(r.x + r.width, o.x + o.width) - Math.max(r.x, o.x);
    const h = Math.min(r.y + r.height, o.y + o.height) - Math.max(r.y, o.y);
    if (w > SLACK && h > SLACK)
      warnings.push(
        `It overlaps panel "${other}" by ${round(w)}×${round(h)}px, so one covers the other. Move or resize one of them unless the layering is intended.`
      );
  }

  // A panel wholly beyond the first screen is placed there on purpose: the
  // surface is an infinite canvas and the camera can move to it.
  const beyond =
    r.x >= viewport.width ||
    r.y >= viewport.height ||
    r.x + r.width <= 0 ||
    r.y + r.height <= 0;

  const chatLeft = free.x + free.w;
  if (beyond) {
    // No edge warnings.
  } else if (reserved.right && r.x + r.width > chatLeft + SLACK)
    warnings.push(
      `It reaches ${round(r.x + r.width - chatLeft)}px under the chat, which covers x >= ${round(chatLeft)}. Keep x + w <= ${round(chatLeft)}.`
    );
  else if (r.x + r.width > viewport.width + SLACK)
    warnings.push(
      `Its right edge is ${round(r.x + r.width - viewport.width)}px past the viewport (width ${viewport.width}).`
    );
  if (!beyond && r.y + r.height > viewport.height + SLACK)
    warnings.push(
      `Its bottom edge is ${round(r.y + r.height - viewport.height)}px below the viewport (height ${viewport.height}). Keep y + h <= ${viewport.height}.`
    );
  if (!beyond && (r.x < -SLACK || r.y < free.y - SLACK))
    warnings.push(
      `It starts outside the visible area (x ${round(r.x)}, y ${round(r.y)}).`
    );

  if (overflow && overflow.overflowY > SLACK)
    warnings.push(
      `Its content is ${round(overflow.overflowY)}px taller than the panel and is cut off. Use an h of at least ${round(r.height + overflow.overflowY)}, or shorten the content or its font sizes.`
    );
  if (overflow && overflow.overflowX > SLACK)
    warnings.push(
      `Its content is ${round(overflow.overflowX)}px wider than the panel and is cut off. Use a w of at least ${round(r.width + overflow.overflowX)}, or let the content wrap.`
    );
  return warnings;
}

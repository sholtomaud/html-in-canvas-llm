// The camera turns the surface into an infinite canvas: panels, layers and
// the grid live in world coordinates, and the camera says which part of the
// world the viewport shows and how large. At the identity camera a world
// pixel is a CSS pixel, so everything the model already knows still holds.
import type { Rect, Viewport } from './layout.ts';
import type { Point } from './scene.ts';

export interface Camera {
  /** World x at the left edge of the viewport. */
  x: number;
  /** World y at the top edge of the viewport. */
  y: number;
  /** Screen pixels per world pixel. */
  zoom: number;
}

export const IDENTITY: Camera = Object.freeze({ x: 0, y: 0, zoom: 1 });
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function worldToScreen(camera: Camera, [x, y]: Point): Point {
  return [(x - camera.x) * camera.zoom, (y - camera.y) * camera.zoom];
}

export function screenToWorld(camera: Camera, [x, y]: Point): Point {
  return [x / camera.zoom + camera.x, y / camera.zoom + camera.y];
}

/** Multiplies the zoom by `factor`, keeping the world point under `screen` still. */
export function zoomAt(camera: Camera, screen: Point, factor: number): Camera {
  const zoom = clampZoom(camera.zoom * factor);
  const [wx, wy] = screenToWorld(camera, screen);
  return { x: wx - screen[0] / zoom, y: wy - screen[1] / zoom, zoom };
}

/** The world rect the viewport currently shows. */
export function visibleWorld(camera: Camera, viewport: Viewport): Rect {
  return {
    x: camera.x,
    y: camera.y,
    width: viewport.width / camera.zoom,
    height: viewport.height / camera.zoom,
  };
}

export function boundsOf(rects: Rect[]): Rect | undefined {
  if (!rects.length) return undefined;
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export interface FitOptions {
  /** Screen pixels covered by the chat at the right and top. */
  right?: number;
  top?: number;
  /** Screen pixels of margin around the rect. Default 32. */
  padding?: number;
  maxZoom?: number;
}

/** The camera that shows `rect` as large as fits in the free area, centred. */
export function fitCamera(
  rect: Rect,
  viewport: Viewport,
  { right = 0, top = 0, padding = 32, maxZoom = MAX_ZOOM }: FitOptions = {}
): Camera {
  const freeW = Math.max(1, viewport.width - right - 2 * padding);
  const freeH = Math.max(1, viewport.height - top - 2 * padding);
  const zoom = clampZoom(
    Math.min(
      maxZoom,
      freeW / Math.max(1, rect.width),
      freeH / Math.max(1, rect.height)
    )
  );
  // Centre of the free area, in screen pixels.
  const cx = (viewport.width - right) / 2;
  const cy = top + (viewport.height - top) / 2;
  return {
    x: rect.x + rect.width / 2 - cx / zoom,
    y: rect.y + rect.height / 2 - cy / zoom,
    zoom,
  };
}

/** Interpolates two cameras; zoom moves geometrically so it feels even. */
export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  if (t <= 0) return { ...a };
  if (t >= 1) return { ...b };
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    zoom: a.zoom * Math.pow(b.zoom / a.zoom, t),
  };
}

/** Ease in and out (smoothstep). */
export function ease(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

export function sameCamera(a: Camera, b: Camera): boolean {
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom;
}

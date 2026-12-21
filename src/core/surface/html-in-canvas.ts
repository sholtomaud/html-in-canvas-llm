// Feature detection for HTML-in-Canvas (WICG), an origin trial in Chromium:
// https://github.com/WICG/html-in-canvas
//
// The API changed in Chrome 155: the canvas's `layoutsubtree` attribute
// became `content="drawable"`, drawn descendants need a `drawable` attribute,
// and drawElementImage() stopped returning a transform because the browser
// now keeps hit-testing in sync itself. Both shapes are supported here.

export type RenderMode = 'html-in-canvas' | 'dom-fallback';

interface ElementDrawingContext extends CanvasRenderingContext2D {
  drawElementImage(
    element: Element,
    dx: number,
    dy: number,
    dwidth: number,
    dheight: number
  ): DOMMatrix | undefined;
}

export interface DrawableCanvas extends HTMLCanvasElement {
  requestPaint?(): void;
}

export function supportsHtmlInCanvas(): boolean {
  return (
    typeof CanvasRenderingContext2D !== 'undefined' &&
    'drawElementImage' in CanvasRenderingContext2D.prototype
  );
}

/** Opts a canvas's children into layout so they can be drawn into it. */
export function makeDrawable(canvas: HTMLCanvasElement): void {
  canvas.setAttribute('content', 'drawable'); // Chrome 155+
  canvas.setAttribute('layoutsubtree', ''); // earlier builds
}

export function markDrawable(element: Element): void {
  element.setAttribute('drawable', '');
}

/**
 * Draws an element into the canvas at (x, y), width by height, under the
 * current transform. The size is required: without it the element is drawn
 * at its default size in canvas grid pixels, which on a screen with a
 * devicePixelRatio of 2 is twice its CSS size once the context is scaled to
 * CSS pixels. Older builds return the transform that makes the element's hit-testing
 * match where it was drawn; apply it so clicks and selection line up.
 */
export function drawElement(
  ctx: CanvasRenderingContext2D,
  element: HTMLElement,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const transform = (ctx as ElementDrawingContext).drawElementImage(
    element,
    x,
    y,
    width,
    height
  );
  if (transform && typeof transform === 'object' && 'is2D' in transform) {
    element.style.transform = transform.toString();
  }
}

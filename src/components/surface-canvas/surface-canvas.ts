import { BaseComponent } from '../../core/base-component.ts';
import { layout, renderMode, scene, view } from '../../core/app.ts';
import { attachCameraControls } from '../../core/surface/camera-controls.ts';
import {
  compositeFor,
  drawBackground,
  drawChart,
  drawDiagram,
  drawShapes,
} from '../../core/surface/draw.ts';
import { ShaderPass } from '../../core/surface/shader-pass.ts';
import { drawPanelWireframe } from '../../core/surface/wireframe.ts';
import type { Snapshot } from '../../services/surface/canvas-tools.ts';
import {
  IDENTITY,
  boundsOf,
  ease,
  fitCamera,
  lerpCamera,
  zoomAt,
  type Camera,
} from '../../services/surface/camera.ts';
import { clipGeometry, cssClipPath } from '../../services/surface/clip.ts';
import { SHADERS, isShader } from '../../services/surface/shaders.ts';
import {
  drawElement,
  makeDrawable,
  markDrawable,
  type DrawableCanvas,
  type RenderMode,
} from '../../core/surface/html-in-canvas.ts';
import { sanitizeHtml } from '../../core/surface/sanitize.ts';
import { resolveRect, type Rect } from '../../services/surface/layout.ts';
import { renderMarkdown } from '../../services/surface/markdown.ts';
import type {
  Layer,
  Panel,
  SceneChange,
  SceneState,
} from '../../services/surface/scene.ts';
import template from './surface-canvas.html?raw';
import style from './surface-canvas.css?raw';

/** Panels and z-stacked layers, in the order they are drawn. */
function stack(state: SceneState): (Panel | Layer)[] {
  const layers = state.layers.filter((l) => l.z !== undefined);
  return [...state.panels, ...layers].sort(
    (a, b) => a.z! - b.z! || Number('shapes' in a) - Number('shapes' in b)
  );
}

/** Larger panels (in device pixels) are drawn without their shader. */
const MAX_SHADER_SIZE = 4096;

const SHADOW_BASE = `<style>:host{display:block;color:inherit;font:inherit}*{box-sizing:border-box}img,svg,video{max-width:100%}</style>`;

/**
 * The full-viewport surface. With HTML-in-Canvas, panels are children of one
 * canvas and the canvas draws them (with rotation, scale, opacity and blur)
 * between its native layers; the browser keeps clicks and text selection in
 * sync with where they were drawn. Without it, the same panel elements are
 * positioned over the canvas with CSS, so the page works in every browser.
 */
export class SurfaceCanvasComponent extends BaseComponent {
  static tagName = 'surface-canvas';

  #mode: RenderMode = 'dom-fallback';
  #main!: DrawableCanvas;
  #overlay!: HTMLElement;
  #annotations!: HTMLCanvasElement;
  #elements = new Map<string, HTMLElement>();
  #contentKeys = new WeakMap<HTMLElement, string>();
  #rects = new Map<string, Rect>();
  /** Panels not yet drawn once; see the re-attach in #paintCanvas. */
  #undrawn = new WeakSet<HTMLElement>();
  #frame = 0;
  #width = 0;
  #height = 0;
  #dpr = 1;
  #shaders: ShaderPass | undefined | null = null; // null: not tried yet
  #scratch: [HTMLCanvasElement, HTMLCanvasElement] | undefined;
  #flight: { cancel: () => void } | undefined;
  #detachControls: (() => void) | undefined;
  #caption!: HTMLElement;
  #zoomLabel!: HTMLElement;

  constructor() {
    super(template, style);
  }

  init() {
    this.#main = this.querySelector('canvas.surface-main')!;
    this.#overlay = this.querySelector('.surface-overlay')!;
    this.#annotations = this.querySelector('canvas.surface-annotations')!;
    this.#caption = this.querySelector('.tour-caption')!;
    this.#zoomLabel = this.querySelector('[data-zoom="reset"]')!;
    this.delegate('click', '[data-zoom]', (_event, button) =>
      this.#hudZoom(button.dataset.zoom!)
    );
    this.delegate('click', '[data-snapshot]', () => void this.#download());
    this.#mode = renderMode();
    this.dataset.mode = this.#mode;
    if (this.#mode === 'html-in-canvas') {
      makeDrawable(this.#main);
      this.#main.addEventListener('paint', () => this.#paintCanvas());
    }
  }

  connected() {
    scene.addEventListener('change', this.#onChange);
    addEventListener('resize', this.#onResize);
    this.#onResize();
    layout.measure = (id) => this.#measure(id);
    view.fly = (camera, ms, signal) => this.#fly(camera, ms, signal);
    view.caption = (text) => this.#showCaption(text);
    view.snapshot = (maxWidth) => this.#snapshot(maxWidth);
    this.#detachControls = attachCameraControls(this, {
      get: () => scene.camera,
      set: (camera) => {
        this.#flight?.cancel();
        scene.setCamera(camera, 'user');
      },
      ignore: (target) =>
        !(target instanceof Element) ||
        Boolean(target.closest('.panel, .camera-hud, .tour-caption')),
    });
  }

  disconnectedCallback() {
    scene.removeEventListener('change', this.#onChange);
    removeEventListener('resize', this.#onResize);
    cancelAnimationFrame(this.#frame);
    layout.measure = undefined;
    view.fly = view.caption = view.snapshot = undefined;
    this.#detachControls?.();
    this.#flight?.cancel();
  }

  /** Animates the camera to `target`; resolves when it arrives or is cut off. */
  #fly(target: Camera, ms: number, signal?: AbortSignal): Promise<void> {
    this.#flight?.cancel();
    const from = scene.camera;
    const start = performance.now();
    return new Promise((resolve) => {
      let frame = 0;
      const finish = () => {
        cancelAnimationFrame(frame);
        signal?.removeEventListener('abort', finish);
        if (this.#flight === flight) this.#flight = undefined;
        resolve();
      };
      const flight = { cancel: finish };
      this.#flight = flight;
      signal?.addEventListener('abort', finish, { once: true });
      const step = (now: number) => {
        const t = ms > 0 ? (now - start) / ms : 1;
        scene.setCamera(lerpCamera(from, target, ease(t)));
        if (t >= 1) finish();
        else frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
  }

  #showCaption(text: string | undefined) {
    this.#caption.textContent = text ?? '';
    this.#caption.hidden = !text;
  }

  #hudZoom(action: string) {
    this.#flight?.cancel();
    const centre: [number, number] = [
      (this.#width - layout.reservedRight) / 2,
      this.#height / 2,
    ];
    const camera = scene.camera;
    if (action === 'in') scene.setCamera(zoomAt(camera, centre, 1.25), 'user');
    else if (action === 'out')
      scene.setCamera(zoomAt(camera, centre, 0.8), 'user');
    else if (action === 'reset') {
      scene.setCamera({ ...IDENTITY }, 'user');
    } else if (action === 'fit') {
      const bounds = boundsOf([...this.#rects.values()]);
      if (!bounds) return;
      scene.setCamera(
        fitCamera(
          bounds,
          { width: this.#width, height: this.#height },
          {
            right: layout.reservedRight,
            top: layout.reservedTop,
            maxZoom: 1,
          }
        ),
        'user'
      );
    }
  }

  /**
   * How far an HTML or markdown panel's content exceeds its body. Panels are
   * rendered synchronously on each scene change, so reading the scroll size
   * here lays out the content the model just sent.
   */
  #measure(id: string) {
    const element = this.#elements.get(id);
    const kind = element?.dataset.kind;
    if (!element || (kind !== 'html' && kind !== 'markdown')) return undefined;
    const body = element.querySelector<HTMLElement>('.panel-body');
    if (!body) return undefined;
    return {
      overflowX: Math.max(0, body.scrollWidth - body.clientWidth),
      overflowY: Math.max(0, body.scrollHeight - body.clientHeight),
    };
  }

  #onResize = () => {
    this.#dpr = devicePixelRatio || 1;
    this.#width = innerWidth;
    this.#height = innerHeight;
    for (const canvas of [this.#main, this.#annotations]) {
      canvas.width = Math.round(this.#width * this.#dpr);
      canvas.height = Math.round(this.#height * this.#dpr);
    }
    this.#syncPanels();
  };

  #onChange = (event: Event) => {
    const change = (event as CustomEvent<SceneChange>).detail;
    if (change.kind === 'data' && change.id) {
      const panel = scene.get(change.id);
      const element = this.#elements.get(change.id);
      if (panel && element) this.#drawViz(element, panel);
      this.#schedulePaint();
    } else if (change.kind === 'panels') {
      this.#syncPanels();
    } else if (change.kind === 'camera') {
      this.#zoomLabel.textContent = `${Math.round(scene.camera.zoom * 100)}%`;
      this.dataset.camera = scene.camera.zoom === 1 ? 'home' : 'moved';
      this.#schedulePaint();
    } else {
      this.#schedulePaint();
    }
  };

  #syncPanels() {
    const { panels } = scene.snapshot();
    const container =
      this.#mode === 'html-in-canvas' ? this.#main : this.#overlay;
    const live = new Set(panels.map((p) => p.id));
    for (const [id, element] of this.#elements) {
      if (!live.has(id)) {
        element.remove();
        this.#elements.delete(id);
        this.#rects.delete(id);
      }
    }
    for (const panel of panels) {
      let element = this.#elements.get(panel.id);
      if (!element) {
        element = this.#createPanel(panel);
        this.#elements.set(panel.id, element);
      }
      container.append(element); // keeps DOM order = stacking order
      this.#updatePanel(element, panel);
    }
    for (const panel of panels) {
      if (panel.kind === 'chart' || panel.kind === 'diagram')
        this.#drawViz(this.#elements.get(panel.id)!, panel);
    }
    this.#schedulePaint();
  }

  #createPanel(panel: Panel): HTMLElement {
    const element = document.createElement('section');
    element.className = 'panel';
    element.dataset.panelId = panel.id;
    if (this.#mode === 'html-in-canvas') {
      markDrawable(element);
      this.#undrawn.add(element);
    }
    const header = document.createElement('header');
    const body = document.createElement('div');
    body.className = 'panel-body';
    element.append(header, body);
    return element;
  }

  #updatePanel(element: HTMLElement, panel: Panel) {
    const rect = resolveRect(panel, {
      width: this.#width,
      height: this.#height,
    });
    this.#rects.set(panel.id, rect);
    const header = element.querySelector('header')!;
    const body = element.querySelector<HTMLElement>('.panel-body')!;
    header.textContent = panel.title ?? '';
    header.hidden = !panel.title;
    element.setAttribute('aria-label', panel.title ?? panel.id);
    element.dataset.kind = panel.kind;

    const s = panel.style ?? {};
    element.style.cssText = '';
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
    if (s.background) element.style.background = s.background;
    if (s.color) element.style.color = s.color;
    if (s.border) element.style.border = s.border;
    if (s.radius !== undefined) element.style.borderRadius = `${s.radius}px`;
    if (s.fontSize) element.style.fontSize = `${s.fontSize}px`;
    body.style.padding = s.padding !== undefined ? `${s.padding}px` : '';
    element.toggleAttribute('data-shadow', Boolean(s.shadow));
    element.toggleAttribute('data-bare', Boolean(s.bare));

    if (this.#mode === 'dom-fallback') {
      const fx = panel.effects ?? {};
      element.style.left = `${rect.x}px`;
      element.style.top = `${rect.y}px`;
      element.style.zIndex = String(panel.z);
      const transforms = [
        fx.rotate ? `rotate(${fx.rotate}deg)` : '',
        fx.scale ? `scale(${fx.scale})` : '',
      ]
        .join(' ')
        .trim();
      if (transforms) element.style.transform = transforms;
      if (fx.opacity !== undefined) element.style.opacity = String(fx.opacity);
      if (fx.blur) element.style.filter = `blur(${fx.blur}px)`;
      if (fx.blend && fx.blend !== 'normal')
        element.style.mixBlendMode = fx.blend;
      if (fx.clip)
        element.style.clipPath = cssClipPath(fx.clip, rect.width, rect.height);
    }

    const key = JSON.stringify([panel.kind, panel.html, panel.markdown]);
    if (this.#contentKeys.get(element) !== key) {
      this.#contentKeys.set(element, key);
      this.#renderContent(body, panel);
    }
    const viz = body.querySelector<HTMLElement>('.viz');
    if (viz) viz.style.inset = s.padding !== undefined ? `${s.padding}px` : '';
  }

  #renderContent(body: HTMLElement, panel: Panel) {
    if (panel.kind === 'html') {
      const root = body.shadowRoot ?? body.attachShadow({ mode: 'open' });
      root.innerHTML = SHADOW_BASE;
      root.append(sanitizeHtml(panel.html ?? ''));
    } else if (panel.kind === 'markdown') {
      const md = document.createElement('div');
      md.className = 'md';
      md.innerHTML = renderMarkdown(panel.markdown ?? ''); // escaped by the renderer
      body.replaceChildren(md);
    } else {
      // In html-in-canvas mode the chart is drawn on the surface canvas over
      // an empty placeholder (Chromium draws canvases nested in a drawable
      // element at the wrong offset); otherwise it gets its own canvas.
      const viz = document.createElement(
        this.#mode === 'html-in-canvas' ? 'div' : 'canvas'
      );
      viz.className = 'viz';
      viz.setAttribute('role', 'img');
      body.replaceChildren(viz);
    }
  }

  /** Draws a chart or diagram into a box whose top-left is the origin. */
  #paintViz(
    ctx: CanvasRenderingContext2D,
    panel: Panel,
    width: number,
    height: number
  ) {
    const ink = panel.style?.color ?? '#e2e8f0';
    if (panel.chart) drawChart(ctx, panel.chart, width, height, ink);
    else if (panel.diagram) drawDiagram(ctx, panel.diagram, width, height, ink);
  }

  #drawViz(element: HTMLElement, panel: Panel) {
    const viz = element.querySelector<HTMLElement>('.viz');
    if (!viz) return;
    viz.setAttribute(
      'aria-label',
      panel.chart
        ? `${panel.chart.type} chart: ${panel.chart.series.map((s) => s.name).join(', ')}`
        : `Diagram: ${panel.diagram?.nodes.map((n) => n.label ?? n.id).join(', ')}`
    );
    if (!(viz instanceof HTMLCanvasElement)) return; // painted with the surface
    const width = Math.max(1, viz.clientWidth);
    const height = Math.max(1, viz.clientHeight);
    viz.width = Math.round(width * this.#dpr);
    viz.height = Math.round(height * this.#dpr);
    const ctx = viz.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.#paintViz(ctx, panel, width, height);
  }

  #schedulePaint() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      if (this.#mode === 'html-in-canvas') {
        if (typeof this.#main.requestPaint === 'function')
          this.#main.requestPaint();
        else this.#paintCanvas();
      } else {
        this.#paintFallback();
      }
    });
  }

  #context(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    return ctx;
  }

  /** From here on, ctx draws in world coordinates. */
  #applyCamera(ctx: CanvasRenderingContext2D, camera: Camera) {
    const k = this.#dpr * camera.zoom;
    ctx.setTransform(k, 0, 0, k, -camera.x * k, -camera.y * k);
  }

  #paintCanvas() {
    const ctx = this.#context(this.#main);
    const state = scene.snapshot();
    const camera = scene.camera;
    drawBackground(ctx, state.background, this.#width, this.#height, camera);
    this.#applyCamera(ctx, camera);
    state.layers
      .filter((l) => l.z === undefined && !l.above)
      .forEach((l) => drawShapes(ctx, l.shapes));
    let missed = false;
    let animate = false;
    const reattach: HTMLElement[] = [];
    const time = performance.now() / 1000;
    for (const item of stack(state)) {
      if ('shapes' in item) {
        drawShapes(ctx, item.shapes);
        continue;
      }
      const panel = item;
      const element = this.#elements.get(panel.id);
      const rect = this.#rects.get(panel.id);
      if (!element || !rect) continue;
      const result = this.#drawPanel(ctx, panel, element, rect, time);
      if (result.drawn && this.#undrawn.delete(element)) reattach.push(element);
      missed ||= !result.drawn;
      animate ||= result.animated;
    }
    state.layers
      .filter((l) => l.z === undefined && l.above)
      .forEach((l) => drawShapes(ctx, l.shapes));
    // Chromium 158 bug: if anything hit-tests the page (a mouse move is
    // enough) before an element's first drawElementImage, clicks keep going
    // to the canvas after it is drawn. Moving the element in place once,
    // after its first draw, resets that.
    for (const element of reattach)
      element.parentNode?.insertBefore(element, element.nextSibling);
    if (missed || reattach.length || animate) this.#schedulePaint();
  }

  /**
   * Draws one panel in world coordinates with its effects. Most effects are
   * canvas state (transform, clip, blend, filter). A shader needs the panel's
   * own pixels: the backdrop under the panel is set aside, the panel drawn
   * alone, its pixels run through WebGL, and the result composited back.
   */
  #drawPanel(
    ctx: CanvasRenderingContext2D,
    panel: Panel,
    element: HTMLElement,
    rect: Rect,
    time: number
  ): { drawn: boolean; animated: boolean } {
    const fx = panel.effects ?? {};
    ctx.save();
    if (fx.rotate || fx.scale) {
      ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (fx.rotate) ctx.rotate((fx.rotate * Math.PI) / 180);
      if (fx.scale) ctx.scale(fx.scale, fx.scale);
      ctx.translate(-(rect.x + rect.width / 2), -(rect.y + rect.height / 2));
    }
    const clipAndFilter = () => {
      if (fx.clip) {
        const g = clipGeometry(fx.clip, rect.width, rect.height);
        ctx.beginPath();
        if (g.kind === 'ellipse')
          ctx.ellipse(
            rect.x + g.cx,
            rect.y + g.cy,
            g.rx,
            g.ry,
            0,
            0,
            Math.PI * 2
          );
        else
          g.points.forEach(([x, y], i) =>
            i
              ? ctx.lineTo(rect.x + x, rect.y + y)
              : ctx.moveTo(rect.x + x, rect.y + y)
          );
        ctx.closePath();
        ctx.clip();
      }
      if (fx.blur) ctx.filter = `blur(${fx.blur}px)`;
    };

    const shader = isShader(fx.shader) ? fx.shader : undefined;
    const region = shader
      ? this.#deviceRegion(ctx, rect, fx.blur ?? 0)
      : undefined;
    const pass = region ? this.#shaderPass() : undefined;
    let drawn: boolean;
    if (!shader || !region || !pass) {
      clipAndFilter();
      if (fx.opacity !== undefined) ctx.globalAlpha = fx.opacity;
      ctx.globalCompositeOperation = compositeFor(fx.blend);
      drawn = this.#drawContent(ctx, panel, element, rect);
      ctx.restore();
      return { drawn, animated: false };
    }

    const [backdrop, isolated] = this.#scratchCanvases(region.w, region.h);
    const copy = (to: HTMLCanvasElement) => {
      const c = to.getContext('2d')!;
      c.clearRect(0, 0, region.w, region.h);
      c.drawImage(
        this.#main,
        region.x,
        region.y,
        region.w,
        region.h,
        0,
        0,
        region.w,
        region.h
      );
    };
    const device = (fn: () => void) => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = 'none';
      fn();
      ctx.restore();
    };
    // Set the backdrop aside and clear it, before the clip is applied.
    copy(backdrop);
    device(() => ctx.clearRect(region.x, region.y, region.w, region.h));
    clipAndFilter();
    drawn = this.#drawContent(ctx, panel, element, rect);
    copy(isolated);
    let output: HTMLCanvasElement = isolated;
    try {
      if (
        pass.render(
          isolated,
          region.w,
          region.h,
          shader,
          time,
          fx.strength ?? 1
        )
      )
        output = pass.canvas;
    } catch (error) {
      // A canvas the browser won't let WebGL read: draw the panel unshaded.
      console.warn('Shader effect unavailable', error);
      this.#shaders = undefined;
    }
    ctx.restore();
    device(() => {
      ctx.beginPath();
      ctx.rect(region.x, region.y, region.w, region.h);
      ctx.clip();
      ctx.clearRect(region.x, region.y, region.w, region.h);
      ctx.drawImage(backdrop, region.x, region.y);
      if (fx.opacity !== undefined) ctx.globalAlpha = fx.opacity;
      ctx.globalCompositeOperation = compositeFor(fx.blend);
      ctx.drawImage(output, region.x, region.y);
    });
    return { drawn, animated: SHADERS[shader].animated };
  }

  /** drawElementImage plus, for charts and diagrams, the native drawing. */
  #drawContent(
    ctx: CanvasRenderingContext2D,
    panel: Panel,
    element: HTMLElement,
    rect: Rect
  ): boolean {
    ctx.save();
    try {
      drawElement(ctx, element, rect.x, rect.y, rect.width, rect.height);
    } catch (error) {
      // No snapshot yet (first frame after the element was added): paint
      // again next frame, or the panel and its hit-testing never appear.
      if (!(error instanceof DOMException)) throw error;
      ctx.restore();
      return false;
    }
    const viz = element.querySelector<HTMLElement>('div.viz');
    if (viz && (panel.chart || panel.diagram)) {
      let [left, top] = [0, 0];
      for (
        let node: HTMLElement | null = viz;
        node && node !== element;
        node = node.offsetParent as HTMLElement | null
      ) {
        left += node.offsetLeft;
        top += node.offsetTop;
      }
      ctx.translate(rect.x + left, rect.y + top);
      ctx.beginPath();
      ctx.rect(0, 0, viz.offsetWidth, viz.offsetHeight);
      ctx.clip();
      this.#paintViz(ctx, panel, viz.offsetWidth, viz.offsetHeight);
    }
    ctx.restore();
    return true;
  }

  /**
   * The device-pixel box a rect covers under ctx's transform. It is not
   * clipped to the canvas, so a shader sees the whole panel even when part
   * of it is off screen. Undefined when none of it is on screen, or it is
   * too large for a texture (the panel is then drawn without its shader).
   */
  #deviceRegion(ctx: CanvasRenderingContext2D, rect: Rect, margin: number) {
    const m = ctx.getTransform();
    const pad = margin * 3 * Math.hypot(m.a, m.b) + 2;
    const corners = [
      [rect.x, rect.y],
      [rect.x + rect.width, rect.y],
      [rect.x, rect.y + rect.height],
      [rect.x + rect.width, rect.y + rect.height],
    ].map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
    const left = Math.floor(Math.min(...corners.map((p) => p.x)) - pad);
    const top = Math.floor(Math.min(...corners.map((p) => p.y)) - pad);
    const right = Math.ceil(Math.max(...corners.map((p) => p.x)) + pad);
    const bottom = Math.ceil(Math.max(...corners.map((p) => p.y)) + pad);
    const onScreen =
      right > 0 &&
      bottom > 0 &&
      left < this.#main.width &&
      top < this.#main.height;
    const w = right - left;
    const h = bottom - top;
    if (!onScreen || w > MAX_SHADER_SIZE || h > MAX_SHADER_SIZE)
      return undefined;
    return { x: left, y: top, w, h };
  }

  #shaderPass(): ShaderPass | undefined {
    if (this.#shaders === null) this.#shaders = ShaderPass.create();
    return this.#shaders;
  }

  #scratchCanvases(width: number, height: number) {
    this.#scratch ??= [
      document.createElement('canvas'),
      document.createElement('canvas'),
    ];
    for (const canvas of this.#scratch) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    }
    return this.#scratch;
  }

  #paintFallback() {
    const state = scene.snapshot();
    const camera = scene.camera;
    const z = camera.zoom;
    this.#overlay.style.transformOrigin = '0 0';
    this.#overlay.style.transform =
      z === 1 && !camera.x && !camera.y
        ? ''
        : `translate(${-camera.x * z}px, ${-camera.y * z}px) scale(${z})`;
    // Layers stacked among panels can't go between DOM panels here: those
    // above every panel are drawn over them, the rest beneath.
    const top = Math.max(-Infinity, ...state.panels.map((p) => p.z));
    const isAbove = (l: Layer) => (l.z === undefined ? l.above : l.z >= top);
    const below = this.#context(this.#main);
    drawBackground(below, state.background, this.#width, this.#height, camera);
    this.#applyCamera(below, camera);
    state.layers
      .filter((l) => !isAbove(l))
      .forEach((l) => drawShapes(below, l.shapes));
    const above = this.#context(this.#annotations);
    this.#applyCamera(above, camera);
    state.layers.filter(isAbove).forEach((l) => drawShapes(above, l.shapes));
  }

  /** A picture of the surface, for the model to look at. */
  async #snapshot(maxWidth: number): Promise<Snapshot> {
    // Let pending paints land first.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    const scale = Math.min(1, maxWidth / this.#width);
    let out = document.createElement('canvas');
    out.width = Math.round(this.#width * scale);
    out.height = Math.round(this.#height * scale);
    let ctx = out.getContext('2d')!;
    let background: HTMLCanvasElement = this.#main;
    const encode = (fidelity: Snapshot['fidelity']): Snapshot => ({
      image: {
        mediaType: 'image/jpeg',
        data: out.toDataURL('image/jpeg', 0.85).split(',')[1],
      },
      width: out.width,
      height: out.height,
      fidelity,
    });
    if (this.#mode === 'html-in-canvas') {
      try {
        ctx.drawImage(this.#main, 0, 0, out.width, out.height);
        return encode('pixels');
      } catch (error) {
        // The browser would not let the canvas be read: draw a wireframe on
        // a clean canvas instead, over a freshly drawn background.
        if (!(error instanceof DOMException)) throw error;
        const width = out.width;
        const height = out.height;
        out = document.createElement('canvas');
        out.width = width;
        out.height = height;
        ctx = out.getContext('2d')!;
        background = document.createElement('canvas');
        background.width = width;
        background.height = height;
        const bg = background.getContext('2d')!;
        bg.scale(scale, scale);
        drawBackground(
          bg,
          scene.snapshot().background,
          this.#width,
          this.#height,
          scene.camera
        );
      }
    }
    ctx.drawImage(background, 0, 0, out.width, out.height);
    ctx.save();
    ctx.scale(scale, scale);
    for (const panel of scene.snapshot().panels) {
      const element = this.#elements.get(panel.id);
      if (element) drawPanelWireframe(ctx, element);
    }
    ctx.restore();
    if (this.#mode === 'dom-fallback')
      ctx.drawImage(this.#annotations, 0, 0, out.width, out.height);
    return encode('wireframe');
  }

  /** Saves the snapshot as a file: the canvas read back as an image. */
  async #download() {
    const shot = await this.#snapshot(this.#width);
    const link = document.createElement('a');
    link.href = `data:${shot.image.mediaType};base64,${shot.image.data}`;
    link.download = 'surface.jpg';
    link.click();
  }
}

if (!customElements.get(SurfaceCanvasComponent.tagName)) {
  customElements.define(SurfaceCanvasComponent.tagName, SurfaceCanvasComponent);
}

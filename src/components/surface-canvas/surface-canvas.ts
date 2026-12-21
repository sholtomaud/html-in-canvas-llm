import { BaseComponent } from '../../core/base-component.ts';
import { layout, renderMode, scene } from '../../core/app.ts';
import {
  drawBackground,
  drawChart,
  drawDiagram,
  drawShapes,
} from '../../core/surface/draw.ts';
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
import type { Panel, SceneChange } from '../../services/surface/scene.ts';
import template from './surface-canvas.html?raw';
import style from './surface-canvas.css?raw';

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

  constructor() {
    super(template, style);
  }

  init() {
    this.#main = this.querySelector('canvas.surface-main')!;
    this.#overlay = this.querySelector('.surface-overlay')!;
    this.#annotations = this.querySelector('canvas.surface-annotations')!;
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
  }

  disconnectedCallback() {
    scene.removeEventListener('change', this.#onChange);
    removeEventListener('resize', this.#onResize);
    cancelAnimationFrame(this.#frame);
    layout.measure = undefined;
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

  #paintCanvas() {
    const ctx = this.#context(this.#main);
    const state = scene.snapshot();
    drawBackground(ctx, state.background, this.#width, this.#height);
    state.layers
      .filter((l) => !l.above)
      .forEach((l) => drawShapes(ctx, l.shapes));
    let missed = false;
    const reattach: HTMLElement[] = [];
    for (const panel of state.panels) {
      const element = this.#elements.get(panel.id);
      const rect = this.#rects.get(panel.id);
      if (!element || !rect) continue;
      const fx = panel.effects ?? {};
      ctx.save();
      if (fx.rotate || fx.scale) {
        ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
        if (fx.rotate) ctx.rotate((fx.rotate * Math.PI) / 180);
        if (fx.scale) ctx.scale(fx.scale, fx.scale);
        ctx.translate(-(rect.x + rect.width / 2), -(rect.y + rect.height / 2));
      }
      if (fx.opacity !== undefined) ctx.globalAlpha = fx.opacity;
      if (fx.blur) ctx.filter = `blur(${fx.blur}px)`;
      try {
        drawElement(ctx, element, rect.x, rect.y, rect.width, rect.height);
        if (this.#undrawn.delete(element)) reattach.push(element);
      } catch (error) {
        // No snapshot yet (first frame after the element was added): paint
        // again next frame, or the panel and its hit-testing never appear.
        if (!(error instanceof DOMException)) throw error;
        missed = true;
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
    }
    state.layers
      .filter((l) => l.above)
      .forEach((l) => drawShapes(ctx, l.shapes));
    // Chromium 158 bug: if anything hit-tests the page (a mouse move is
    // enough) before an element's first drawElementImage, clicks keep going
    // to the canvas after it is drawn. Moving the element in place once,
    // after its first draw, resets that.
    for (const element of reattach)
      element.parentNode?.insertBefore(element, element.nextSibling);
    if (missed || reattach.length) this.#schedulePaint();
  }

  #paintFallback() {
    const state = scene.snapshot();
    const below = this.#context(this.#main);
    drawBackground(below, state.background, this.#width, this.#height);
    state.layers
      .filter((l) => !l.above)
      .forEach((l) => drawShapes(below, l.shapes));
    const above = this.#context(this.#annotations);
    state.layers
      .filter((l) => l.above)
      .forEach((l) => drawShapes(above, l.shapes));
  }
}

if (!customElements.get(SurfaceCanvasComponent.tagName)) {
  customElements.define(SurfaceCanvasComponent.tagName, SurfaceCanvasComponent);
}

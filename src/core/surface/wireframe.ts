// A picture of the surface for browsers that can't read HTML back as pixels
// (the DOM fallback). It is built from what the browser laid out: each
// panel's box and colours, every word of its text at its real position and
// size, and charts copied from their own canvases. So the model still sees
// overlaps, overflow and text size, though not every detail of styling.

const SKIP = new Set(['STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT']);

function textNodes(root: Node): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || SKIP.has(parent.tagName)) continue;
    if (node.textContent?.trim()) out.push(node as Text);
  }
  return out;
}

function fontOf(style: CSSStyleDeclaration, scale: number): string {
  const size = parseFloat(style.fontSize || '15') * scale;
  return `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
}

const visible = (color: string) =>
  Boolean(color) && color !== 'transparent' && !/,\s*0\)$/.test(color);

/** Draws a panel element, in screen coordinates, into ctx. */
export function drawPanelWireframe(
  ctx: CanvasRenderingContext2D,
  element: HTMLElement
): void {
  const box = element.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const scale = element.offsetWidth ? box.width / element.offsetWidth : 1;
  const style = getComputedStyle(element);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(
    box.x,
    box.y,
    box.width,
    box.height,
    parseFloat(style.borderTopLeftRadius || '0') * scale
  );
  if (visible(style.backgroundColor)) {
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
  }
  if (parseFloat(style.borderTopWidth) > 0 && visible(style.borderTopColor)) {
    ctx.strokeStyle = style.borderTopColor;
    ctx.lineWidth = parseFloat(style.borderTopWidth) * scale;
    ctx.stroke();
  }
  ctx.clip();

  const body = element.querySelector<HTMLElement>('.panel-body');
  const header = element.querySelector<HTMLElement>('header');
  const roots: Node[] = [];
  if (header && !header.hidden) roots.push(header);
  if (body) roots.push(body.shadowRoot ?? body);

  // Charts and diagrams have their own canvas in the fallback: copy it.
  body?.querySelectorAll('canvas').forEach((canvas) => {
    const r = canvas.getBoundingClientRect();
    if (r.width && r.height) ctx.drawImage(canvas, r.x, r.y, r.width, r.height);
  });
  // Graphics in HTML panels are shown as outlined boxes.
  if (body?.shadowRoot) {
    body.shadowRoot.querySelectorAll('svg, img, video').forEach((node) => {
      if (node.parentElement?.closest('svg')) return;
      const r = node.getBoundingClientRect();
      ctx.strokeStyle = 'rgba(148,163,184,0.6)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x, r.y, r.width, r.height);
      ctx.setLineDash([]);
    });
  }

  const clip = body?.getBoundingClientRect();
  ctx.textBaseline = 'top';
  const range = document.createRange();
  for (const root of roots) {
    for (const node of textNodes(root)) {
      const parent = node.parentElement!;
      if (parent.closest('svg')) continue;
      const css = getComputedStyle(parent);
      if (css.visibility === 'hidden' || css.display === 'none') continue;
      ctx.font = fontOf(css, scale);
      ctx.fillStyle = css.color;
      const text = node.textContent ?? '';
      for (const match of text.matchAll(/\S+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const r = range.getClientRects()[0];
        if (!r) continue;
        // Text scrolled out of the panel body is not visible on screen.
        if (
          clip &&
          root !== header &&
          (r.bottom < clip.top || r.top > clip.bottom)
        )
          continue;
        const word =
          css.textTransform === 'uppercase'
            ? match[0].toUpperCase()
            : css.textTransform === 'lowercase'
              ? match[0].toLowerCase()
              : match[0];
        ctx.fillText(
          word,
          r.x,
          r.y + (r.height - parseFloat(css.fontSize) * scale) / 2
        );
      }
    }
  }
  ctx.restore();
}

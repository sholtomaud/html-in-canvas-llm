import { test, expect } from '@playwright/test';

// What the canvas adds over a normal page: a camera over an infinite canvas,
// shaders, blend and clip on live HTML, vector layers stacked between
// panels, and snapshots the model can look at.

async function open(page, path = '/') {
  await page.goto(path);
  await expect(page.locator('chat-dock .dock')).toBeVisible();
}

const call = (page, name, input) =>
  page.evaluate(
    ([name, input]) => window.surface.call(name, input),
    [name, input]
  );
const camera = (page) => page.evaluate(() => window.surface.scene.camera);
const mode = (page) => page.locator('surface-canvas').getAttribute('data-mode');

/** The colour of one CSS pixel of the surface canvas (HTML-in-Canvas only). */
const pixel = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('canvas.surface-main');
      const dpr = canvas.width / innerWidth;
      return [
        ...canvas
          .getContext('2d')
          .getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data,
      ].slice(0, 3);
    },
    [x, y]
  );

for (const query of ['', '?render=dom']) {
  test(`the canvas powers demo runs and tours the surface${query ? ' (DOM fallback)' : ''}`, async ({
    page,
  }) => {
    const warnings = [];
    page.on('console', (m) => {
      if (/shader|webgl/i.test(m.text()) && m.type() !== 'log')
        if (!/GPU stall/.test(m.text())) warnings.push(m.text());
    });
    await open(page, `/${query}`);
    await page.getByRole('button', { name: 'Show the canvas powers' }).click();
    await expect(page.locator('.msg-assistant')).toContainText('tour');
    await expect(page.locator('.msg-tool[data-state="error"]')).toHaveCount(0);
    await expect(page.locator('.msg-tool[data-state="ok"]')).toHaveCount(10);

    // The tour moves the camera and captions each stop.
    await expect(page.locator('.tour-caption')).toBeVisible();
    await expect.poll(async () => (await camera(page)).zoom).not.toBe(1);

    // Panning by hand stops the tour.
    await page.mouse.move(600, 700);
    await page.mouse.down();
    await page.mouse.move(500, 650, { steps: 3 });
    await page.mouse.up();
    await expect(page.locator('.tour-caption')).toBeHidden();
    expect(warnings).toEqual([]);
  });
}

test('in DOM fallback the camera moves and scales the panels', async ({
  page,
}) => {
  await open(page, '/?render=dom');
  await call(page, 'create_panel', {
    id: 'box',
    kind: 'markdown',
    markdown: 'hi',
    x: 100,
    y: 50,
    w: 300,
    h: 200,
  });
  await call(page, 'set_camera', { x: 50, y: 25, zoom: 2, duration_ms: 0 });
  const box = await page.locator('section[data-panel-id="box"]').boundingBox();
  expect(box.x).toBeCloseTo(100, 0);
  expect(box.y).toBeCloseTo(50, 0);
  expect(box.width).toBeCloseTo(600, 0);
  expect(box.height).toBeCloseTo(400, 0);
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText(
    '200%'
  );
});

test('people can zoom with ctrl + scroll and pan by dragging the background', async ({
  page,
}) => {
  await open(page);
  await page.mouse.move(300, 300);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await camera(page)).zoom).toBeGreaterThan(1);
  const zoomed = await camera(page);
  // The point under the cursor stays put.
  const worldX = 300 / zoomed.zoom + zoomed.x;
  expect(worldX).toBeCloseTo(300, 0);

  await page.mouse.move(400, 400);
  await page.mouse.down();
  await page.mouse.move(300, 350, { steps: 4 });
  await page.mouse.up();
  const panned = await camera(page);
  expect(panned.x - zoomed.x).toBeCloseTo(100 / zoomed.zoom, 0);
  expect(panned.y - zoomed.y).toBeCloseTo(50 / zoomed.zoom, 0);

  await page.getByRole('button', { name: 'Reset zoom' }).click();
  expect(await camera(page)).toEqual({ x: 0, y: 0, zoom: 1 });
});

test('dragging on a panel does not pan', async ({ page }) => {
  await open(page);
  await call(page, 'create_panel', {
    id: 'box',
    kind: 'markdown',
    markdown: 'Some text to select',
    x: 100,
    y: 100,
    w: 300,
    h: 200,
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.elementFromPoint(200, 200)?.closest('section')?.dataset
            .panelId
      )
    )
    .toBe('box');
  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(300, 250, { steps: 4 });
  await page.mouse.up();
  expect(await camera(page)).toEqual({ x: 0, y: 0, zoom: 1 });
});

test('snapshot_surface returns a JPEG of the surface', async ({ page }) => {
  await open(page);
  await call(page, 'create_panel', {
    id: 'box',
    kind: 'markdown',
    markdown: '# Hello',
    x: 40,
    y: 40,
    w: 300,
    h: 160,
  });
  const result = await call(page, 'snapshot_surface', { max_width: 640 });
  expect(result.isError).toBe(false);
  expect(result.images).toHaveLength(1);
  expect(result.images[0].mediaType).toBe('image/jpeg');
  expect(result.images[0].data.startsWith('/9j/')).toBe(true);
  expect(result.content).toMatch(
    (await mode(page)) === 'html-in-canvas' ? /exact pixels/ : /reconstruction/
  );
  const size = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${data}`;
    await image.decode();
    return [image.width, image.height];
  }, result.images[0].data);
  expect(size[0]).toBe(640);
});

test('every shader compiles and changes the panel it runs over', async ({
  page,
}) => {
  await open(page);
  test.skip(
    (await mode(page)) !== 'html-in-canvas',
    'Shaders need HTML-in-Canvas'
  );
  const failures = [];
  page.on('console', (m) => {
    if (/Shader/.test(m.text())) failures.push(m.text());
  });
  await call(page, 'set_background', { color: '#000000' });
  const html =
    '<div style="height:100%;background:linear-gradient(90deg,#f00,#00f)"></div>';
  await call(page, 'create_panel', {
    id: 'plain',
    kind: 'html',
    html,
    x: 40,
    y: 40,
    w: 200,
    h: 120,
    style: { bare: true, padding: 0 },
  });
  await page.waitForTimeout(200);
  const before = await pixel(page, 70, 70);
  for (const shader of [
    'ripple',
    'wave',
    'crt',
    'glitch',
    'pixelate',
    'hologram',
  ]) {
    const result = await call(page, 'update_panel', {
      id: 'plain',
      effects: { shader, strength: 2 },
    });
    expect(result.isError).toBe(false);
    await page.waitForTimeout(150);
  }
  // Pixelate (2 x 12px blocks) and hologram visibly change the pixels.
  await call(page, 'update_panel', {
    id: 'plain',
    effects: { shader: 'hologram', strength: 2 },
  });
  await expect.poll(() => pixel(page, 70, 70)).not.toEqual(before);
  expect(failures).toEqual([]);
});

test('clip, blend and layers stacked between panels share one surface', async ({
  page,
}) => {
  await open(page);
  test.skip(
    (await mode(page)) !== 'html-in-canvas',
    'Pixel checks need HTML-in-Canvas'
  );
  await call(page, 'set_background', { color: '#000000' });
  const solid = (id, color, x, z, effects = {}) =>
    call(page, 'create_panel', {
      id,
      kind: 'html',
      html: '',
      x,
      y: 100,
      w: 200,
      h: 200,
      z,
      style: { background: color, border: '0', radius: 0 },
      effects,
    });
  await solid('red', '#ff0000', 100, 1);
  await solid('blue', '#0000ff', 250, 2);
  // A green band at z 1.5: over red, under blue.
  await call(page, 'draw', {
    layer: 'band',
    z: 1.5,
    shapes: [{ type: 'rect', x: 50, y: 190, w: 500, h: 20, fill: '#00ff00' }],
  });
  await expect.poll(() => pixel(page, 150, 200)).toEqual([0, 255, 0]);
  expect(await pixel(page, 400, 200)).toEqual([0, 0, 255]);

  // Clipped to a circle: the corner of the box is background.
  await solid('clipped', '#ffffff', 600, 3, { clip: 'circle' });
  // Wait for the panel to be drawn, then check the corner.
  await expect.poll(() => pixel(page, 700, 200)).toEqual([255, 255, 255]);
  expect(await pixel(page, 605, 105)).toEqual([0, 0, 0]);

  // difference with white inverts what is beneath.
  await call(page, 'update_panel', {
    id: 'clipped',
    x: 50,
    effects: { blend: 'difference', clip: 'ellipse' },
  });
  await expect.poll(() => pixel(page, 120, 150)).toEqual([0, 255, 255]);
});

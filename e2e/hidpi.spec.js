import { test, expect } from '@playwright/test';

// On a high-density screen (a Retina Mac has devicePixelRatio 2) a panel
// must be drawn, and receive clicks, at the size and place the model gave
// it, not scaled by the pixel ratio.
test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 720 } });

test('panels keep their CSS size on a high-density screen', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('chat-dock .dock')).toBeVisible();
  await page.evaluate(() =>
    window.surface.call('create_panel', {
      id: 'box',
      kind: 'html',
      x: 100,
      y: 100,
      w: 200,
      h: 100,
      html: '<p>Box</p>',
      style: { background: '#ff0000', border: '0', radius: 0 },
    })
  );
  await expect(page.locator('section[data-panel-id="box"]')).toBeAttached();

  const panelAt = (x, y) =>
    page.evaluate(
      ([x, y]) =>
        document.elementFromPoint(x, y)?.closest('section')?.dataset.panelId ??
        null,
      [x, y]
    );
  await expect.poll(() => panelAt(150, 150)).toBe('box');
  expect(await panelAt(350, 250)).toBeNull();

  const mode = await page.locator('surface-canvas').getAttribute('data-mode');
  if (mode === 'html-in-canvas') {
    // Read the canvas back: red inside the panel's box, not outside it.
    const pixel = (x, y) =>
      page.evaluate(
        ([x, y]) => {
          const canvas = document.querySelector('canvas.surface-main');
          const ratio = canvas.width / canvas.clientWidth;
          const data = canvas
            .getContext('2d')
            .getImageData(
              Math.round(x * ratio),
              Math.round(y * ratio),
              1,
              1
            ).data;
          return data[0] > 200 && data[1] < 60 && data[2] < 60;
        },
        [x, y]
      );
    await expect.poll(() => pixel(290, 190)).toBe(true);
    expect(await pixel(350, 250)).toBe(false);
    expect(await pixel(150, 210)).toBe(false);
  }
});

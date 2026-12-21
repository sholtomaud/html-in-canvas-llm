import { test, expect } from '@playwright/test';

// The model cannot see the page, so the tool result must say when a panel's
// content does not fit its box. This needs the browser to measure it.
for (const path of ['/', '/?render=dom']) {
  test(`create_panel reports cut-off content (${path})`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('chat-dock .dock')).toBeVisible();
    const call = (input) =>
      page.evaluate(
        async (input) =>
          JSON.parse(
            (await window.surface.call('create_panel', input)).content
          ),
        input
      );
    const tall = await call({
      id: 'tall',
      kind: 'html',
      x: 20,
      y: 20,
      w: 300,
      h: 120,
      html: '<div style="height:400px;font-size:48px">Too big</div>',
    });
    expect(tall.warnings?.join(' ')).toMatch(/taller than the panel/);

    const fits = await call({
      id: 'fits',
      kind: 'markdown',
      x: 20,
      y: 300,
      w: 300,
      h: 200,
      markdown: 'Short.',
    });
    expect(fits.warnings).toBeUndefined();
  });
}

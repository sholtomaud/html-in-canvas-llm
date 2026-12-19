import { test, expect } from '@playwright/test';

// A component moved in the DOM (appended to another parent) is disconnected
// and reconnected. It must keep its markup and state, and init() must not
// run again: a second init() re-renders over what the user did and adds
// another copy of every listener it set up on window, stores or the router.
test('moving a component keeps its markup and does not run init() again', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('chat-dock')).toBeVisible();

  const result = await page.evaluate(() => {
    const el = document.querySelector('chat-dock');
    const before = el.querySelectorAll('*').length;
    const first = el.querySelector('[data-action="settings"]');
    first.dataset.marker = 'kept';
    const holder = document.createElement('div');
    document.body.append(holder);
    holder.append(el); // disconnects, then reconnects
    return {
      sameElement: el.querySelector('[data-action="settings"]') === first,
      marker: el.querySelector('[data-action="settings"]')?.dataset.marker,
      before,
      after: el.querySelectorAll('*').length,
    };
  });
  expect(result).toEqual({
    sameElement: true,
    marker: 'kept',
    before: result.before,
    after: result.before,
  });
});

// Subscriptions to long-lived objects belong in connected(), removed in
// disconnectedCallback(): the surface does this with the scene, so after a
// move it still draws what the model adds.
test('a moved component re-subscribes in connected(): the surface still follows the scene', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('surface-canvas')).toBeAttached();
  await page.evaluate(() => {
    const el = document.querySelector('surface-canvas');
    const holder = document.createElement('div');
    el.parentElement.insertBefore(holder, el);
    holder.append(el);
  });
  await page.evaluate(() =>
    window.surface.call('create_panel', {
      id: 'moved',
      kind: 'markdown',
      markdown: 'hello',
    })
  );
  await expect(
    page.locator('surface-canvas section[data-panel-id="moved"]')
  ).toHaveCount(1);
});

// delegate() must ignore events whose target is not an Element (such as a Text
// node) rather than throwing when calling closest().
test('delegate() ignores events whose target is not an Element', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.locator('chat-dock')).toBeVisible();

  const hits = await page.evaluate(() => {
    let count = 0;
    const dock = document.querySelector('chat-dock');
    dock.delegate('x-delegate-test', 'button', () => {
      count += 1;
    });

    const text = document.createTextNode('plain text');
    const button = document.createElement('button');
    dock.append(text, button);
    text.dispatchEvent(new CustomEvent('x-delegate-test', { bubbles: true }));
    button.dispatchEvent(new CustomEvent('x-delegate-test', { bubbles: true }));
    return count;
  });

  expect(errors).toEqual([]);
  expect(hits).toBe(1);
});

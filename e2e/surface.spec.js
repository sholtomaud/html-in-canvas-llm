import { test, expect } from '@playwright/test';

const panels = (page) => page.locator('surface-canvas section.panel');

// The page is lazy-loaded by the router; wait until the chat is up.
async function open(page, path = '/') {
  await page.goto(path);
  await expect(page.locator('chat-dock .dock')).toBeVisible();
}

async function runDemo(page) {
  await page.getByRole('button', { name: 'Show me what this can do' }).click();
  await expect(page.locator('.msg-tool')).toHaveCount(9);
  await expect(page.locator('.msg-assistant')).toContainText('offline demo');
}

test('the surface fills the viewport and the chat sits over it', async ({
  page,
}) => {
  await open(page, '/');
  const viewport = page.viewportSize();
  const canvas = await page.locator('canvas.surface-main').boundingBox();
  expect(canvas).toEqual({
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
  });
  await expect(page.getByRole('complementary', { name: 'Chat' })).toBeVisible();
});

for (const query of ['', '?render=dom']) {
  test(`the offline demo composes the surface${query ? ' (DOM fallback)' : ''}`, async ({
    page,
  }) => {
    await open(page, `/${query}`);
    if (query)
      await expect(page.locator('surface-canvas')).toHaveAttribute(
        'data-mode',
        'dom-fallback'
      );
    await runDemo(page);
    await expect(panels(page)).toHaveCount(4);
    await expect(
      page.locator('section[data-panel-id="notes"] table')
    ).toContainText('start_stream');
    await expect(page.locator('.msg-tool[data-state="error"]')).toHaveCount(0);

    // The stream keeps adding points to the chart.
    const count = () =>
      page.evaluate(
        () => window.surface.scene.get('live').chart.series[0].data.length
      );
    const before = await count();
    await expect.poll(count).toBeGreaterThan(before);
  });
}

test('in DOM fallback, panels are positioned where the model put them', async ({
  page,
}) => {
  await open(page, '/?render=dom');
  await page.evaluate(() =>
    window.surface.call('create_panel', {
      id: 'box',
      kind: 'markdown',
      markdown: 'hi',
      x: 100,
      y: 50,
      w: 300,
      h: 200,
    })
  );
  expect(
    await page.locator('section[data-panel-id="box"]').boundingBox()
  ).toEqual({
    x: 100,
    y: 50,
    width: 300,
    height: 200,
  });
});

test('model HTML is sanitized and scoped to its panel', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await open(page, '/');
  await page.evaluate(() =>
    window.surface.call('create_panel', {
      id: 'x',
      kind: 'html',
      html:
        '<style>p { color: rgb(255, 0, 0); }</style><p id="ok">safe</p>' +
        '<img src="x" onerror="window.pwned = 1"><script>window.pwned = 2</script>' +
        '<a href="javascript:window.pwned = 3">link</a>',
    })
  );
  const result = await page.evaluate(() => {
    const root = document.querySelector(
      'section[data-panel-id="x"] .panel-body'
    ).shadowRoot;
    return {
      text: root.getElementById('ok')?.textContent,
      color: getComputedStyle(root.getElementById('ok')).color,
      scripts: root.querySelectorAll('script').length,
      onerror: root.querySelector('img')?.hasAttribute('onerror'),
      href: root.querySelector('a')?.getAttribute('href'),
      chatColor: getComputedStyle(document.querySelector('.dock-title')).color,
      pwned: window.pwned,
    };
  });
  expect(result).toEqual({
    text: 'safe',
    color: 'rgb(255, 0, 0)',
    scripts: 0,
    onerror: false,
    href: null,
    chatColor: 'rgb(226, 232, 240)',
    pwned: undefined,
  });
  expect(errors).toEqual([]);
});

test('window.surface exposes the same tools as the model', async ({ page }) => {
  await open(page, '/');
  const names = await page.evaluate(() =>
    window.surface.tools().map((t) => t.name)
  );
  expect(names).toEqual(
    expect.arrayContaining([
      'get_surface',
      'create_panel',
      'update_panel',
      'draw',
      'start_stream',
    ])
  );
  const surface = await page.evaluate(() =>
    window.surface.call('get_surface', {})
  );
  expect(JSON.parse(surface.content).chat_area.right).toBeGreaterThan(300);
  await page.getByRole('button', { name: 'Tools' }).click();
  await expect(page.locator('.dock-tools li')).toHaveCount(names.length);
});

test('New clears the conversation and the surface', async ({ page }) => {
  await open(page, '/');
  await runDemo(page);
  await page.getByRole('button', { name: 'New' }).click();
  await expect(panels(page)).toHaveCount(0);
  await expect(page.locator('.msg-assistant')).toHaveCount(0);
});

test('a provider without a key asks for one', async ({ page }) => {
  await open(page, '/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Provider').selectOption('anthropic');
  await page.getByLabel('Message').fill('hello');
  await page.getByLabel('Message').press('Enter');
  await expect(page.locator('.msg-error')).toHaveText(
    'Anthropic (Claude) needs an API key. Add one in settings.'
  );
});

// The whole loop against Claude's Messages API, with the network mocked:
// the request a browser sends, a streamed tool call, the tool running on the
// page, and the follow-up request carrying the result.
test.describe('with the Claude API mocked', () => {
  // The production build's service worker controls the page, and WebKit does
  // not pass requests made under a service worker to page.route.
  test.use({ serviceWorkers: 'block' });

  test('a streamed Claude tool call changes the page', async ({ page }) => {
    const requests = [];
    const sse = (events) =>
      events
        .map(
          ([event, data]) =>
            `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
        )
        .join('');
    await page.route('https://api.anthropic.com/v1/messages', async (route) => {
      const request = route.request();
      requests.push({
        headers: request.headers(),
        body: request.postDataJSON(),
      });
      const first = requests.length === 1;
      const events = first
        ? [
            [
              'message_start',
              {
                type: 'message_start',
                message: { usage: { input_tokens: 100 } },
              },
            ],
            [
              'content_block_start',
              {
                type: 'content_block_start',
                index: 0,
                content_block: {
                  type: 'tool_use',
                  id: 'toolu_1',
                  name: 'create_panel',
                  input: {},
                },
              },
            ],
            [
              'content_block_delta',
              {
                type: 'content_block_delta',
                index: 0,
                delta: {
                  type: 'input_json_delta',
                  partial_json: '{"id":"answer","kind":"markdown",',
                },
              },
            ],
            [
              'content_block_delta',
              {
                type: 'content_block_delta',
                index: 0,
                delta: {
                  type: 'input_json_delta',
                  partial_json: '"markdown":"# Forty-two"}',
                },
              },
            ],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            [
              'message_delta',
              {
                type: 'message_delta',
                delta: { stop_reason: 'tool_use' },
                usage: { output_tokens: 20 },
              },
            ],
            ['message_stop', { type: 'message_stop' }],
          ]
        : [
            [
              'content_block_start',
              {
                type: 'content_block_start',
                index: 0,
                content_block: { type: 'text', text: '' },
              },
            ],
            [
              'content_block_delta',
              {
                type: 'content_block_delta',
                index: 0,
                delta: {
                  type: 'text_delta',
                  text: 'The answer is on the page.',
                },
              },
            ],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            [
              'message_delta',
              { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
            ],
            ['message_stop', { type: 'message_stop' }],
          ];
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'access-control-allow-origin': '*',
        },
        body: sse(events),
      });
    });

    await open(page, '/');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Provider').selectOption('anthropic');
    await page.getByLabel('API key', { exact: true }).fill('sk-ant-test');
    await page.getByLabel('Message').fill('What is the answer?');
    await page.getByRole('button', { name: 'Send' }).click();

    // Checked first so a failure shows what the chat said (e.g. an error).
    await expect(page.locator('.msg-assistant')).toContainText(
      'The answer is on the page.'
    );
    await expect(page.locator('section[data-panel-id="answer"] h1')).toHaveText(
      'Forty-two'
    );
    await expect(page.locator('.msg-assistant')).toContainText(
      'The answer is on the page.'
    );
    expect(requests).toHaveLength(2);
    expect(requests[0].headers['x-api-key']).toBe('sk-ant-test');
    expect(
      requests[0].headers['anthropic-dangerous-direct-browser-access']
    ).toBe('true');
    expect(requests[0].body.model).toBe('claude-opus-5-5');
    expect(requests[0].body.tools.map((t) => t.name)).toContain('create_panel');
    const last = requests[1].body.messages.at(-1);
    expect(last.content[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 'toolu_1',
      is_error: false,
    });
    // The key is not stored unless the user asks.
    expect(
      await page.evaluate(() => JSON.stringify(localStorage))
    ).not.toContain('sk-ant-test');
  });
});

// With HTML-in-Canvas the canvas draws a panel rotated, and the browser keeps
// hit-testing in step with where it was drawn, so the panel stays usable.
test('a rotated panel drawn into the canvas still receives clicks', async ({
  page,
}) => {
  await open(page);
  const mode = await page.locator('surface-canvas').getAttribute('data-mode');
  test.skip(mode !== 'html-in-canvas', 'This browser has no HTML-in-Canvas');
  await page.evaluate(() =>
    window.surface.call('create_panel', {
      id: 'tilted',
      kind: 'html',
      x: 300,
      y: 300,
      w: 200,
      h: 100,
      html: '<button style="width:100%;height:60px">Press</button>',
      effects: { rotate: 20 },
    })
  );
  await expect(page.locator('section[data-panel-id="tilted"]')).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.elementFromPoint(400, 350)?.closest('section')?.dataset
            .panelId
      )
    )
    .toBe('tilted');
});

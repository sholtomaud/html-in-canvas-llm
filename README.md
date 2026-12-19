# HTML-in-Canvas LLM

An experimental interface where an LLM answers by composing the page. The
whole viewport is one canvas; the model places panels of HTML, markdown,
charts and diagrams on it, draws annotations, and streams live data into
charts, all through tool calls. The chat is a narrow column on the side.

The aim is to find out which forms of presentation work when a model can use
the entire surface of a web page, rather than a column of text.

![The offline demo: a headline, a diagram, a streaming chart and a table composed by tool calls](docs/demo.png)

## How it works

- **HTML-in-Canvas.** Where the browser supports
  [HTML-in-Canvas](https://github.com/WICG/html-in-canvas) (a Chromium origin
  trial; on in recent Chromium builds), panels are real HTML elements inside
  one `<canvas content="drawable">`, drawn with `drawElementImage()` between
  the canvas's own layers, with rotation, scale, opacity and blur applied by
  the canvas. Text stays selectable and links clickable. Charts, diagrams and
  annotations are drawn natively on the same canvas. In other browsers the
  same panels are laid over the canvas with CSS. The settings show which mode
  is active; add `?render=dom` to force the fallback.
- **Tools.** The page exposes 13 tools: `get_surface`, `create_panel`,
  `update_panel`, `remove_panel`, `clear_surface`, `arrange_panels`,
  `set_background`, `draw`, `append_data`, `start_stream`, `stop_stream` and
  `fetch_url`. Every input is checked against its JSON Schema before it runs,
  and errors go back to the model so it can correct itself. The same tools
  are available to scripts as `window.surface.call(name, input)` and, where
  the browser supports WebMCP, to browser agents.
- **Providers.** The chat calls the provider's API straight from the browser
  with your own key: Anthropic (Claude), OpenAI, Google Gemini, Ollama, any
  OpenAI-compatible server (OpenRouter, Groq, LM Studio…), and an offline
  demo that needs no key. Replies stream, including thinking where the
  provider returns it and tool arguments as they are generated.

## Quick start

```bash
npm install
npm start
```

Open the printed URL and press **Show me what this can do** to run the
offline demo. To use a real model, open **Settings**, choose a provider,
paste an API key and ask a question.

Keys stay in memory unless you tick "Remember API keys", which stores them
in this browser's `localStorage`. See [SECURITY.md](SECURITY.md).

For Ollama, start it with `OLLAMA_ORIGINS` set to this page's origin so the
browser may call it, and pick a model that supports tools.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Vite dev server |
| `npm run build` | Production build in `dist/` |
| `npm test` | Unit tests (`node --test`, no compile step) |
| `npm run typecheck` / `npm run lint` | TypeScript and oxlint + Prettier |
| `npx playwright test` | End-to-end tests (offline demo and mocked APIs) |
| `npm run boba -- manifest` | Boba's project CLI |

## Project layout

```
src/services/   DOM-free logic, unit-tested: llm/ (providers, SSE, client),
                agent/ (tool loop, system prompt), tools/ (registry, schema),
                surface/ (scene, layout, charts, diagrams, markdown, tools)
src/core/       app.ts (shared scene and tools), surface/ (HTML-in-Canvas
                detection, sanitizer, canvas drawing, streams), Boba core
src/components/ surface-page, surface-canvas, chat-dock, not-found-page
e2e/            Playwright tests
```

Built on [Boba](https://github.com/sholtomaud/boba) and governed with
[agentic-uplift](https://github.com/sholtomaud/agentic-uplift): existing tests
and the verification harness are sealed in `proof-lock.json`. See
[AGENTS.md](AGENTS.md) for the workflow.

## License

MIT

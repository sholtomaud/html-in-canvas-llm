# Security policy

## Reporting a vulnerability

Please do not open a public issue. Report it privately through
[GitHub's private vulnerability reporting](https://github.com/sholtomaud/html-in-canvas-llm/security/advisories/new).

## What this app trusts

- **API keys** are typed into the page by the person using it and sent only
  to the provider they choose. They stay in memory unless the person ticks
  "Remember API keys", which stores them in this browser's `localStorage`.
  Anyone with access to that browser profile can read them there.
- **Model output is untrusted.** HTML from the model is sanitized (scripts,
  event handlers, frames and non-http URLs removed) and rendered inside a
  shadow root, and the Content Security Policy blocks inline scripts and
  outside images and styles. Markdown is escaped before it is formatted.
- `connect-src` allows any `https:` origin and `localhost`, because the
  model can call any LLM endpoint the person configures and can fetch
  public data with `fetch_url` and `start_stream` (no cookies are sent).

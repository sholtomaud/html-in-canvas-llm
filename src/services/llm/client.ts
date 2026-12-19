import { parseSSE } from './sse.ts';
import type {
  ChatRequest,
  Provider,
  ProviderConfig,
  StreamEvent,
} from './types.ts';

export interface StreamOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

async function* bodyChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

function errorMessage(status: number, text: string): string {
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const error = (Array.isArray(json) ? json[0]?.error : json.error) as
      { message?: string } | string | undefined;
    const message = typeof error === 'string' ? error : error?.message;
    if (message) return `HTTP ${status}: ${message}`;
  } catch {
    // Not JSON; fall through to the raw text.
  }
  return `HTTP ${status}: ${text.slice(0, 300) || 'no details'}`;
}

/** Streams one model reply as provider-neutral events. Never throws. */
export async function* streamChat(
  provider: Provider,
  config: ProviderConfig,
  request: ChatRequest,
  options: StreamOptions = {}
): AsyncIterable<StreamEvent> {
  if (provider.needsKey && !config.apiKey) {
    yield {
      type: 'error',
      message: `${provider.label} needs an API key. Add one in settings.`,
    };
    return;
  }
  if (!config.model) {
    yield {
      type: 'error',
      message: `Choose a model for ${provider.label} in settings.`,
    };
    return;
  }
  try {
    if (provider.stream) {
      yield* provider.stream(config, request, options.signal);
      return;
    }
    const { url, init } = provider.buildRequest(config, request);
    const fetchFn = options.fetch ?? fetch;
    const response = await fetchFn(url, { ...init, signal: options.signal });
    if (!response.ok || !response.body) {
      yield {
        type: 'error',
        message: errorMessage(response.status, await response.text()),
      };
      return;
    }
    yield* provider.parse(parseSSE(bodyChunks(response.body)));
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      yield { type: 'done', stopReason: 'other' };
      return;
    }
    yield {
      type: 'error',
      message:
        `${(error as Error)?.message ?? error}. ` +
        'If the network is up, the server may not allow requests from this page (CORS), ' +
        'or a browser extension blocked it.',
    };
  }
}

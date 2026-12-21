// Claude, through the Messages API, called straight from the browser with the
// user's own key. https://platform.claude.com/docs/en/api/messages
import type {
  ChatMessage,
  ChatRequest,
  Provider,
  ProviderConfig,
  SSEMessage,
  StreamEvent,
  Usage,
} from '../types.ts';
import { parseArgs, safeJson, stopFrom, trimSlash } from './json.ts';

type Block = Record<string, unknown> & { type: string };

// Models that support server-side refusal fallbacks (beta): if the model
// declines, the API re-runs the request on a fallback model in the same call.
const FALLBACK_MODELS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5(-\d)?)$/;
// Models older than adaptive thinking.
const NO_ADAPTIVE_THINKING = /^claude-(3|haiku-4|sonnet-4-5|opus-4-[0-5])/;

function toContent(message: ChatMessage): Block[] {
  if (message.role === 'assistant' && message.raw?.provider === 'anthropic') {
    return message.raw.data as Block[];
  }
  return message.parts.map((part): Block => {
    switch (part.type) {
      case 'text':
        return { type: 'text', text: part.text };
      case 'tool_call':
        return {
          type: 'tool_use',
          id: part.id,
          name: part.name,
          input: part.args,
        };
      case 'tool_result':
        return {
          type: 'tool_result',
          tool_use_id: part.id,
          content: part.images?.length
            ? [
                { type: 'text', text: part.content },
                ...part.images.map((image) => ({
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: image.mediaType,
                    data: image.data,
                  },
                })),
              ]
            : part.content,
          is_error: part.isError ?? false,
        };
    }
  });
}

function buildRequest(config: ProviderConfig, request: ChatRequest) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': config.apiKey,
    'anthropic-version': '2023-06-01',
    // Required for CORS: the key is the user's own, typed into this page.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: config.maxTokens ?? 32000,
    stream: true,
    system: request.system,
    messages: request.messages
      .filter((m) => m.parts.length || m.raw)
      .map((m) => ({ role: m.role, content: toContent(m) })),
    tools: request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema,
      // Stream tool input as it is generated (panels can carry long HTML).
      // The agent validates every input against its schema before running it.
      eager_input_streaming: true,
    })),
  };
  if (!NO_ADAPTIVE_THINKING.test(config.model)) {
    body.thinking = { type: 'adaptive', display: 'summarized' };
  }
  if (config.effort) body.output_config = { effort: config.effort };
  if (FALLBACK_MODELS.test(config.model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }
  return {
    url: `${trimSlash(config.baseUrl || anthropic.defaultBaseUrl)}/v1/messages`,
    init: { method: 'POST', headers, body: JSON.stringify(body) },
  };
}

async function* parse(
  events: AsyncIterable<SSEMessage>
): AsyncIterable<StreamEvent> {
  const blocks: Block[] = [];
  const partialJson = new Map<number, string>();
  const usage: Usage = {};
  let stopReason: unknown;

  for await (const { data } of events) {
    const message = safeJson(data);
    if (!message) continue;
    const index = Number(message.index);
    switch (message.type) {
      case 'message_start': {
        const start = message.message as { usage?: { input_tokens?: number } };
        if (start?.usage?.input_tokens !== undefined) {
          usage.inputTokens = start.usage.input_tokens;
        }
        break;
      }
      case 'content_block_start': {
        const block = { ...(message.content_block as Block) };
        blocks[index] = block;
        if (block.type === 'tool_use') {
          partialJson.set(index, '');
          yield {
            type: 'tool_call_start',
            id: String(block.id),
            name: String(block.name),
          };
        }
        break;
      }
      case 'content_block_delta': {
        const block = blocks[index];
        const delta = message.delta as Record<string, string>;
        if (!block || !delta) break;
        if (delta.type === 'text_delta') {
          block.text = String(block.text ?? '') + delta.text;
          yield { type: 'text', text: delta.text };
        } else if (delta.type === 'thinking_delta') {
          block.thinking = String(block.thinking ?? '') + delta.thinking;
          yield { type: 'thinking', text: delta.thinking };
        } else if (delta.type === 'signature_delta') {
          block.signature = String(block.signature ?? '') + delta.signature;
        } else if (delta.type === 'input_json_delta') {
          partialJson.set(
            index,
            (partialJson.get(index) ?? '') + delta.partial_json
          );
          yield {
            type: 'tool_call_delta',
            id: String(block.id),
            partial: delta.partial_json,
          };
        }
        break;
      }
      case 'content_block_stop': {
        const block = blocks[index];
        if (block?.type === 'tool_use') {
          const { args, error } = parseArgs(partialJson.get(index) ?? '');
          block.input = args;
          yield {
            type: 'tool_call',
            id: String(block.id),
            name: String(block.name),
            args,
            ...(error ? { error } : {}),
          };
        }
        break;
      }
      case 'message_delta': {
        const delta = message.delta as { stop_reason?: string };
        if (delta?.stop_reason) stopReason = delta.stop_reason;
        const u = message.usage as { output_tokens?: number } | undefined;
        if (u?.output_tokens !== undefined)
          usage.outputTokens = u.output_tokens;
        break;
      }
      case 'message_stop':
        yield {
          type: 'done',
          stopReason: stopFrom(stopReason, {
            end_turn: 'end',
            stop_sequence: 'end',
            tool_use: 'tool_use',
            max_tokens: 'max_tokens',
            refusal: 'refusal',
          }),
          usage,
          raw: blocks.filter(Boolean),
        };
        return;
      case 'error': {
        const error = message.error as { type?: string; message?: string };
        yield { type: 'error', message: `${error?.type}: ${error?.message}` };
        return;
      }
    }
  }
}

export const anthropic: Provider = {
  id: 'anthropic',
  label: 'Anthropic (Claude)',
  models: [
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-haiku-5-5',
    'claude-fable-5-2',
  ],
  defaultModel: 'claude-opus-5-5',
  defaultBaseUrl: 'https://api.anthropic.com',
  needsKey: true,
  note: 'Uses your own API key from platform.claude.com, sent only to Anthropic.',
  buildRequest,
  parse,
};

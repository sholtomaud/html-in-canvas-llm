// Any server that speaks OpenAI's Chat Completions API: OpenAI itself, and
// local or hosted servers such as Ollama, LM Studio, OpenRouter or Groq.
import type {
  ChatRequest,
  Provider,
  ProviderConfig,
  SSEMessage,
  StreamEvent,
  Usage,
} from '../types.ts';
import { parseArgs, safeJson, stopFrom, trimSlash } from './json.ts';

type Message = Record<string, unknown>;

function toMessages(request: ChatRequest): Message[] {
  const out: Message[] = [{ role: 'system', content: request.system }];
  for (const message of request.messages) {
    const text = message.parts
      .flatMap((p) => (p.type === 'text' ? [p.text] : []))
      .join('\n');
    if (message.role === 'assistant') {
      const calls = message.parts.flatMap((p) =>
        p.type === 'tool_call'
          ? [
              {
                id: p.id,
                type: 'function',
                function: { name: p.name, arguments: JSON.stringify(p.args) },
              },
            ]
          : []
      );
      out.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length ? { tool_calls: calls } : {}),
      });
    } else {
      // Tool messages only carry text, so images follow them in a user
      // message (after all of them: they must directly follow the call).
      const images: Message[] = [];
      for (const part of message.parts) {
        if (part.type === 'tool_result') {
          out.push({
            role: 'tool',
            tool_call_id: part.id,
            content: part.content,
          });
          if (part.images?.length) {
            images.push(
              {
                type: 'text',
                text: `Image returned by ${part.name} (${part.id}):`,
              },
              ...part.images.map((image) => ({
                type: 'image_url',
                image_url: {
                  url: `data:${image.mediaType};base64,${image.data}`,
                },
              }))
            );
          }
        }
      }
      if (images.length) out.push({ role: 'user', content: images });
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

function buildRequest(
  this: Provider,
  config: ProviderConfig,
  request: ChatRequest
) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
  const body: Record<string, unknown> = {
    model: config.model,
    stream: true,
    stream_options: { include_usage: true },
    messages: toMessages(request),
    tools: request.tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    })),
  };
  if (config.maxTokens) body.max_completion_tokens = config.maxTokens;
  if (config.effort && ['low', 'medium', 'high'].includes(config.effort)) {
    body.reasoning_effort = config.effort;
  }
  return {
    url: `${trimSlash(config.baseUrl || this.defaultBaseUrl)}/chat/completions`,
    init: { method: 'POST', headers, body: JSON.stringify(body) },
  };
}

async function* parse(
  events: AsyncIterable<SSEMessage>
): AsyncIterable<StreamEvent> {
  const calls: { id: string; name: string; args: string }[] = [];
  const usage: Usage = {};
  let finish: unknown;

  function* finishCalls(): Generator<StreamEvent> {
    for (const call of calls) {
      if (!call) continue;
      const { args, error } = parseArgs(call.args);
      yield {
        type: 'tool_call',
        id: call.id,
        name: call.name,
        args,
        ...(error ? { error } : {}),
      };
    }
    yield {
      type: 'done',
      stopReason: calls.length
        ? 'tool_use'
        : stopFrom(finish, {
            stop: 'end',
            length: 'max_tokens',
            content_filter: 'refusal',
            tool_calls: 'tool_use',
          }),
      usage,
    };
  }

  for await (const { data } of events) {
    if (data.trim() === '[DONE]') break;
    const chunk = safeJson(data);
    if (!chunk) continue;
    if (chunk.error) {
      const error = chunk.error as { message?: string };
      yield { type: 'error', message: error.message ?? JSON.stringify(error) };
      return;
    }
    const u = chunk.usage as
      { prompt_tokens?: number; completion_tokens?: number } | undefined;
    if (u) {
      usage.inputTokens = u.prompt_tokens;
      usage.outputTokens = u.completion_tokens;
    }
    const choice = (
      chunk.choices as Record<string, unknown>[] | undefined
    )?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finish = choice.finish_reason;
    const delta = (choice.delta ?? {}) as Record<string, unknown>;
    if (typeof delta.content === 'string' && delta.content) {
      yield { type: 'text', text: delta.content };
    }
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === 'string' && reasoning)
      yield { type: 'thinking', text: reasoning };
    for (const tc of (delta.tool_calls ?? []) as Record<string, unknown>[]) {
      const index = Number(tc.index ?? 0);
      const fn = (tc.function ?? {}) as { name?: string; arguments?: string };
      if (!calls[index]) {
        calls[index] = {
          id: String(tc.id ?? `call_${index}`),
          name: fn.name ?? '',
          args: '',
        };
        yield {
          type: 'tool_call_start',
          id: calls[index].id,
          name: calls[index].name,
        };
      }
      if (fn.name && !calls[index].name) calls[index].name = fn.name;
      if (fn.arguments) {
        calls[index].args += fn.arguments;
        yield {
          type: 'tool_call_delta',
          id: calls[index].id,
          partial: fn.arguments,
        };
      }
    }
  }
  yield* finishCalls();
}

export const openai: Provider = {
  id: 'openai',
  label: 'OpenAI',
  models: ['gpt-5.2', 'gpt-5-mini'],
  defaultModel: 'gpt-5.2',
  defaultBaseUrl: 'https://api.openai.com/v1',
  needsKey: true,
  note: 'Chat Completions API. Any model id your account can use works.',
  buildRequest,
  parse,
};

export const openaiCompatible: Provider = {
  ...openai,
  id: 'openai-compatible',
  label: 'OpenAI-compatible (OpenRouter, Groq, LM Studio…)',
  models: [],
  defaultModel: '',
  defaultBaseUrl: 'https://openrouter.ai/api/v1',
  needsKey: false,
  note: 'Set the base URL of any server that speaks the Chat Completions API.',
};

export const ollama: Provider = {
  ...openai,
  id: 'ollama',
  label: 'Ollama (local)',
  models: ['llama3.3', 'qwen3', 'gpt-oss'],
  defaultModel: 'qwen3',
  defaultBaseUrl: 'http://localhost:11434/v1',
  needsKey: false,
  note: 'Start Ollama with OLLAMA_ORIGINS set to this site so the browser may call it. Pick a model that supports tools.',
};

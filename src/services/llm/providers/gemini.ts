// Google Gemini, through the Generative Language API.
import type {
  ChatMessage,
  ChatRequest,
  Part,
  Provider,
  ProviderConfig,
  SSEMessage,
  StreamEvent,
  Usage,
} from '../types.ts';
import { safeJson, trimSlash } from './json.ts';

type GeminiPart = Record<string, unknown>;

function toContent(message: ChatMessage) {
  if (message.role === 'assistant' && message.raw?.provider === 'gemini') {
    return { role: 'model', parts: message.raw.data as GeminiPart[] };
  }
  const parts = message.parts.flatMap((part): GeminiPart[] =>
    part.type === 'tool_result' && part.images?.length
      ? [
          toPart(part),
          ...part.images.map((image) => ({
            inlineData: { mimeType: image.mediaType, data: image.data },
          })),
        ]
      : [toPart(part)]
  );
  return { role: message.role === 'assistant' ? 'model' : 'user', parts };
}

function toPart(part: Part): GeminiPart {
  switch (part.type) {
    case 'text':
      return { text: part.text };
    case 'tool_call':
      return {
        functionCall: { id: part.id, name: part.name, args: part.args },
      };
    case 'tool_result':
      return {
        functionResponse: {
          id: part.id,
          name: part.name,
          response: part.isError
            ? { error: part.content }
            : { result: part.content },
        },
      };
  }
}

function buildRequest(config: ProviderConfig, request: ChatRequest) {
  const base = trimSlash(config.baseUrl || gemini.defaultBaseUrl);
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: request.messages
      .filter((m) => m.parts.length || m.raw)
      .map(toContent),
    tools: [
      {
        functionDeclarations: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parametersJsonSchema: tool.inputSchema,
        })),
      },
    ],
    generationConfig: {
      thinkingConfig: { includeThoughts: true },
      ...(config.maxTokens ? { maxOutputTokens: config.maxTokens } : {}),
    },
  };
  return {
    url: `${base}/models/${encodeURIComponent(config.model)}:streamGenerateContent?alt=sse`,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': config.apiKey,
      },
      body: JSON.stringify(body),
    },
  };
}

async function* parse(
  events: AsyncIterable<SSEMessage>
): AsyncIterable<StreamEvent> {
  const raw: GeminiPart[] = [];
  const usage: Usage = {};
  let finish = '';
  let calls = 0;

  for await (const { data } of events) {
    const chunk = safeJson(data);
    if (!chunk) continue;
    if (chunk.error) {
      const error = chunk.error as { message?: string };
      yield { type: 'error', message: error.message ?? JSON.stringify(error) };
      return;
    }
    const meta = chunk.usageMetadata as
      { promptTokenCount?: number; candidatesTokenCount?: number } | undefined;
    if (meta) {
      usage.inputTokens = meta.promptTokenCount;
      usage.outputTokens = meta.candidatesTokenCount;
    }
    const candidate = (
      chunk.candidates as Record<string, unknown>[] | undefined
    )?.[0];
    if (!candidate) continue;
    if (typeof candidate.finishReason === 'string')
      finish = candidate.finishReason;
    const parts = ((candidate.content as { parts?: GeminiPart[] })?.parts ??
      []) as GeminiPart[];
    for (const part of parts) {
      raw.push(part);
      if (typeof part.text === 'string') {
        yield { type: part.thought ? 'thinking' : 'text', text: part.text };
      }
      const call = part.functionCall as
        | { id?: string; name: string; args?: Record<string, unknown> }
        | undefined;
      if (call) {
        const id = call.id ?? `call_${++calls}`;
        if (!call.id) part.functionCall = { ...call, id };
        else calls++;
        yield { type: 'tool_call_start', id, name: call.name };
        yield { type: 'tool_call', id, name: call.name, args: call.args ?? {} };
      }
    }
  }
  yield {
    type: 'done',
    stopReason: calls
      ? 'tool_use'
      : finish === 'MAX_TOKENS'
        ? 'max_tokens'
        : ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(finish)
          ? 'refusal'
          : 'end',
    usage,
    raw,
  };
}

export const gemini: Provider = {
  id: 'gemini',
  label: 'Google Gemini',
  models: [
    'gemini-3-pro-preview',
    'gemini-3-flash-preview',
    'gemini-2.5-flash',
  ],
  defaultModel: 'gemini-3-flash-preview',
  defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  needsKey: true,
  note: 'Uses a key from Google AI Studio.',
  buildRequest,
  parse,
};

// Provider-neutral shapes for talking to an LLM. Every provider adapter
// translates these to and from its own wire format, so the agent loop, the
// chat UI and the tools never see a provider's JSON.

/** The subset of JSON Schema that tools use to describe their input. */
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: (string | number)[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  /** Any of these shapes is accepted (e.g. a number or a "50%" string). */
  anyOf?: JsonSchema[];
}

/** A function the model may call. */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

export interface TextPart {
  type: 'text';
  text: string;
}
export interface ToolCallPart {
  type: 'tool_call';
  id: string;
  name: string;
  args: Record<string, unknown>;
}
/** A base64-encoded image, e.g. a snapshot of the surface. */
export interface ToolImage {
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
}
export interface ToolResultPart {
  type: 'tool_result';
  id: string;
  name: string;
  content: string;
  isError?: boolean;
  /** Images the tool returned, for models that can see them. */
  images?: ToolImage[];
}
export type Part = TextPart | ToolCallPart | ToolResultPart;

export interface ChatMessage {
  role: 'user' | 'assistant';
  parts: Part[];
  /**
   * The assistant turn exactly as the provider returned it. Some providers
   * require parts of a turn (thinking blocks, thought signatures) to be sent
   * back unchanged, so an adapter replays this instead of `parts` when the
   * turn came from the same provider.
   */
  raw?: { provider: string; data: unknown };
}

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolSpec[];
}

/** What the user chose in settings for one provider. */
export interface ProviderConfig {
  model: string;
  apiKey: string;
  /** Overrides the provider's default endpoint (proxies, local servers). */
  baseUrl?: string;
  maxTokens?: number;
  /** Reasoning effort, for providers that support it. */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
}

export type StopReason =
  | 'end'
  | 'tool_use'
  | 'max_tokens'
  | 'refusal'
  /** The model tried to call a function but the provider could not parse it. */
  | 'malformed_call'
  | 'other';

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
}

/** One event of a streamed reply, in the order the model produced it. */
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_call_start'; id: string; name: string }
  | { type: 'tool_call_delta'; id: string; partial: string }
  | {
      type: 'tool_call';
      id: string;
      name: string;
      args: Record<string, unknown>;
      /** Set when the arguments were not valid JSON. */
      error?: string;
    }
  | {
      type: 'done';
      stopReason: StopReason;
      raw?: unknown;
      usage?: Usage;
      /** The provider's explanation, e.g. of a malformed call. */
      detail?: string;
    }
  | { type: 'error'; message: string };

/** One server-sent event. */
export interface SSEMessage {
  event?: string;
  data: string;
}

export interface HttpRequest {
  url: string;
  init: RequestInit;
}

export interface Provider {
  id: string;
  label: string;
  /** Shown in settings; the model field accepts any id. */
  models: string[];
  defaultModel: string;
  defaultBaseUrl: string;
  needsKey: boolean;
  /** A line shown under the provider in settings. */
  note?: string;
  buildRequest(config: ProviderConfig, request: ChatRequest): HttpRequest;
  parse(events: AsyncIterable<SSEMessage>): AsyncIterable<StreamEvent>;
  /**
   * Providers that don't speak HTTP (the offline demo) stream directly.
   * When present, `buildRequest` and `parse` are not used.
   */
  stream?(
    config: ProviderConfig,
    request: ChatRequest,
    signal?: AbortSignal
  ): AsyncIterable<StreamEvent>;
}

import { streamChat } from '../llm/client.ts';
import type {
  ChatMessage,
  Part,
  Provider,
  ProviderConfig,
  StreamEvent,
  ToolImage,
  ToolResultPart,
  Usage,
} from '../llm/types.ts';
import type { ToolRegistry } from '../tools/registry.ts';

export type AgentEvent =
  | { type: 'step'; step: number }
  | Extract<
      StreamEvent,
      { type: 'text' | 'thinking' | 'tool_call_start' | 'tool_call_delta' }
    >
  | {
      type: 'tool_call';
      id: string;
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      content: string;
      isError: boolean;
      images?: ToolImage[];
    }
  | { type: 'usage'; usage: Usage }
  | { type: 'error'; message: string }
  | {
      type: 'done';
      reason:
        'end' | 'max_steps' | 'max_tokens' | 'refusal' | 'aborted' | 'error';
    };

export interface AgentOptions {
  tools: ToolRegistry;
  /** Read before every request, so it can describe the current page. */
  system: () => string;
  fetch?: typeof fetch;
  /** Requests per user message, counting each tool round trip. */
  maxSteps?: number;
}

/**
 * The tool-use loop: sends the conversation, runs the tools the model asks
 * for, sends their results back, and repeats until the model answers without
 * calling a tool. Provider-neutral; the provider adapters do the translation.
 */
export class Agent {
  history: ChatMessage[] = [];
  #options: AgentOptions;

  constructor(options: AgentOptions) {
    this.#options = options;
  }

  reset(): void {
    this.history = [];
  }

  async send(
    text: string,
    provider: Provider,
    config: ProviderConfig,
    onEvent: (event: AgentEvent) => void,
    signal?: AbortSignal
  ): Promise<void> {
    this.history.push({ role: 'user', parts: [{ type: 'text', text }] });
    const maxSteps = this.#options.maxSteps ?? 24;

    for (let step = 1; step <= maxSteps; step++) {
      onEvent({ type: 'step', step });
      const parts: Part[] = [];
      const broken = new Map<string, string>();
      let done: Extract<StreamEvent, { type: 'done' }> | undefined;

      const stream = streamChat(
        provider,
        config,
        {
          system: this.#options.system(),
          messages: this.history,
          tools: this.#options.tools.specs(),
        },
        { fetch: this.#options.fetch, signal }
      );
      for await (const event of stream) {
        if (event.type === 'text') {
          const last = parts.at(-1);
          if (last?.type === 'text') last.text += event.text;
          else parts.push({ type: 'text', text: event.text });
          onEvent(event);
        } else if (event.type === 'tool_call') {
          parts.push({
            type: 'tool_call',
            id: event.id,
            name: event.name,
            args: event.args,
          });
          if (event.error) broken.set(event.id, event.error);
          onEvent({
            type: 'tool_call',
            id: event.id,
            name: event.name,
            args: event.args,
          });
        } else if (event.type === 'error') {
          onEvent(event);
          onEvent({ type: 'done', reason: 'error' });
          return;
        } else if (event.type === 'done') {
          done = event;
        } else {
          onEvent(event);
        }
      }
      if (done?.usage) onEvent({ type: 'usage', usage: done.usage });

      const calls = parts.filter((p) => p.type === 'tool_call');
      if (parts.length || done?.raw) {
        this.history.push({
          role: 'assistant',
          parts,
          ...(done?.raw
            ? { raw: { provider: provider.id, data: done.raw } }
            : {}),
        });
      }

      if (calls.length) {
        const results: ToolResultPart[] = [];
        for (const call of calls) {
          let result: {
            content: string;
            isError: boolean;
            images?: ToolImage[];
          };
          if (signal?.aborted) {
            result = {
              content: 'Cancelled by the user before this tool ran.',
              isError: true,
            };
          } else if (broken.has(call.id)) {
            result = {
              content: `${broken.get(call.id)} The tool did not run. Send the call again with complete arguments; split large content into several calls.`,
              isError: true,
            };
          } else {
            result = await this.#options.tools.call(call.name, call.args);
          }
          results.push({
            type: 'tool_result',
            id: call.id,
            name: call.name,
            ...result,
          });
          onEvent({
            type: 'tool_result',
            id: call.id,
            name: call.name,
            ...result,
          });
        }
        this.history.push({ role: 'user', parts: results });
      }

      if (signal?.aborted) {
        onEvent({ type: 'done', reason: 'aborted' });
        return;
      }
      if (!calls.length) {
        const reason =
          done?.stopReason === 'max_tokens'
            ? 'max_tokens'
            : done?.stopReason === 'refusal'
              ? 'refusal'
              : 'end';
        onEvent({ type: 'done', reason });
        return;
      }
    }
    onEvent({ type: 'done', reason: 'max_steps' });
  }
}

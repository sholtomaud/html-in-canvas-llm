import { BaseComponent } from '../../core/base-component.ts';
import { layout, renderMode, scene, streams, tools } from '../../core/app.ts';
import { Agent, type AgentEvent } from '../../services/agent/agent.ts';
import { systemPrompt } from '../../services/agent/prompt.ts';
import { getProvider, providers } from '../../services/llm/providers/index.ts';
import type { ProviderConfig } from '../../services/llm/types.ts';
import {
  configFor,
  loadSettings,
  saveSettings,
  type Settings,
} from '../../services/settings.ts';
import { renderMarkdown } from '../../services/surface/markdown.ts';
import template from './chat-dock.html?raw';
import style from './chat-dock.css?raw';

const short = (value: unknown, max = 4000) => {
  const text =
    typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return text.length > max
    ? `${text.slice(0, max)}\n… (${text.length - max} more characters)`
    : text;
};

/** The chat: settings, the conversation, and the agent loop that runs it. */
export class ChatDockComponent extends BaseComponent {
  static tagName = 'chat-dock';

  #settings: Settings = loadSettings(localStorage);
  #agent = new Agent({
    tools,
    system: () => systemPrompt(this.#settings.instructions),
  });
  #controller: AbortController | null = null;
  #messages!: HTMLOListElement;
  #form!: HTMLFormElement;
  #composer!: HTMLFormElement;
  #input!: HTMLTextAreaElement;
  #turnTokens = { input: 0, output: 0 };

  constructor() {
    super(template, style);
  }

  init() {
    this.#messages = this.querySelector('.dock-messages')!;
    this.#form = this.querySelector('.dock-settings')!;
    this.#composer = this.querySelector('.dock-composer')!;
    this.#input = this.#composer.querySelector('textarea')!;

    const select = this.#form.elements.namedItem(
      'provider'
    ) as HTMLSelectElement;
    select.replaceChildren(...providers.map((p) => new Option(p.label, p.id)));
    this.#fillSettings();
    this.#renderTools();
    (this.querySelector('[data-field="mode"]') as HTMLElement).textContent =
      renderMode() === 'html-in-canvas'
        ? 'HTML-in-Canvas'
        : 'DOM fallback (HTML-in-Canvas not available)';

    this.#form.addEventListener('input', (event) => this.#readSettings(event));
    this.#form.addEventListener('submit', (event) => event.preventDefault());
    this.#composer.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#send(this.#input.value);
    });
    this.#input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.#send(this.#input.value);
      }
    });
    this.delegate('click', '[data-prompt]', (_event, button) =>
      this.#send(button.dataset.prompt ?? '')
    );
    this.delegate('click', '[data-action]', (_event, button) =>
      this.#action(button.dataset.action ?? '', button)
    );
    this.#setReserved();
    this.#status();
  }

  #action(action: string, button: HTMLElement) {
    const toggle = (selector: string) => {
      const panel = this.querySelector<HTMLElement>(selector)!;
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
    };
    if (action === 'settings') toggle('.dock-settings');
    else if (action === 'tools') toggle('.dock-tools');
    else if (action === 'stop') this.#controller?.abort();
    else if (action === 'new') {
      this.#controller?.abort();
      this.#agent.reset();
      this.#messages.replaceChildren();
      streams.stop();
      scene.clear();
      (this.querySelector('.dock-suggestions') as HTMLElement).hidden = false;
      this.#input.focus();
    } else if (action === 'hide' || action === 'show') {
      this.toggleAttribute('data-hidden', action === 'hide');
      (this.querySelector('.dock-tab') as HTMLElement).hidden =
        action === 'show';
      this.#setReserved();
    }
  }

  #setReserved() {
    layout.reservedRight = this.hasAttribute('data-hidden')
      ? 0
      : this.querySelector('.dock')!.getBoundingClientRect().width + 24;
  }

  #fillSettings() {
    const f = this.#form.elements;
    const provider = getProvider(this.#settings.providerId);
    const config = configFor(this.#settings, provider.id);
    (f.namedItem('provider') as HTMLSelectElement).value = provider.id;
    (f.namedItem('model') as HTMLInputElement).value = config.model;
    (f.namedItem('model') as HTMLInputElement).placeholder =
      provider.defaultModel || 'model id';
    (f.namedItem('apiKey') as HTMLInputElement).value = config.apiKey;
    (f.namedItem('baseUrl') as HTMLInputElement).value = config.baseUrl ?? '';
    (f.namedItem('baseUrl') as HTMLInputElement).placeholder =
      provider.defaultBaseUrl;
    (f.namedItem('effort') as HTMLSelectElement).value =
      config.effort ?? 'medium';
    (f.namedItem('rememberKeys') as HTMLInputElement).checked =
      this.#settings.rememberKeys;
    (f.namedItem('instructions') as HTMLTextAreaElement).value =
      this.#settings.instructions;
    (this.querySelector('[data-field="key"]') as HTMLElement).hidden =
      provider.id === 'demo';
    (this.querySelector('[data-field="note"]') as HTMLElement).textContent =
      provider.note ?? '';
    this.querySelector('#model-options')!.replaceChildren(
      ...provider.models.map((m) => new Option(m, m))
    );
  }

  #readSettings(event: Event) {
    const f = this.#form.elements;
    const value = (name: string) =>
      (f.namedItem(name) as HTMLInputElement).value;
    const target = event.target as HTMLElement;
    if (target.getAttribute('name') === 'provider') {
      this.#settings.providerId = value('provider');
      this.#fillSettings();
    } else {
      const config: Partial<ProviderConfig> = {
        model: value('model').trim(),
        apiKey: value('apiKey').trim(),
        baseUrl: value('baseUrl').trim(),
        effort: value('effort') as ProviderConfig['effort'],
      };
      this.#settings.providers[this.#settings.providerId] = config;
      this.#settings.rememberKeys = (
        f.namedItem('rememberKeys') as HTMLInputElement
      ).checked;
      this.#settings.instructions = value('instructions');
    }
    saveSettings(localStorage, this.#settings);
    this.#status();
  }

  #renderTools() {
    const list = this.querySelector('.dock-tools ul')!;
    list.replaceChildren(
      ...tools.specs().map((spec) => {
        const li = document.createElement('li');
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        const code = document.createElement('code');
        code.textContent = spec.name;
        summary.append(code, ` ${spec.description.split('. ')[0]}.`);
        const pre = document.createElement('pre');
        pre.textContent = JSON.stringify(spec.inputSchema, null, 2);
        details.append(summary, pre);
        li.append(details);
        return li;
      })
    );
  }

  #status(extra = '') {
    const provider = getProvider(this.#settings.providerId);
    const config = configFor(this.#settings, provider.id);
    const tokens =
      this.#turnTokens.input || this.#turnTokens.output
        ? ` · ${this.#turnTokens.input} in / ${this.#turnTokens.output} out`
        : '';
    (this.querySelector('[data-field="status"]') as HTMLElement).textContent =
      `${provider.label} · ${config.model}${tokens}${extra}`;
  }

  #append<K extends keyof HTMLElementTagNameMap>(
    parent: HTMLElement,
    tag: K,
    className: string
  ) {
    const element = document.createElement(tag);
    element.className = className;
    parent.append(element);
    return element;
  }

  #scroll() {
    const m = this.#messages;
    if (m.scrollHeight - m.scrollTop - m.clientHeight < 120)
      m.scrollTop = m.scrollHeight;
  }

  async #send(text: string) {
    text = text.trim();
    if (!text || this.#controller) return;
    this.#input.value = '';
    (this.querySelector('.dock-suggestions') as HTMLElement).hidden = true;
    this.#append(this.#messages, 'li', 'msg-user').textContent = text;
    const turn = this.#append(this.#messages, 'li', 'msg-assistant');
    this.#messages.scrollTop = this.#messages.scrollHeight;

    const provider = getProvider(this.#settings.providerId);
    const config = configFor(this.#settings, provider.id);
    this.#controller = new AbortController();
    const stop = this.querySelector<HTMLElement>('[data-action="stop"]')!;
    stop.hidden = false;
    this.#turnTokens = { input: 0, output: 0 };

    let textEl: HTMLElement | null = null;
    let textSource = '';
    let thinkingEl: HTMLElement | null = null;
    let frame = 0;
    const toolEls = new Map<string, HTMLDetailsElement>();
    const renderText = () => {
      frame = 0;
      if (textEl) textEl.innerHTML = renderMarkdown(textSource); // escaped by the renderer
      this.#scroll();
    };

    const onEvent = (event: AgentEvent) => {
      switch (event.type) {
        case 'step':
          textEl = null;
          thinkingEl = null;
          textSource = '';
          this.#status(` · step ${event.step}`);
          break;
        case 'text':
          if (!textEl) {
            textEl = this.#append(turn, 'div', 'msg-text');
            textSource = '';
          }
          textSource += event.text;
          frame ||= requestAnimationFrame(renderText);
          break;
        case 'thinking': {
          if (!thinkingEl) {
            const details = this.#append(turn, 'details', 'msg-thinking');
            details.append(
              Object.assign(document.createElement('summary'), {
                textContent: 'Thinking',
              })
            );
            thinkingEl = this.#append(details, 'div', '');
          }
          thinkingEl.textContent += event.text;
          break;
        }
        case 'tool_call_start':
        case 'tool_call': {
          textEl = null;
          let details = toolEls.get(event.id);
          if (!details) {
            details = this.#append(turn, 'details', 'msg-tool');
            details.dataset.state = 'running';
            details.dataset.tool = event.name;
            details.append(
              Object.assign(document.createElement('summary'), {
                textContent: event.name,
              })
            );
            toolEls.set(event.id, details);
          }
          if (event.type === 'tool_call') {
            const pre = document.createElement('pre');
            pre.textContent = short(event.args);
            details.append(pre);
          }
          this.#scroll();
          break;
        }
        case 'tool_result': {
          const details = toolEls.get(event.id);
          if (details) {
            details.dataset.state = event.isError ? 'error' : 'ok';
            const pre = document.createElement('pre');
            pre.textContent = short(event.content, 2000);
            details.append(pre);
            if (event.isError) details.open = true;
          }
          break;
        }
        case 'usage':
          this.#turnTokens.input += event.usage.inputTokens ?? 0;
          this.#turnTokens.output += event.usage.outputTokens ?? 0;
          break;
        case 'error':
          this.#append(turn, 'p', 'msg-error').textContent = event.message;
          break;
        case 'notice':
          textEl = null;
          this.#append(turn, 'p', 'msg-notice').textContent = event.message;
          break;
        case 'done': {
          const notes: Record<string, string> = {
            max_steps:
              'Stopped after the step limit. Send another message to continue.',
            max_tokens: 'The reply hit the output limit and was cut off.',
            refusal: 'The model declined this request.',
            aborted: 'Stopped.',
          };
          if (notes[event.reason])
            this.#append(turn, 'p', 'msg-error').textContent =
              notes[event.reason];
          break;
        }
      }
    };

    try {
      await this.#agent.send(
        text,
        provider,
        config,
        onEvent,
        this.#controller.signal
      );
    } finally {
      if (frame) cancelAnimationFrame(frame);
      renderText();
      this.#controller = null;
      stop.hidden = true;
      this.#status();
    }
  }
}

if (!customElements.get(ChatDockComponent.tagName)) {
  customElements.define(ChatDockComponent.tagName, ChatDockComponent);
}

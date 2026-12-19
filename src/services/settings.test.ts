import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  loadSettings,
  saveSettings,
  configFor,
  type KeyValueStore,
} from './settings.ts';

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('settings', () => {
  test('defaults to the offline demo', () => {
    const settings = loadSettings(memory());
    assert.strictEqual(settings.providerId, 'demo');
    assert.strictEqual(settings.rememberKeys, false);
  });

  test('round-trips through storage', () => {
    const store = memory();
    const settings = loadSettings(store);
    settings.providerId = 'anthropic';
    settings.providers.anthropic = {
      model: 'claude-opus-5-5',
      apiKey: 'sk',
      effort: 'high',
    };
    settings.rememberKeys = true;
    saveSettings(store, settings);
    assert.deepStrictEqual(loadSettings(store), settings);
  });

  test('does not store keys unless asked', () => {
    const store = memory();
    const settings = loadSettings(store);
    settings.providers.openai = { model: 'm', apiKey: 'secret' };
    saveSettings(store, settings);
    assert.ok(![...store.data.values()].join('').includes('secret'));
  });

  test('survives corrupt storage', () => {
    const store = memory();
    store.setItem('html-in-canvas-llm:settings', '{not json');
    assert.strictEqual(loadSettings(store).providerId, 'demo');
  });

  test('configFor fills in the provider defaults', () => {
    const settings = loadSettings(memory());
    assert.deepStrictEqual(configFor(settings, 'anthropic'), {
      model: 'claude-opus-5-5',
      apiKey: '',
      baseUrl: '',
      effort: 'medium',
    });
  });
});

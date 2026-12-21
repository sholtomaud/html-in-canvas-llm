import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  SHADERS,
  SHADER_NAMES,
  VERTEX_SHADER,
  fragmentSource,
  isShader,
} from './shaders.ts';

describe('shaders', () => {
  test('every shader has a description and a complete fragment source', () => {
    assert.ok(SHADER_NAMES.length >= 5);
    for (const name of SHADER_NAMES) {
      const def = SHADERS[name];
      assert.ok(def.description.length > 20, name);
      const source = fragmentSource(name);
      assert.match(source, /precision mediump float;/);
      assert.match(source, /uniform sampler2D u_image;/);
      assert.match(source, /void main\(\)/);
      assert.match(source, /gl_FragColor/);
      // Balanced braces: a cheap guard against a broken edit.
      assert.strictEqual(
        source.split('{').length,
        source.split('}').length,
        name
      );
      if (def.animated) assert.match(def.source, /u_time/, name);
    }
  });

  test('the vertex shader passes texture coordinates', () => {
    assert.match(VERTEX_SHADER, /varying vec2 v_uv;/);
  });

  test('isShader only accepts known names', () => {
    assert.strictEqual(isShader('crt'), true);
    assert.strictEqual(isShader('toString'), false);
    assert.strictEqual(isShader(3), false);
  });
});

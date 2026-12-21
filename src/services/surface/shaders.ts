// Fragment shaders the canvas can run over a live HTML panel. The panel is
// drawn into the canvas, its pixels go to WebGL as a texture, and the shader's
// output is drawn back in its place, every frame for animated ones. The DOM
// has no way to do this to live HTML; it is the clearest thing HTML-in-Canvas
// adds. The sources are plain strings so they are listed and checked here,
// away from the browser code that compiles them.

export interface ShaderDef {
  /** For the model: what it looks like and when to use it. */
  description: string;
  /** Redrawn every frame (uses u_time). */
  animated: boolean;
  /**
   * GLSL ES 1.0 body. Inputs: v_uv, u_image (premultiplied alpha), u_time,
   * u_strength, u_size. Output must be premultiplied too.
   */
  source: string;
}

export const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const HEADER = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform float u_time;
uniform float u_strength;
uniform vec2 u_size;
float hash(float n) { return fract(sin(n) * 43758.5453); }
`;

export const SHADERS = {
  ripple: {
    description:
      'Water ripples spreading from the centre; the panel stays readable. Good for calm emphasis.',
    animated: true,
    source: `
void main() {
  vec2 c = v_uv - 0.5;
  float d = length(c * vec2(u_size.x / u_size.y, 1.0));
  vec2 dir = d > 0.0 ? c / d : vec2(0.0);
  float wave = sin(d * 40.0 - u_time * 4.0) * 0.006 * u_strength;
  gl_FragColor = texture2D(u_image, v_uv + dir * wave);
}`,
  },
  wave: {
    description:
      'A gentle flag-like wave across the panel. Good for banners and headlines.',
    animated: true,
    source: `
void main() {
  vec2 uv = v_uv;
  uv.y += sin(uv.x * 10.0 + u_time * 2.5) * 0.012 * u_strength;
  uv.x += sin(uv.y * 8.0 + u_time * 1.7) * 0.006 * u_strength;
  gl_FragColor = texture2D(u_image, uv);
}`,
  },
  crt: {
    description:
      'An old CRT monitor: curved glass, scanlines, colour fringes and a vignette. Good for retro or terminal content.',
    animated: true,
    source: `
void main() {
  vec2 c = v_uv * 2.0 - 1.0;
  c *= 1.0 + 0.08 * u_strength * dot(c, c);
  vec2 uv = c * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float split = 0.0025 * u_strength;
  vec4 base = texture2D(u_image, uv);
  float r = texture2D(u_image, uv + vec2(split, 0.0)).r;
  float b = texture2D(u_image, uv - vec2(split, 0.0)).b;
  float scan = 0.82 + 0.18 * sin(uv.y * u_size.y * 1.4 - u_time * 6.0);
  float vignette = 1.0 - 0.35 * u_strength * dot(c, c);
  gl_FragColor = vec4(vec3(r, base.g, b) * scan * vignette, base.a);
  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(base.a));
}`,
  },
  glitch: {
    description:
      'Digital glitch: slices jump sideways and colour channels split, in bursts. Good for errors, alerts or drama; use sparingly.',
    animated: true,
    source: `
void main() {
  float t = floor(u_time * 12.0);
  float band = floor(v_uv.y * 24.0);
  float burst = step(0.75, hash(t * 1.7));
  float shift = (hash(band + t) - 0.5) * 0.08 * u_strength * burst *
    step(0.6, hash(band * 3.1 + t));
  vec2 uv = vec2(v_uv.x + shift, v_uv.y);
  float split = 0.01 * u_strength * burst;
  vec4 base = texture2D(u_image, uv);
  float r = texture2D(u_image, uv + vec2(split, 0.0)).r;
  float b = texture2D(u_image, uv - vec2(split, 0.0)).b;
  gl_FragColor = vec4(r, base.g, b, max(base.a, max(r, b) * base.a));
}`,
  },
  pixelate: {
    description:
      'Chunky pixels; strength sets the block size. Animate strength down to reveal content.',
    animated: false,
    source: `
void main() {
  float block = max(1.0, 12.0 * u_strength);
  vec2 cells = u_size / block;
  vec2 uv = (floor(v_uv * cells) + 0.5) / cells;
  gl_FragColor = texture2D(u_image, uv);
}`,
  },
  hologram: {
    description:
      'A flickering cyan hologram with moving scanlines. Good for sci-fi, future or "projected" content.',
    animated: true,
    source: `
void main() {
  vec2 uv = v_uv;
  uv.x += (hash(floor(uv.y * 80.0) + floor(u_time * 20.0)) - 0.5) * 0.004 * u_strength;
  vec4 base = texture2D(u_image, uv);
  // Pixels are premultiplied: work on the straight colour, then multiply back.
  vec3 rgb = base.a > 0.0 ? base.rgb / base.a : vec3(0.0);
  float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
  vec3 tint = mix(rgb, vec3(0.3, 0.9, 1.0) * (0.35 + luma), 0.7 * min(1.0, u_strength));
  float lines = 0.75 + 0.25 * sin((uv.y + u_time * 0.08) * u_size.y * 0.9);
  float flicker = 0.92 + 0.08 * hash(floor(u_time * 15.0));
  float alpha = base.a * (0.85 + 0.15 * lines);
  gl_FragColor = vec4(min(tint * lines * flicker, vec3(1.0)) * alpha, alpha);
}`,
  },
} satisfies Record<string, ShaderDef>;

export type ShaderName = keyof typeof SHADERS;
export const SHADER_NAMES = Object.keys(SHADERS) as ShaderName[];

export function fragmentSource(name: ShaderName): string {
  return HEADER + SHADERS[name].source;
}

export function isShader(name: unknown): name is ShaderName {
  return typeof name === 'string' && Object.hasOwn(SHADERS, name);
}

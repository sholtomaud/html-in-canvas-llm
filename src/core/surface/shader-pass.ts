// Runs the fragment shaders in services/surface/shaders.ts over a region of
// pixels. The surface draws a panel into its canvas, copies those pixels
// here as a texture, and draws the result back: the panel's live HTML goes
// through WebGL without leaving the DOM.
import {
  VERTEX_SHADER,
  fragmentSource,
  type ShaderName,
} from '../../services/surface/shaders.ts';

export class ShaderPass {
  readonly canvas: HTMLCanvasElement;
  #gl: WebGLRenderingContext;
  #programs = new Map<ShaderName, WebGLProgram | null>();
  #texture: WebGLTexture;
  #buffer: WebGLBuffer;

  /** Returns undefined where WebGL is unavailable. */
  static create(): ShaderPass | undefined {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', {
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    return gl ? new ShaderPass(canvas, gl) : undefined;
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
    this.canvas = canvas;
    this.#gl = gl;
    this.#buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    this.#texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  /** Compiles a shader; returns an error message, or undefined if it works. */
  check(name: ShaderName): string | undefined {
    try {
      return this.#program(name) ? undefined : 'did not link';
    } catch (error) {
      return String(error);
    }
  }

  #program(name: ShaderName): WebGLProgram | null {
    if (this.#programs.has(name)) return this.#programs.get(name)!;
    const gl = this.#gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`);
      return shader;
    };
    let program: WebGLProgram | null = null;
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(
        program,
        compile(gl.FRAGMENT_SHADER, fragmentSource(name))
      );
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(`${name}: ${gl.getProgramInfoLog(program)}`);
    } catch (error) {
      this.#programs.set(name, null);
      throw error;
    }
    this.#programs.set(name, program);
    return program;
  }

  /**
   * Draws `source` through the shader into this pass's canvas, sized
   * width x height device pixels. Returns false if the shader can't run.
   */
  render(
    source: TexImageSource,
    width: number,
    height: number,
    name: ShaderName,
    time: number,
    strength: number
  ): boolean {
    let program: WebGLProgram | null;
    try {
      program = this.#program(name);
    } catch (error) {
      console.warn('Shader failed to compile', error);
      return false;
    }
    if (!program) return false;
    const gl = this.#gl;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    const position = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(gl.getUniformLocation(program, 'u_image'), 0);
    gl.uniform1f(gl.getUniformLocation(program, 'u_time'), time);
    gl.uniform1f(gl.getUniformLocation(program, 'u_strength'), strength);
    gl.uniform2f(gl.getUniformLocation(program, 'u_size'), width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }
}

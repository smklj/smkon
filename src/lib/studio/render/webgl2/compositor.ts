/**
 * Compositor WebGL2 do Content Studio (M1).
 *
 * - Cada camada é uma textura RGBA8 (sRGB, pré-multiplicada no upload) desenhada como um
 *   quadrilátero com a matriz local → documento → recorte; mover/girar não rasteriza de novo.
 * - Acumulador em RGBA16F (luz linear sem faixas) quando o navegador permite renderizar em
 *   meio-float; senão RGBA8 e só o espaço "srgb".
 * - Normal usa a mesclagem do hardware (ONE, ONE_MINUS_SRC_ALPHA). Os outros 15 modos copiam
 *   só a área da camada do acumulador para um buffer de fundo e resolvem a fórmula no shader.
 * - Grupos isolados ganham buffer próprio (pool reaproveitado) e entram no pai como uma camada.
 * - Saída: tela (pré-multiplicada, sRGB ou Display P3) ou leitura RGBA8 em alfa reto (exportação).
 *
 * Roda igual na thread principal ou num Worker com OffscreenCanvas.
 */
import type { BlendMode } from "../../document/types.ts";
import { intersect, transformRect, unitQuadToClip, type Rect } from "../affine.ts";
import { BLEND_MODE_INDEX } from "../blend.ts";
import type { OutputColorSpace, WorkingSpace } from "../color.ts";
import type { FrameNode, FrameSpec } from "../frame.ts";
import { FULLSCREEN_VERTEX, LAYER_FRAGMENT, LAYER_VERTEX, PRESENT_FRAGMENT } from "../shaders.ts";

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export type CompositorCapabilities = {
  renderer: string;
  maxTextureSize: number;
  maxRenderbufferSize: number;
  /** Acumulador em meio-float (necessário para luz linear sem faixas). */
  floatTargets: boolean;
  /** Medição de tempo de GPU (EXT_disjoint_timer_query_webgl2). */
  timerQuery: boolean;
  /** drawingBufferColorSpace = "display-p3" aceito. */
  displayP3: boolean;
};

export type FrameStats = {
  /** Tempo de CPU para montar e enviar o quadro. */
  cpuMs: number;
  /** Último tempo de GPU disponível (a medição chega com 1–3 quadros de atraso), ou null. */
  gpuMs: number | null;
  layers: number;
  /** Camadas que precisaram copiar o fundo (modos diferentes de Normal). */
  blendCopies: number;
  /** Itens do início reaproveitados do cache do fundo (0 = quadro inteiro desenhado). */
  cachedItems: number;
  groups: number;
  /** Chaves pedidas no quadro sem textura carregada. */
  missing: string[];
  textureBytes: number;
};

/** Pixels em alfa reto, de cima para baixo (ImageData, leitura de PNG, testes). */
export type RawPixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

export type TextureSource = ImageBitmap | RawPixels;

type Target = { fbo: WebGLFramebuffer; tex: WebGLTexture; width: number; height: number };

type TextureEntry = { tex: WebGLTexture; region: Rect; width: number; height: number; bytes: number; lastUsed: number };

type Programs = {
  layer: WebGLProgram;
  present: WebGLProgram;
  layerU: Record<string, WebGLUniformLocation | null>;
  presentU: Record<string, WebGLUniformLocation | null>;
  quad: WebGLVertexArrayObject;
  empty: WebGLVertexArrayObject;
};

export class CompositorError extends Error {}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new CompositorError("Não foi possível criar o shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new CompositorError(`Shader não compilou: ${log}`);
  }
  return shader;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new CompositorError("Não foi possível criar o programa.");
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.bindAttribLocation(program, 0, "a_unit");
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new CompositorError(`Programa não ligou: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

function uniforms(gl: WebGL2RenderingContext, program: WebGLProgram, names: string[]): Record<string, WebGLUniformLocation | null> {
  return Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));
}

function premultiply(src: RawPixels): Uint8Array {
  const out = new Uint8Array(src.data.length);
  for (let i = 0; i < src.data.length; i += 4) {
    const a = src.data[i + 3];
    out[i] = Math.round((src.data[i] * a) / 255);
    out[i + 1] = Math.round((src.data[i + 1] * a) / 255);
    out[i + 2] = Math.round((src.data[i + 2] * a) / 255);
    out[i + 3] = a;
  }
  return out;
}

const WORKING_INDEX: Record<WorkingSpace, number> = { srgb: 0, linear: 1 };
const OUTPUT_INDEX: Record<OutputColorSpace, number> = { srgb: 0, "display-p3": 1 };

export class WebGL2Compositor {
  readonly canvas: AnyCanvas;
  readonly capabilities: CompositorCapabilities;
  private gl: WebGL2RenderingContext;
  private programs: Programs;
  private textures = new Map<string, TextureEntry>();
  private acc: Target | null = null;
  private scratch: Target | null = null;
  private below: Target | null = null;
  private belowKey: string | null = null;
  private textureVersion = 0;
  private readback: Target | null = null;
  private pool: Target[] = [];
  private frameNo = 0;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private pendingQueries: WebGLQuery[] = [];
  private lastGpuMs: number | null = null;
  private output: OutputColorSpace = "srgb";
  private lost = false;

  constructor(canvas: AnyCanvas, options: { output?: OutputColorSpace } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new CompositorError("Este navegador não oferece WebGL2.");
    this.gl = gl;
    const floatTargets = Boolean(gl.getExtension("EXT_color_buffer_float"));
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    this.timerExt = timer;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    this.capabilities = {
      renderer: String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      floatTargets,
      timerQuery: Boolean(timer),
      displayP3: "drawingBufferColorSpace" in gl,
    };
    this.programs = this.createPrograms();
    this.setOutputColorSpace(options.output ?? "srgb");
    canvas.addEventListener("webglcontextlost", ((event: Event) => {
      event.preventDefault();
      this.lost = true;
    }) as EventListener);
    canvas.addEventListener("webglcontextrestored", (() => {
      this.lost = false;
      this.textures.clear();
      this.acc = this.scratch = this.readback = null;
      this.pool = [];
      this.pendingQueries = [];
      this.programs = this.createPrograms();
      this.setOutputColorSpace(this.output);
    }) as EventListener);
  }

  get isContextLost(): boolean {
    return this.lost || this.gl.isContextLost();
  }

  private createPrograms(): Programs {
    const gl = this.gl;
    const layer = link(gl, LAYER_VERTEX, LAYER_FRAGMENT);
    const present = link(gl, FULLSCREEN_VERTEX, PRESENT_FRAGMENT);
    const quad = gl.createVertexArray()!;
    gl.bindVertexArray(quad);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const empty = gl.createVertexArray()!;
    gl.bindVertexArray(null);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    return {
      layer,
      present,
      quad,
      empty,
      layerU: uniforms(gl, layer, ["u_matrix", "u_src", "u_backdrop", "u_srcKind", "u_blend", "u_useBackdrop", "u_working", "u_opacity"]),
      presentU: uniforms(gl, present, ["u_acc", "u_working", "u_output", "u_flipY", "u_straight", "u_bgKind", "u_checker", "u_bgColor", "u_offset", "u_size"]),
    };
  }

  setOutputColorSpace(output: OutputColorSpace): void {
    this.output = output;
    const gl = this.gl as WebGL2RenderingContext & { drawingBufferColorSpace?: string };
    if (this.capabilities.displayP3) gl.drawingBufferColorSpace = output === "display-p3" ? "display-p3" : "srgb";
  }

  get outputColorSpace(): OutputColorSpace {
    return this.output === "display-p3" && this.capabilities.displayP3 ? "display-p3" : "srgb";
  }

  /** Espaço de trabalho efetivo: luz linear só com acumulador em meio-float. */
  effectiveWorking(requested: WorkingSpace): WorkingSpace {
    return requested === "linear" && !this.capabilities.floatTargets ? "srgb" : requested;
  }

  // ---- texturas de camada -------------------------------------------------------------

  hasTexture(key: string): boolean {
    return this.textures.has(key);
  }

  textureRegion(key: string): Rect | null {
    return this.textures.get(key)?.region ?? null;
  }

  get textureBytes(): number {
    let total = 0;
    for (const entry of this.textures.values()) total += entry.bytes;
    return total;
  }

  get textureCount(): number {
    return this.textures.size;
  }

  /**
   * Carrega (ou troca) a textura de uma chave. `region` é a área do espaço local da camada
   * coberta pela imagem. ImageBitmap precisa vir com premultiplyAlpha: "premultiply".
   */
  uploadTexture(key: string, source: TextureSource, region: Rect, options: { nearest?: boolean } = {}): void {
    const gl = this.gl;
    if (source.width > this.capabilities.maxTextureSize || source.height > this.capabilities.maxTextureSize) {
      throw new CompositorError(`Textura ${source.width}×${source.height} passa do limite da GPU (${this.capabilities.maxTextureSize}).`);
    }
    const previous = this.textures.get(key);
    const tex = previous?.tex ?? gl.createTexture();
    if (!tex) throw new CompositorError("Não foi possível criar a textura.");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const filter = options.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if ("data" in source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, premultiply(source));
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    this.textures.set(key, { tex, region: { ...region }, width: source.width, height: source.height, bytes: source.width * source.height * 4, lastUsed: this.frameNo });
    this.textureVersion++;
  }

  deleteTexture(key: string): void {
    const entry = this.textures.get(key);
    if (!entry) return;
    this.gl.deleteTexture(entry.tex);
    this.textures.delete(key);
    this.textureVersion++;
  }

  /** Remove as texturas menos usadas até caber em `budgetBytes`, sem tocar nas de `keep`. */
  evict(budgetBytes: number, keep: ReadonlySet<string>): string[] {
    const removed: string[] = [];
    let total = this.textureBytes;
    if (total <= budgetBytes) return removed;
    const candidates = [...this.textures.entries()].filter(([key]) => !keep.has(key)).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, entry] of candidates) {
      if (total <= budgetBytes) break;
      total -= entry.bytes;
      this.deleteTexture(key);
      removed.push(key);
    }
    return removed;
  }

  // ---- buffers -----------------------------------------------------------------------

  private createTarget(width: number, height: number, float: boolean): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      throw new CompositorError(`Buffer ${width}×${height} incompleto (0x${status.toString(16)}).`);
    }
    return { fbo, tex, width, height };
  }

  private deleteTarget(target: Target | null): void {
    if (!target) return;
    this.gl.deleteFramebuffer(target.fbo);
    this.gl.deleteTexture(target.tex);
  }

  private ensureTargets(width: number, height: number): void {
    if (this.acc && this.acc.width === width && this.acc.height === height) return;
    this.deleteTarget(this.acc);
    this.deleteTarget(this.scratch);
    this.deleteTarget(this.below);
    this.below = null;
    this.belowKey = null;
    for (const target of this.pool) this.deleteTarget(target);
    this.pool = [];
    const float = this.capabilities.floatTargets;
    this.acc = this.createTarget(width, height, float);
    this.scratch = this.createTarget(width, height, float);
  }

  private acquireGroupTarget(): Target {
    const acc = this.acc!;
    return this.pool.pop() ?? this.createTarget(acc.width, acc.height, this.capabilities.floatTargets);
  }

  /** Memória de GPU dos buffers de composição (acumulador, fundo, grupos, leitura). */
  get targetBytes(): number {
    const bpp = this.capabilities.floatTargets ? 8 : 4;
    const size = (t: Target | null) => (t ? t.width * t.height : 0);
    return (size(this.acc) + size(this.scratch) + size(this.below) + this.pool.reduce((s, t) => s + size(t), 0)) * bpp + size(this.readback) * 4;
  }

  // ---- composição --------------------------------------------------------------------

  private drawLayer(
    texture: WebGLTexture,
    kind: 0 | 1,
    matrix: Float32Array,
    blend: BlendMode,
    opacity: number,
    pixelBox: Rect | null,
    target: Target,
    working: WorkingSpace,
    stats: FrameStats,
  ): void {
    const gl = this.gl;
    const u = this.programs.layerU;
    const useBackdrop = blend !== "normal";
    if (useBackdrop) {
      if (!pixelBox) return;
      // Copia só a área afetada do destino para o buffer de fundo (mesmas coordenadas).
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scratch!.fbo);
      const x0 = pixelBox.x;
      const y0 = pixelBox.y;
      const x1 = pixelBox.x + pixelBox.width;
      const y1 = pixelBox.y + pixelBox.height;
      gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.scratch!.tex);
      stats.blendCopies++;
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniformMatrix3fv(u.u_matrix, false, matrix);
    gl.uniform1i(u.u_srcKind, kind);
    gl.uniform1i(u.u_blend, BLEND_MODE_INDEX[blend]);
    gl.uniform1i(u.u_useBackdrop, useBackdrop ? 1 : 0);
    gl.uniform1i(u.u_working, WORKING_INDEX[working]);
    gl.uniform1f(u.u_opacity, opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawItems(items: readonly FrameNode[], target: Target, spec: FrameSpec, working: WorkingSpace, stats: FrameStats): void {
    const gl = this.gl;
    const full: Rect = { x: 0, y: 0, width: target.width, height: target.height };
    const sx = target.width / spec.view.width;
    const sy = target.height / spec.view.height;
    for (const item of items) {
      if (item.kind === "group") {
        const group = this.acquireGroupTarget();
        gl.bindFramebuffer(gl.FRAMEBUFFER, group.fbo);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.drawItems(item.items, group, spec, working, stats);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        const matrix = unitQuadToClip(spec.view, [1, 0, 0, 1, 0, 0], spec.view, false);
        this.drawLayer(group.tex, 1, matrix, item.blend, item.opacity, full, target, working, stats);
        this.pool.push(group);
        stats.groups++;
        continue;
      }
      const entry = this.textures.get(item.key);
      if (!entry) {
        stats.missing.push(item.key);
        continue;
      }
      entry.lastUsed = this.frameNo;
      let box: Rect | null = null;
      if (item.blend !== "normal") {
        const docBox = transformRect(item.transform, entry.region);
        const pixel = {
          x: Math.floor((docBox.x - spec.view.x) * sx) - 1,
          y: Math.floor((docBox.y - spec.view.y) * sy) - 1,
          width: Math.ceil(docBox.width * sx) + 3,
          height: Math.ceil(docBox.height * sy) + 3,
        };
        box = intersect(pixel, full);
        if (!box) continue;
      }
      const matrix = unitQuadToClip(entry.region, item.transform, spec.view, false);
      this.drawLayer(entry.tex, 0, matrix, item.blend, item.opacity, box, target, working, stats);
      stats.layers++;
    }
  }

  private compose(spec: FrameSpec, stats: FrameStats): WorkingSpace {
    const gl = this.gl;
    const working = this.effectiveWorking(spec.working);
    this.ensureTargets(spec.width, spec.height);
    gl.useProgram(this.programs.layer);
    gl.bindVertexArray(this.programs.quad);
    gl.uniform1i(this.programs.layerU.u_src, 0);
    gl.uniform1i(this.programs.layerU.u_backdrop, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.acc!.fbo);
    gl.viewport(0, 0, spec.width, spec.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    const cache = spec.cacheBelow;
    if (!cache || cache.count < 2 || cache.count > spec.items.length) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawItems(spec.items, this.acc!, spec, working, stats);
      return working;
    }
    const acc = this.acc!;
    const key = `${cache.token}|${working}|${spec.view.x},${spec.view.y},${spec.view.width},${spec.view.height}|${this.textureVersion}`;
    const copy = (from: Target, to: Target) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
      gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fbo);
    };
    if (this.below && this.belowKey === key) {
      copy(this.below, acc);
      stats.cachedItems = cache.count;
    } else {
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawItems(spec.items.slice(0, cache.count), acc, spec, working, stats);
      if (!this.below) this.below = this.createTarget(acc.width, acc.height, this.capabilities.floatTargets);
      copy(acc, this.below);
      this.belowKey = key;
    }
    this.drawItems(spec.items.slice(cache.count), acc, spec, working, stats);
    return working;
  }

  private present(spec: FrameSpec, working: WorkingSpace, toCanvas: boolean): void {
    const gl = this.gl;
    const u = this.programs.presentU;
    gl.disable(gl.BLEND);
    gl.useProgram(this.programs.present);
    gl.bindVertexArray(this.programs.empty);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.acc!.tex);
    gl.uniform1i(u.u_acc, 0);
    gl.uniform1i(u.u_working, WORKING_INDEX[working]);
    gl.uniform1i(u.u_output, toCanvas ? OUTPUT_INDEX[this.outputColorSpace] : OUTPUT_INDEX[spec.output]);
    gl.uniform1i(u.u_flipY, toCanvas ? 1 : 0);
    gl.uniform1i(u.u_straight, toCanvas ? 0 : 1);
    const bg = spec.background;
    gl.uniform1i(u.u_bgKind, bg.kind === "transparent" ? 0 : bg.kind === "checker" ? 1 : 2);
    gl.uniform1f(u.u_checker, bg.kind === "checker" ? bg.size : 8);
    gl.uniform3fv(u.u_bgColor, bg.kind === "solid" ? bg.color : [0, 0, 0]);
    gl.uniform2f(u.u_offset, 0, 0);
    gl.uniform2f(u.u_size, spec.width, spec.height);
    gl.viewport(0, 0, spec.width, spec.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private beginTimer(): WebGLQuery | null {
    if (!this.timerExt) return null;
    const gl = this.gl;
    const query = gl.createQuery();
    if (!query) return null;
    gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, query);
    return query;
  }

  private endTimer(query: WebGLQuery | null): void {
    if (!query || !this.timerExt) return;
    this.gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
    this.pendingQueries.push(query);
  }

  private pollTimers(): void {
    if (!this.timerExt) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.timerExt.GPU_DISJOINT_EXT) as boolean;
    while (this.pendingQueries.length) {
      const query = this.pendingQueries[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      if (!disjoint) this.lastGpuMs = ns / 1e6;
      gl.deleteQuery(query);
      this.pendingQueries.shift();
    }
    // Não deixa a fila crescer se o navegador nunca devolver os resultados.
    while (this.pendingQueries.length > 8) gl.deleteQuery(this.pendingQueries.shift()!);
  }

  private newStats(): FrameStats {
    return { cpuMs: 0, gpuMs: null, layers: 0, blendCopies: 0, cachedItems: 0, groups: 0, missing: [], textureBytes: 0 };
  }

  /** Desenha o quadro na tela. O canvas precisa ter width/height = spec.width/height. */
  render(spec: FrameSpec): FrameStats {
    const stats = this.newStats();
    if (this.isContextLost) return stats;
    const started = performance.now();
    this.frameNo++;
    this.pollTimers();
    const query = this.beginTimer();
    const gl = this.gl;
    if (this.canvas.width !== spec.width || this.canvas.height !== spec.height) {
      this.canvas.width = spec.width;
      this.canvas.height = spec.height;
    }
    const working = this.compose(spec, stats);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.present(spec, working, true);
    this.endTimer(query);
    stats.cpuMs = performance.now() - started;
    stats.gpuMs = this.lastGpuMs;
    stats.textureBytes = this.textureBytes;
    return stats;
  }

  /** Compõe e lê os pixels: RGBA8 em alfa reto, de cima para baixo, no espaço `spec.output`. */
  renderToPixels(spec: FrameSpec): { pixels: Uint8Array<ArrayBuffer>; stats: FrameStats; working: WorkingSpace } {
    const stats = this.newStats();
    if (this.isContextLost) throw new CompositorError("O contexto da GPU foi perdido. Tente de novo.");
    const started = performance.now();
    this.frameNo++;
    const gl = this.gl;
    const working = this.compose(spec, stats);
    if (!this.readback || this.readback.width !== spec.width || this.readback.height !== spec.height) {
      this.deleteTarget(this.readback);
      this.readback = this.createTarget(spec.width, spec.height, false);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readback.fbo);
    this.present(spec, working, false);
    const pixels = new Uint8Array(new ArrayBuffer(spec.width * spec.height * 4));
    gl.readPixels(0, 0, spec.width, spec.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    stats.cpuMs = performance.now() - started;
    stats.textureBytes = this.textureBytes;
    return { pixels, stats, working };
  }

  /** Solta os buffers de leitura e de grupos (depois de uma exportação grande). */
  releaseScratch(): void {
    this.deleteTarget(this.readback);
    this.readback = null;
    this.deleteTarget(this.below);
    this.below = null;
    this.belowKey = null;
    for (const target of this.pool) this.deleteTarget(target);
    this.pool = [];
  }

  dispose(): void {
    for (const key of [...this.textures.keys()]) this.deleteTexture(key);
    this.releaseScratch();
    this.deleteTarget(this.acc);
    this.deleteTarget(this.scratch);
    this.acc = this.scratch = null;
    const lose = this.gl.getExtension("WEBGL_lose_context");
    lose?.loseContext();
  }
}

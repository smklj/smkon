/**
 * Onde o compositor roda (M1): num Worker com OffscreenCanvas (preferido: a GPU e a
 * montagem da exportação ficam fora da thread da interface) ou na thread principal
 * (navegador sem WebGL2 em Worker). A interface é a mesma; o motor não sabe qual é.
 */
import type { Rect } from "./affine.ts";
import type { OutputColorSpace } from "./color.ts";
import type { FrameSpec } from "./frame.ts";
import { WebGL2Compositor, type CompositorCapabilities, type FrameStats } from "./webgl2/compositor.ts";
import { EXPORT_MIME, type ExportFormat, type FromWorker, type ToWorker } from "./worker/protocol.ts";

export type BackendMode = "worker" | "main";

export interface CompositorBackend {
  readonly mode: BackendMode;
  readonly capabilities: CompositorCapabilities;
  upload(key: string, bitmap: ImageBitmap, region: Rect): void;
  drop(keys: string[]): void;
  setOutput(output: OutputColorSpace): void;
  frame(spec: FrameSpec): Promise<FrameStats>;
  exportBegin(width: number, height: number): Promise<void>;
  exportTile(spec: FrameSpec, at: { x: number; y: number }): Promise<{ ms: number; stats: FrameStats }>;
  exportEnd(format: ExportFormat, quality: number): Promise<{ blob: Blob; encodeMs: number }>;
  exportAbort(): void;
  dispose(): void;
}

type Pending = { resolve: (message: FromWorker) => void; reject: (error: Error) => void };

export class WorkerBackend implements CompositorBackend {
  readonly mode = "worker" as const;
  capabilities!: CompositorCapabilities;
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private failure: Error | null = null;
  /** Erro de mensagem sem resposta (upload): vira aviso para a interface. */
  onError: ((message: string) => void) | null = null;

  private constructor(worker: Worker) {
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      if (message.type === "error" && message.id === null) {
        this.onError?.(message.message);
        return;
      }
      const id = message.id as number;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (message.type === "error") entry.reject(new Error(message.message));
      else entry.resolve(message);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.failure = new Error("O Worker do compositor parou.");
      for (const entry of this.pending.values()) entry.reject(this.failure);
      this.pending.clear();
      this.onError?.(this.failure.message);
    };
  }

  /** Cria o Worker e transfere o canvas. Falha (sem tocar no canvas) se o navegador não suporta. */
  static async create(canvas: HTMLCanvasElement, output: OutputColorSpace, timeoutMs = 10_000): Promise<WorkerBackend> {
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || !("transferControlToOffscreen" in canvas)) {
      throw new Error("OffscreenCanvas indisponível.");
    }
    const worker = new Worker(new URL("./worker/compositor.worker.ts", import.meta.url), { type: "module", name: "smkon-compositor" });
    const backend = new WorkerBackend(worker);
    const offscreen = canvas.transferControlToOffscreen();
    try {
      const ready = await Promise.race([
        backend.request({ type: "init", id: 0, canvas: offscreen, output }, [offscreen]),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("O Worker do compositor não respondeu.")), timeoutMs)),
      ]);
      if (ready.type !== "ready") throw new Error("Resposta inesperada do Worker.");
      backend.capabilities = ready.capabilities;
      return backend;
    } catch (error) {
      worker.terminate();
      throw error;
    }
  }

  private request(message: ToWorker & { id: number }, transfer: Transferable[] = []): Promise<FromWorker> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id }, transfer);
    });
  }

  upload(key: string, bitmap: ImageBitmap, region: Rect): void {
    this.worker.postMessage({ type: "upload", key, bitmap, region } satisfies ToWorker, [bitmap]);
  }

  drop(keys: string[]): void {
    if (keys.length) this.worker.postMessage({ type: "drop", keys } satisfies ToWorker);
  }

  setOutput(output: OutputColorSpace): void {
    this.worker.postMessage({ type: "output", output } satisfies ToWorker);
  }

  async frame(spec: FrameSpec): Promise<FrameStats> {
    const reply = await this.request({ type: "frame", id: 0, spec });
    if (reply.type !== "frame") throw new Error("Resposta inesperada do Worker.");
    return reply.stats;
  }

  async exportBegin(width: number, height: number): Promise<void> {
    await this.request({ type: "export-begin", id: 0, width, height });
  }

  async exportTile(spec: FrameSpec, at: { x: number; y: number }): Promise<{ ms: number; stats: FrameStats }> {
    const reply = await this.request({ type: "export-tile", id: 0, spec, at });
    if (reply.type !== "export-tile") throw new Error("Resposta inesperada do Worker.");
    return { ms: reply.ms, stats: reply.stats };
  }

  async exportEnd(format: ExportFormat, quality: number): Promise<{ blob: Blob; encodeMs: number }> {
    const reply = await this.request({ type: "export-end", id: 0, format, quality });
    if (reply.type !== "export-end") throw new Error("Resposta inesperada do Worker.");
    return { blob: reply.blob, encodeMs: reply.encodeMs };
  }

  exportAbort(): void {
    this.worker.postMessage({ type: "export-abort" } satisfies ToWorker);
  }

  dispose(): void {
    this.worker.postMessage({ type: "dispose" } satisfies ToWorker);
    for (const entry of this.pending.values()) entry.reject(new Error("Compositor encerrado."));
    this.pending.clear();
    setTimeout(() => this.worker.terminate(), 1000);
  }
}

export class MainThreadBackend implements CompositorBackend {
  readonly mode = "main" as const;
  readonly capabilities: CompositorCapabilities;
  private compositor: WebGL2Compositor;
  private assembly: { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

  constructor(canvas: HTMLCanvasElement, output: OutputColorSpace) {
    this.compositor = new WebGL2Compositor(canvas, { output });
    this.capabilities = this.compositor.capabilities;
  }

  upload(key: string, bitmap: ImageBitmap, region: Rect): void {
    try {
      this.compositor.uploadTexture(key, bitmap, region);
    } finally {
      bitmap.close();
    }
  }

  drop(keys: string[]): void {
    for (const key of keys) this.compositor.deleteTexture(key);
  }

  setOutput(output: OutputColorSpace): void {
    this.compositor.setOutputColorSpace(output);
  }

  async frame(spec: FrameSpec): Promise<FrameStats> {
    return this.compositor.render(spec);
  }

  async exportBegin(width: number, height: number): Promise<void> {
    const canvas: HTMLCanvasElement | OffscreenCanvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) throw new Error("O navegador não permitiu montar a imagem final.");
    this.assembly = { canvas, ctx };
  }

  async exportTile(spec: FrameSpec, at: { x: number; y: number }): Promise<{ ms: number; stats: FrameStats }> {
    if (!this.assembly) throw new Error("Exportação não iniciada.");
    const started = performance.now();
    const { pixels, stats } = this.compositor.renderToPixels(spec);
    this.assembly.ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), spec.width, spec.height), at.x, at.y);
    return { ms: performance.now() - started, stats };
  }

  async exportEnd(format: ExportFormat, quality: number): Promise<{ blob: Blob; encodeMs: number }> {
    if (!this.assembly) throw new Error("Exportação não iniciada.");
    const started = performance.now();
    const { canvas } = this.assembly;
    const blob =
      "convertToBlob" in canvas
        ? await canvas.convertToBlob({ type: EXPORT_MIME[format], quality })
        : await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao gerar o arquivo."))), EXPORT_MIME[format], quality));
    this.assembly = null;
    this.compositor.releaseScratch();
    return { blob, encodeMs: performance.now() - started };
  }

  exportAbort(): void {
    this.assembly = null;
    this.compositor.releaseScratch();
  }

  dispose(): void {
    this.compositor.dispose();
  }
}

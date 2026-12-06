/// <reference lib="webworker" />
/**
 * Worker do compositor (M1): a GPU trabalha fora da thread principal com um
 * OffscreenCanvas transferido. A exportação monta os blocos num OffscreenCanvas 2D e
 * codifica o arquivo aqui mesmo (convertToBlob), sem passar os pixels pela UI.
 */
import { WebGL2Compositor } from "../webgl2/compositor.ts";
import { EXPORT_MIME, type FromWorker, type ToWorker } from "./protocol.ts";

const scope = self as unknown as DedicatedWorkerGlobalScope;

let compositor: WebGL2Compositor | null = null;
let assembly: { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } | null = null;

function post(message: FromWorker, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

function need(): WebGL2Compositor {
  if (!compositor) throw new Error("Compositor não iniciado.");
  return compositor;
}

async function handle(message: ToWorker): Promise<void> {
  switch (message.type) {
    case "init": {
      compositor = new WebGL2Compositor(message.canvas, { output: message.output });
      post({ type: "ready", id: message.id, capabilities: compositor.capabilities });
      return;
    }
    case "upload": {
      try {
        need().uploadTexture(message.key, message.bitmap, message.region);
      } finally {
        message.bitmap.close();
      }
      return;
    }
    case "drop":
      for (const key of message.keys) compositor?.deleteTexture(key);
      return;
    case "output":
      compositor?.setOutputColorSpace(message.output);
      return;
    case "frame": {
      const stats = need().render(message.spec);
      post({ type: "frame", id: message.id, stats });
      return;
    }
    case "export-begin": {
      const canvas = new OffscreenCanvas(message.width, message.height);
      const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
      if (!ctx) throw new Error("O navegador não permitiu montar a imagem final.");
      assembly = { canvas, ctx };
      post({ type: "export-begun", id: message.id });
      return;
    }
    case "export-tile": {
      if (!assembly) throw new Error("Exportação não iniciada.");
      const started = performance.now();
      const { pixels, stats } = need().renderToPixels(message.spec);
      const image = new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), message.spec.width, message.spec.height);
      assembly.ctx.putImageData(image, message.at.x, message.at.y);
      post({ type: "export-tile", id: message.id, ms: performance.now() - started, stats });
      return;
    }
    case "export-end": {
      if (!assembly) throw new Error("Exportação não iniciada.");
      const started = performance.now();
      const blob = await assembly.canvas.convertToBlob({ type: EXPORT_MIME[message.format], quality: message.quality });
      assembly = null;
      compositor?.releaseScratch();
      post({ type: "export-end", id: message.id, blob, encodeMs: performance.now() - started });
      return;
    }
    case "export-abort":
      assembly = null;
      compositor?.releaseScratch();
      return;
    case "dispose":
      compositor?.dispose();
      compositor = null;
      assembly = null;
      scope.close();
      return;
  }
}

scope.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  handle(message).catch((error: unknown) => {
    const id = "id" in message ? message.id : null;
    post({ type: "error", id, message: error instanceof Error ? error.message : String(error) });
  });
};

/**
 * Mensagens entre a thread principal e o Worker do compositor (M1).
 * Toda mensagem com `id` recebe exatamente uma resposta com o mesmo `id` (ok ou erro).
 */
import type { Rect } from "../affine.ts";
import type { OutputColorSpace } from "../color.ts";
import type { FrameSpec } from "../frame.ts";
import type { CompositorCapabilities, FrameStats } from "../webgl2/compositor.ts";

export type ExportFormat = "png" | "jpeg" | "webp";

export const EXPORT_MIME: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export type ToWorker =
  | { type: "init"; id: number; canvas: OffscreenCanvas; output: OutputColorSpace }
  | { type: "upload"; key: string; bitmap: ImageBitmap; region: Rect }
  | { type: "drop"; keys: string[] }
  | { type: "output"; output: OutputColorSpace }
  | { type: "frame"; id: number; spec: FrameSpec }
  | { type: "export-begin"; id: number; width: number; height: number }
  | { type: "export-tile"; id: number; spec: FrameSpec; at: { x: number; y: number } }
  | { type: "export-end"; id: number; format: ExportFormat; quality: number }
  | { type: "export-abort" }
  | { type: "dispose" };

export type FromWorker =
  | { type: "ready"; id: number; capabilities: CompositorCapabilities }
  | { type: "frame"; id: number; stats: FrameStats }
  | { type: "export-begun"; id: number }
  | { type: "export-tile"; id: number; ms: number; stats: FrameStats }
  | { type: "export-end"; id: number; blob: Blob; encodeMs: number }
  | { type: "error"; id: number | null; message: string };

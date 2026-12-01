/**
 * Página do render sem pessoa (R6). Empacotada com esbuild e servida pelo servidor local do
 * worker para o Chromium headless. Usa o MESMO motor da exportação do editor (export-video.ts).
 *
 * As mídias chegam como no app: o motor pede /api/media/signed-urls e o servidor local responde
 * só com as URLs do pedido em andamento. O MP4 volta ao Node por PUT /output (sem base64).
 */
import { exportVideo, type VideoExportOptions } from "../../src/components/studio/video-editor/export-video";
import type { SceneDocument } from "../../src/lib/scene/types";

export type PageRenderResult = {
  videoCodec: string;
  audioCodec: string | null;
  compatible: boolean;
  bytes: number;
  renderMs: number;
};

declare global {
  interface Window {
    smkonRender: (doc: SceneDocument, options: VideoExportOptions, outputUrl: string) => Promise<PageRenderResult>;
    smkonProgress?: (stage: string, ratio: number) => void;
  }
}

window.smkonRender = async (doc, options, outputUrl) => {
  const started = performance.now();
  const result = await exportVideo(doc, (progress) => window.smkonProgress?.(progress.stage, progress.ratio), undefined, options);
  const response = await fetch(outputUrl, { method: "PUT", body: result.blob, headers: { "Content-Type": "video/mp4" } });
  if (!response.ok) throw new Error(`O servidor local recusou o MP4 (${response.status}).`);
  return {
    videoCodec: result.videoCodec,
    audioCodec: result.audioCodec,
    compatible: result.compatible,
    bytes: result.blob.size,
    renderMs: Math.round(performance.now() - started),
  };
};

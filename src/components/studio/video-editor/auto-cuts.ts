"use client";

import { frameHistogram, sceneSampleTimes, type AutoCutsAnalysis, type AutoCutsOptions, type SceneFrame } from "@/lib/factory/cuts";
import { frameEnergy } from "@/lib/scene/audio-energy";
import type { SceneDocument } from "@/lib/scene/types";
import { clipAssetIds } from "@/lib/scene/video";
import { fetchSignedUrls } from "../scene-editor/export";
import { mixTimelineAudio, openClipInputs } from "./audio-mix";
import { ASR_SAMPLE_RATE } from "./auto-captions";

/** Lado do quadro reduzido para o histograma de cor (32×32 = 1024 pixels por quadro). */
const SCENE_SIDE = 32;

export type AutoCutsProgress = { stage: "áudio" | "quadros"; ratio: number };

/**
 * Medições da R4 no navegador, sobre o vídeo montado (nada sai do computador):
 * - energia do áudio mixado da linha do tempo (mesma mixagem da legenda e da exportação);
 * - quadros amostrados de cada clipe (4 por segundo, reduzidos a 32×32) quando a
 *   mudança de cena foi pedida.
 * As regras ficam em `@/lib/factory/cuts` (puras e testadas).
 */
export async function analyzeTimeline(
  doc: SceneDocument,
  options: AutoCutsOptions,
  onProgress: (progress: AutoCutsProgress) => void,
  signal?: AbortSignal,
  /** URLs dos vídeos da biblioteca (padrão: URLs assinadas da API). */
  resolveUrls: (ids: string[]) => Promise<Record<string, string>> = fetchSignedUrls,
): Promise<AutoCutsAnalysis> {
  const timeline = doc.video;
  if (!timeline) throw new Error("Esta peça não é um vídeo.");
  const mb = await import("mediabunny");
  const ids = clipAssetIds(doc);
  onProgress({ stage: "áudio", ratio: 0 });
  const inputs = await openClipInputs(mb, ids, await resolveUrls(ids), signal);
  try {
    let energy: AutoCutsAnalysis["energy"] = null;
    if (options.silences || options.retakes) {
      const mixed = await mixTimelineAudio(mb, timeline, inputs, {
        sampleRate: ASR_SAMPLE_RATE,
        channels: 1,
        signal,
        onClip: (done, total) => onProgress({ stage: "áudio", ratio: done / total }),
      });
      if (mixed) energy = frameEnergy(new Float32Array(mixed.getChannelData(0)), ASR_SAMPLE_RATE);
    }

    const frames: SceneFrame[] = [];
    if (options.scenes) {
      const total = timeline.clips.reduce((sum, clip) => sum + sceneSampleTimes(clip).length, 0);
      let done = 0;
      onProgress({ stage: "quadros", ratio: 0 });
      for (const clip of timeline.clips) {
        const track = await inputs.get(clip.assetId)!.getPrimaryVideoTrack();
        const times = sceneSampleTimes(clip);
        if (!track || !(await track.canDecode())) {
          done += times.length;
          continue;
        }
        const sink = new mb.CanvasSink(track, { width: SCENE_SIDE, height: SCENE_SIDE, fit: "fill", poolSize: 1 });
        let index = 0;
        for await (const wrapped of sink.canvasesAtTimestamps(times.map((time) => time.source))) {
          if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
          const time = times[index];
          index += 1;
          done += 1;
          if (!wrapped || !time) continue;
          const context = wrapped.canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
          if (!context) continue;
          const pixels = context.getImageData(0, 0, wrapped.canvas.width, wrapped.canvas.height).data;
          frames.push({ t: time.timeline, clipId: clip.id, histogram: frameHistogram(pixels) });
          if (done % 20 === 0) onProgress({ stage: "quadros", ratio: done / Math.max(1, total) });
        }
      }
    }
    return { energy, frames, options };
  } finally {
    for (const input of inputs.values()) input.dispose();
  }
}

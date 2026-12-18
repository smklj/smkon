"use client";

import { detectSceneChanges, frameHistogram, sceneSampleTimes, type AutoCutsAnalysis, type AutoCutsOptions, type SceneFrame } from "@/lib/factory/cuts";
import { frameEnergy } from "@/lib/scene/audio-energy";
import type { SceneDocument, VideoClip } from "@/lib/scene/types";
import { clipAssetIds } from "@/lib/scene/video";
import { fetchSignedUrls } from "../scene-editor/export";
import { mixTimelineAudio, openClipInputs } from "./audio-mix";
import { ASR_SAMPLE_RATE } from "./auto-captions";

/** Lado do quadro reduzido para o histograma de cor (32×32 = 1024 pixels por quadro). */
const SCENE_SIDE = 32;
/** Quadros por segundo no refinamento de cada troca de cena (quadro exato em vídeo de 30 fps). */
const REFINE_FPS = 30;

type Mediabunny = typeof import("mediabunny");
type MbInput = InstanceType<Mediabunny["Input"]>;

/** Histogramas dos quadros de um clipe nos instantes pedidos (arquivo → linha do tempo). */
async function sampleFrames(
  mb: Mediabunny,
  input: MbInput,
  clip: VideoClip,
  times: readonly { source: number; timeline: number }[],
  signal: AbortSignal | undefined,
  onFrame?: () => void,
): Promise<SceneFrame[]> {
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode()) || times.length === 0) return [];
  const sink = new mb.CanvasSink(track, { width: SCENE_SIDE, height: SCENE_SIDE, fit: "fill", poolSize: 1 });
  const frames: SceneFrame[] = [];
  let index = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(times.map((time) => time.source))) {
    if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
    const time = times[index];
    index += 1;
    onFrame?.();
    if (!wrapped || !time) continue;
    const context = wrapped.canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) continue;
    const pixels = context.getImageData(0, 0, wrapped.canvas.width, wrapped.canvas.height).data;
    // Tempo do quadro de fato decodificado (o último que começa até o instante pedido): a troca
    // de cena cai no começo exato do primeiro quadro da cena nova.
    const t = Math.round(Math.max(clip.start, clip.start + (wrapped.timestamp - clip.in)) * 1000) / 1000;
    frames.push({ t: Number.isFinite(t) ? t : time.timeline, clipId: clip.id, histogram: frameHistogram(pixels) });
  }
  return frames;
}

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
    const denseFrames: SceneFrame[] = [];
    if (options.scenes) {
      const total = timeline.clips.reduce((sum, clip) => sum + sceneSampleTimes(clip).length, 0);
      let done = 0;
      onProgress({ stage: "quadros", ratio: 0 });
      for (const clip of timeline.clips) {
        const sampled = await sampleFrames(mb, inputs.get(clip.assetId)!, clip, sceneSampleTimes(clip), signal, () => {
          done += 1;
          if (done % 20 === 0) onProgress({ stage: "quadros", ratio: done / Math.max(1, total) });
        });
        frames.push(...sampled);
      }
      // Cada troca achada a 4 quadros/s é refinada a 30 quadros/s entre o quadro anterior e o detectado.
      for (const split of detectSceneChanges(frames)) {
        const clip = timeline.clips.find((item) => split.at >= item.start && split.at < item.start + item.duration);
        if (!clip || split.from === undefined) continue;
        const times: { source: number; timeline: number }[] = [];
        for (let t = split.from; t <= split.at + 1e-6; t += 1 / REFINE_FPS) {
          const at = Math.min(t, split.at);
          times.push({ source: Math.round((clip.in + (at - clip.start)) * 1000) / 1000, timeline: Math.round(at * 1000) / 1000 });
        }
        denseFrames.push(...(await sampleFrames(mb, inputs.get(clip.assetId)!, clip, times, signal)));
      }
    }
    const mutedClipIds: string[] = [];
    for (const clip of timeline.clips) {
      const track = await inputs.get(clip.assetId)!.getPrimaryAudioTrack();
      if ((clip.volume ?? 1) === 0 || !track || !(await track.canDecode())) mutedClipIds.push(clip.id);
    }
    return { energy, frames, denseFrames, options, mutedClipIds };
  } finally {
    for (const input of inputs.values()) input.dispose();
  }
}

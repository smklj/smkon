/**
 * Edição da linha do tempo (F4): depois de mexer nos clipes, a duração acompanha o
 * último clipe e o resto do documento se ajusta (camada de cima do template, janelas
 * das camadas, legenda). Função pura; o editor aplica o resultado como um passo só.
 */
import { parseSceneDocument } from "./schema.ts";
import { rebuildReelsOverlay } from "./templates/smkon-reels.ts";
import type { CaptionWord, SceneDocument, SceneLayer, VideoClip } from "./types.ts";
import { rippleClips, timelineEnd } from "./video.ts";

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Documento com estes clipes; `ripple` junta os clipes a partir de 0 (sem buracos). */
export function withClips(doc: SceneDocument, clips: VideoClip[], options: { ripple?: boolean } = {}): SceneDocument {
  if (!doc.video) throw new Error("Esta peça não é um vídeo.");
  const ordered = [...clips].sort((a, b) => a.start - b.start);
  const nextClips = options.ripple ? rippleClips({ ...doc.video, clips: ordered }) : ordered;
  const duration = Math.max(1, round3(timelineEnd({ ...doc.video, clips: nextClips })));
  return fitToDuration({ ...doc, video: { ...doc.video, clips: nextClips } }, duration);
}

/** Ajusta tudo a uma nova duração. */
export function fitToDuration(doc: SceneDocument, duration: number): SceneDocument {
  if (!doc.video) throw new Error("Esta peça não é um vídeo.");
  const clampLayer = (layer: SceneLayer): SceneLayer => {
    if (!layer.time) return layer;
    const end = Math.min(layer.time.end, duration);
    const start = Math.min(layer.time.start, round3(Math.max(0, end - 0.1)));
    return { ...layer, time: { start, end } };
  };
  const words: CaptionWord[] = (doc.video.captions?.words ?? [])
    .filter((word) => word.start < duration - 0.05)
    .map((word) => ({ ...word, end: Math.min(word.end, duration) }));
  const captions = doc.video.captions && words.length ? { ...doc.video.captions, words } : undefined;
  const base: SceneDocument = {
    ...doc,
    pages: doc.pages.map((page) => ({ ...page, layers: page.layers.map(clampLayer) })),
    video: { ...doc.video, duration, ...(captions ? { captions } : {}) },
  };
  if (!captions) delete base.video?.captions;
  // Template da marca: gancho e chamada final se reposicionam pela duração nova.
  const reels = rebuildReelsOverlay({ ...base, video: { ...base.video!, duration } });
  return reels ?? parseSceneDocument(base);
}

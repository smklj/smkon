/**
 * Linha do tempo de vídeo (F4): funções puras usadas pela prévia, pela exportação,
 * pelo editor e pelos testes. Nada aqui toca o DOM.
 */
import { escapeXml, fmt, renderPageSvg, type RenderOptions } from "./render.ts";
import { parseSceneDocument } from "./schema.ts";
import type { CaptionStyle, CaptionTrack, CaptionWord, SceneDocument, SceneLayer, VideoClip, VideoTimeline } from "./types.ts";

export const VIDEO_FPS = 30;

export const CAPTION_THEMES: Record<CaptionStyle, { label: string; active: string; inactive: string; stroke: string; upper: boolean }> = {
  hormozi: { label: "Dourado", active: "#FFD700", inactive: "#FFFFFF", stroke: "#000000", upper: true },
  viral_neon: { label: "Neon", active: "#00FF66", inactive: "#F0F0F0", stroke: "#051A05", upper: true },
  cyber_pink: { label: "Rosa", active: "#FF007F", inactive: "#FFFFFF", stroke: "#200010", upper: true },
  clean_white: { label: "Branco limpo", active: "#FFFFFF", inactive: "#9E9E9E", stroke: "#000000", upper: false },
};

/** Clipe ativo no instante t e o tempo correspondente dentro do arquivo de origem. */
export function clipAt(timeline: VideoTimeline, t: number): { clip: VideoClip; sourceTime: number } | null {
  for (const clip of timeline.clips) {
    if (t >= clip.start && t < clip.start + clip.duration) return { clip, sourceTime: clip.in + (t - clip.start) };
  }
  return null;
}

/** Camada visível no instante t (sem janela = o vídeo todo). */
export function layerVisibleAt(layer: SceneLayer, t: number): boolean {
  if (layer.hidden) return false;
  return !layer.time || (t >= layer.time.start && t < layer.time.end);
}

export type CaptionBlock = { words: CaptionWord[]; start: number; end: number };

const BLOCK_MAX_WORDS = 4;
const BLOCK_MAX_CHARS = 26;
const BLOCK_GAP = 0.6;

/** Agrupa as palavras em blocos curtos (até 4 palavras / 26 letras; quebra em pausas). */
export function captionBlocks(words: readonly CaptionWord[]): CaptionBlock[] {
  const blocks: CaptionBlock[] = [];
  let current: CaptionWord[] = [];
  const flush = () => {
    if (current.length) blocks.push({ words: current, start: current[0].start, end: current[current.length - 1].end });
    current = [];
  };
  for (const word of words) {
    const last = current[current.length - 1];
    const chars = current.reduce((sum, item) => sum + item.text.length + 1, 0) + word.text.length;
    if (last && (current.length >= BLOCK_MAX_WORDS || chars > BLOCK_MAX_CHARS || word.start - last.end > BLOCK_GAP)) flush();
    current.push(word);
  }
  flush();
  return blocks;
}

/** Bloco na tela em t e a palavra falada (índice no bloco, -1 nas pausas entre palavras). */
export function captionAt(track: CaptionTrack, t: number): { block: CaptionBlock; active: number } | null {
  for (const block of captionBlocks(track.words)) {
    if (t >= block.start && t < block.end) {
      return { block, active: block.words.findIndex((word) => t >= word.start && t < word.end) };
    }
  }
  return null;
}

/** SVG do bloco de legenda em t (vazio sem fala), centralizado na largura do documento. */
export function renderCaptionSvg(doc: SceneDocument, t: number): string {
  const track = doc.video?.captions;
  if (!track) return "";
  const current = captionAt(track, t);
  if (!current) return "";
  const theme = CAPTION_THEMES[track.style];
  const spans = current.block.words
    .map((word, index) => {
      const value = theme.upper ? word.text.toLocaleUpperCase("pt-BR") : word.text;
      return `<tspan fill="${index === current.active ? theme.active : theme.inactive}">${escapeXml(value)}</tspan>`;
    })
    .join(" ");
  const stroke = fmt(Math.max(2, track.size * 0.12));
  return (
    `<text x="${fmt(doc.width / 2)}" y="${fmt(track.y)}" text-anchor="middle" class="sora-title" font-size="${fmt(track.size)}" ` +
    `stroke="${theme.stroke}" stroke-width="${stroke}" stroke-linejoin="round" paint-order="stroke">${spans}</text>`
  );
}

/**
 * Legenda a partir do roteiro, sem transcrição: as palavras dividem [start, end)
 * proporcionalmente ao tamanho. É um ponto de partida; o tempo se ajusta na linha do tempo.
 */
export function captionsFromScript(script: string, start: number, end: number): CaptionWord[] {
  const words = script
    .split(/\s+/)
    .map((word) => word.trim().slice(0, 40))
    .filter(Boolean);
  if (words.length === 0 || end <= start) return [];
  const weights = words.map((word) => Math.max(2, word.replace(/[^\p{L}\p{N}]/gu, "").length) + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = end - start;
  let cursor = start;
  return words.map((text, index) => {
    const wordStart = cursor;
    cursor = index === words.length - 1 ? end : cursor + (span * weights[index]) / total;
    return { text, start: Math.round(wordStart * 1000) / 1000, end: Math.round(cursor * 1000) / 1000 };
  });
}

export function nextClipId(timeline: VideoTimeline, prefix = "clipe"): string {
  const used = new Set(timeline.clips.map((clip) => clip.id));
  if (!used.has(prefix)) return prefix;
  for (let n = 2; ; n += 1) if (!used.has(`${prefix}-${n}`)) return `${prefix}-${n}`;
}

/** Fim do último clipe (onde um clipe novo entra). */
export function timelineEnd(timeline: VideoTimeline): number {
  return timeline.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Corta um clipe em t (tesoura): devolve o documento novo, ou null fora do clipe ou perto da borda. */
export function splitClipAt(doc: SceneDocument, clipId: string, t: number): SceneDocument | null {
  const timeline = doc.video;
  const clip = timeline?.clips.find((item) => item.id === clipId);
  if (!timeline || !clip) return null;
  const offset = round3(t - clip.start);
  if (offset < 0.1 || clip.duration - offset < 0.1) return null;
  const second: VideoClip = { ...clip, id: nextClipId(timeline, clip.id.replace(/-\d+$/, "")), start: round3(clip.start + offset), in: round3(clip.in + offset), duration: round3(clip.duration - offset) };
  const clips = timeline.clips.flatMap((item) => (item.id === clipId ? [{ ...item, duration: offset }, second] : [item]));
  return parseSceneDocument({ ...doc, video: { ...timeline, clips } });
}

/** Junta os clipes em sequência a partir de 0 (fecha buracos depois de remover ou cortar). */
export function rippleClips(timeline: VideoTimeline): VideoClip[] {
  let cursor = 0;
  return timeline.clips.map((clip) => {
    const moved = { ...clip, start: round3(cursor) };
    cursor += clip.duration;
    return moved;
  });
}

/** Ids dos vídeos da biblioteca usados pelos clipes. */
export function clipAssetIds(doc: SceneDocument | null): string[] {
  return [...new Set((doc?.video?.clips ?? []).map((clip) => clip.assetId))];
}

/** Quadro do vídeo em t, só a camada de cima (camadas da janela + legenda); o clipe vai por baixo. */
export function renderVideoOverlaySvg(doc: SceneDocument, t: number, options: Omit<RenderOptions, "time" | "overlay" | "pageIndex"> = {}): string {
  return renderPageSvg(doc, { ...options, pageIndex: 0, time: t, overlay: renderCaptionSvg(doc, t) });
}

/** Chave do que muda na camada de cima: igual = o mesmo SVG (a prévia reaproveita a imagem). */
export function overlayKey(doc: SceneDocument, t: number): string {
  const layers = doc.pages[0].layers.filter((layer) => layerVisibleAt(layer, t)).map((layer) => layer.id).join(",");
  const caption = doc.video?.captions ? captionAt(doc.video.captions, t) : null;
  return `${layers}|${caption ? `${caption.block.start}:${caption.active}` : ""}`;
}

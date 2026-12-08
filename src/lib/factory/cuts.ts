/**
 * Fábrica de Reels R4 — cortes automáticos.
 *
 * Regras puras e explicáveis (sem modelo, sem custo) que leem medições feitas no
 * navegador sobre o vídeo montado e propõem cortes na linha do tempo:
 *
 * 1. **Silêncios e respiros**: janelas de 20 ms do áudio mixado (RMS em dBFS, a mesma
 *    medição da R3). O limiar se adapta à gravação: fica entre o ruído de fundo e o nível
 *    da fala. Pausa de 0,5 s ou mais abaixo do limiar vira corte, deixando 0,15 s de
 *    respiro de cada lado para a fala não sair "colada".
 * 2. **Retakes**: na transcrição palavra a palavra (legenda da R3), a mesma frase (3+
 *    palavras) começada de novo logo depois indica que a primeira tentativa foi
 *    abandonada. Corta da primeira tentativa até o recomeço.
 * 3. **Mudança de cena**: histogramas de cor de quadros amostrados (4 por segundo). Uma
 *    troca brusca dentro de um clipe divide o clipe ali (nada é apagado), para cada cena
 *    poder ser movida ou removida.
 *
 * `applyCuts` monta a linha do tempo nova (clipes juntados a partir de 0) e remapeia a
 * legenda e as janelas das camadas para o tempo novo: as palavras continuam em cima da
 * fala depois dos cortes. Tudo vira uma proposta da F5 (Planner → Executor → Verifier →
 * diff); só a pessoa aplica.
 */

import { peakDb, SILENCE_FLOOR_DB, type EnergyFrames } from "../scene/audio-energy.ts";
import { SCENE_LIMITS } from "../scene/schema.ts";
import type { CaptionWord, SceneDocument, SceneLayer, VideoClip } from "../scene/types.ts";
import { nextClipId } from "../scene/video.ts";
import { withClips } from "../scene/video-edit.ts";
import { normalizeToken, SPEECH_PEAK_DB, tokenSimilarity } from "./captions.ts";

export const CUT_RULES = {
  /** Pausa mínima (s) abaixo do limiar para virar corte. */
  minSilence: 0.5,
  /** Respiro mantido de cada lado do corte de silêncio (s). */
  margin: 0.15,
  /** Pedaço de clipe menor que isto (s) entre dois cortes é cortado junto (evita piscar). */
  minPiece: 0.25,
  /** Fração entre o ruído de fundo e a fala onde fica o limiar de silêncio. */
  thresholdRatio: 0.3,
  /** Limites do limiar adaptativo (dBFS). */
  thresholdMinDb: -55,
  thresholdMaxDb: -30,
  /** Acima do ruído + isto (dB), a pausa conta como respiro, não como silêncio. */
  breathAboveNoiseDb: 6,
  /** Palavras iguais em sequência para contar como retake. */
  retakeMinWords: 3,
  /** Palavras que a primeira tentativa pode ter a mais antes do recomeço. */
  retakeMaxExtraWords: 6,
  /** Distância máxima (s) entre o começo da primeira tentativa e o recomeço. */
  retakeMaxSpan: 12,
  /** Semelhança mínima (0–1) entre palavras para contar como a mesma. */
  retakeSimilarity: 0.8,
  /** Hesitação mínima (s) antes do recomeço, quando a palavra anterior não fecha com pontuação. */
  retakePause: 0.25,
  /** Distância de histograma (0–1) a partir da qual o quadro mudou de cena. */
  sceneThreshold: 0.35,
  /** Espaço mínimo (s) entre duas mudanças de cena. */
  sceneMinGap: 1,
  /** Quadros amostrados por segundo para a mudança de cena. */
  sceneFps: 4,
  /** Fração máxima de palavras da legenda em silêncio para confiar nela (retakes). */
  maxSilentWordRatio: 0.2,
} as const;

export type CutReason = "silence" | "breath" | "retake";

/** Trecho da linha do tempo atual (segundos) que a proposta remove. */
export type CutRange = { start: number; end: number; reason: CutReason; label: string };

/** Ponto onde um clipe é dividido por mudança de cena (tempo da linha do tempo atual). */
export type SceneSplit = {
  at: number;
  score: number;
  /** Quadro amostrado anterior (a troca aconteceu entre `from` e `at`); serve para refinar no navegador. */
  from?: number;
};

/** Quadro amostrado: tempo na linha do tempo, clipe de origem e histograma de cor. */
export type SceneFrame = { t: number; clipId: string; histogram: Float32Array };

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const fmt = (seconds: number) => `${seconds.toFixed(1).replace(".", ",")} s`;
const dbfs = (value: number) => `${Math.round(value)}`.replace("-", "−");

/* ---------------- silêncio e respiros ---------------- */

function percentile(values: Float32Array, p: number): number {
  if (values.length === 0) return -100;
  const sorted = Float32Array.from(values).sort();
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index];
}

export type SilenceLevels = { noiseDb: number; speechDb: number; thresholdDb: number };

/**
 * Limiar de silêncio adaptado à gravação: ruído = percentil 10 da energia, fala =
 * percentil 90 (sem contar silêncio digital); o limiar fica a 30% do caminho, entre −55
 * e −30 dBFS. Celular em sala
 * barulhenta (ruído −40) e microfone de lapela (ruído −70) saem com limiares diferentes.
 */
export function silenceLevels(energy: EnergyFrames): SilenceLevels {
  // Silêncio digital (trecho inserido na edição, clipe mudo, buraco) não é o ruído da sala:
  // fica fora da estimativa, senão o limiar despenca e as pausas reais deixam de contar.
  const recorded = energy.db.filter((value) => value > SILENCE_FLOOR_DB + 1);
  const sample = recorded.length > 0 ? recorded : energy.db;
  const noiseDb = percentile(sample, 0.1);
  const speechDb = percentile(sample, 0.9);
  const raw = noiseDb + (speechDb - noiseDb) * CUT_RULES.thresholdRatio;
  const thresholdDb = Math.min(CUT_RULES.thresholdMaxDb, Math.max(CUT_RULES.thresholdMinDb, raw));
  return { noiseDb, speechDb, thresholdDb };
}

/**
 * Pausas longas (≥ 0,5 s abaixo do limiar) viram cortes, mantendo 0,15 s de respiro de
 * cada lado. No começo e no fim do vídeo corta até a borda (o gancho começa na fala).
 * Abaixo do ruído + 6 dB é silêncio; acima disso, respiro ou pausa.
 */
export function detectSilences(energy: EnergyFrames, duration: number, levels = silenceLevels(energy)): CutRange[] {
  const cuts: CutRange[] = [];
  const { frameSec, db } = energy;
  const frames = Math.min(db.length, Math.ceil(duration / frameSec));
  let runStart = -1;
  const close = (endFrame: number) => {
    const start = runStart * frameSec;
    const end = Math.min(duration, endFrame * frameSec);
    runStart = -1;
    if (end - start < CUT_RULES.minSilence) return;
    const cutStart = start <= frameSec ? 0 : start + CUT_RULES.margin;
    const cutEnd = end >= duration - frameSec ? duration : end - CUT_RULES.margin;
    if (cutEnd - cutStart < 0.1) return;
    const peak = peakDb(energy, start, end);
    const reason: CutReason = peak <= levels.noiseDb + CUT_RULES.breathAboveNoiseDb ? "silence" : "breath";
    cuts.push({
      start: round3(cutStart),
      end: round3(cutEnd),
      reason,
      label: `${reason === "silence" ? "Silêncio" : "Respiro ou pausa"} de ${fmt(end - start)} (${fmt(start)} a ${fmt(end)})`,
    });
  };
  for (let i = 0; i < frames; i += 1) {
    const quiet = db[i] < levels.thresholdDb;
    if (quiet && runStart < 0) runStart = i;
    else if (!quiet && runStart >= 0) close(i);
  }
  if (runStart >= 0) close(frames);
  return cuts;
}

/* ---------------- retakes ---------------- */

/**
 * A legenda bate com o áudio? Legenda do roteiro (tempo estimado) espalha palavras por
 * cima de silêncio; transcrição real não. Acima de 20% das palavras em silêncio, os
 * tempos não servem para achar retakes.
 */
export function captionsMatchAudio(words: readonly CaptionWord[], energy: EnergyFrames, levels = silenceLevels(energy)): { ok: boolean; silentRatio: number } {
  if (words.length === 0) return { ok: false, silentRatio: 0 };
  // Mesmo limiar adaptativo do silêncio (sala barulhenta não passa por fala); nunca abaixo do piso da R3.
  const threshold = Math.max(levels.thresholdDb, SPEECH_PEAK_DB);
  let silent = 0;
  for (const word of words) if (peakDb(energy, word.start, word.end) < threshold) silent += 1;
  const silentRatio = silent / words.length;
  return { ok: silentRatio <= CUT_RULES.maxSilentWordRatio, silentRatio };
}

/**
 * Retakes: a mesma frase (3+ palavras seguidas, semelhança ≥ 0,8) recomeçada até 12 s
 * depois, com no máximo 6 palavras a mais na primeira tentativa, e o recomeço vem depois
 * de uma hesitação (pausa de 0,25 s, ou reticências/travessão na palavra anterior).
 * Corta do começo da primeira tentativa até o recomeço (fica a última, que é a que a
 * pessoa terminou).
 * Não contam:
 * - repetição colada ("compra compra compra"): as tentativas não se sobrepõem;
 * - repetição de efeito sem pausa ("…pode fazer por você, o que você pode fazer…"):
 *   vírgula sozinha não é hesitação (o Whisper põe vírgula em toda pausa curta);
 * - frase repetida inteira e fechada ("Corre que acaba, corre que acaba!"): a segunda
 *   vez termina com ponto final/exclamação/interrogação, ou no fim da fala, então é
 *   ênfase, não recomeço.
 */
export function detectRetakes(words: readonly CaptionWord[]): CutRange[] {
  const tokens = words.map((word) => normalizeToken(word.text));
  const same = (a: number, b: number) => Boolean(tokens[a]) && tokenSimilarity(tokens[a], tokens[b]) >= CUT_RULES.retakeSimilarity;
  const hesitates = (j: number) => j > 0 && (words[j].start - words[j - 1].end >= CUT_RULES.retakePause || /(…|\.\.\.|[—–-])$/.test(words[j - 1].text.trim()));
  // Recomeço continua depois do trecho repetido; se fecha a frase ali, é ênfase.
  const continues = (j: number, k: number) => j + k < words.length && !/[.!?]$/.test(words[j + k - 1].text.trim());
  const isRetake = (first: number, again: number, k: number) =>
    k >= CUT_RULES.retakeMinWords && first + k <= again && again - first <= k + CUT_RULES.retakeMaxExtraWords && hesitates(again) && continues(again, k);
  const cuts: CutRange[] = [];
  let i = 0;
  while (i < words.length) {
    let found: { j: number; k: number } | null = null;
    for (let j = i + 1; j < words.length && words[j].start - words[i].start <= CUT_RULES.retakeMaxSpan; j += 1) {
      let k = 0;
      while (j + k < words.length && i + k < j && same(i + k, j + k)) k += 1;
      // A primeira tentativa pode ir um pouco além do trecho repetido antes de parar.
      if (isRetake(i, j, k)) {
        found = { j, k };
        break;
      }
    }
    if (!found) {
      i += 1;
      continue;
    }
    // Encadeia: "a b c / a b c / a b c d" corta as duas primeiras tentativas.
    let { j } = found;
    for (;;) {
      let next: number | null = null;
      for (let m = j + 1; m < words.length && words[m].start - words[j].start <= CUT_RULES.retakeMaxSpan; m += 1) {
        let k = 0;
        while (m + k < words.length && j + k < m && same(j + k, m + k)) k += 1;
        if (isRetake(j, m, k)) {
          next = m;
          break;
        }
      }
      if (next === null) break;
      j = next;
    }
    // Corta no meio das pausas: antes da primeira tentativa e antes do recomeço.
    const before = i > 0 ? words[i - 1].end : 0;
    const start = Math.max(before, words[i].start - 0.05);
    const end = Math.max(start + 0.1, words[j].start - 0.05);
    const phrase = words
      .slice(i, i + found.k)
      .map((word) => word.text)
      .join(" ");
    cuts.push({
      start: round3(start),
      end: round3(end),
      reason: "retake",
      label: `Retake: “${phrase.length > 40 ? `${phrase.slice(0, 40).trimEnd()}…` : phrase}” dito de novo (tentativa de ${fmt(words[i].start)} a ${fmt(words[j].start)} sai)`,
    });
    i = j;
  }
  return cuts;
}

/* ---------------- mudança de cena ---------------- */

const HIST_BINS = 16;

/**
 * Histograma de cor (16 faixas por canal R, G, B, normalizado por canal) de pixels RGBA,
 * como sai de `getImageData`. Base da comparação entre quadros.
 */
export function frameHistogram(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const hist = new Float32Array(HIST_BINS * 3);
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return hist;
  const shift = 8 - Math.log2(HIST_BINS);
  for (let p = 0; p < pixels; p += 1) {
    hist[rgba[p * 4] >> shift] += 1;
    hist[HIST_BINS + (rgba[p * 4 + 1] >> shift)] += 1;
    hist[2 * HIST_BINS + (rgba[p * 4 + 2] >> shift)] += 1;
  }
  for (let i = 0; i < hist.length; i += 1) hist[i] /= pixels;
  return hist;
}

/** Distância entre histogramas, de 0 (iguais) a 1 (nenhuma cor em comum): média por canal de ½·L1. */
export function histogramDistance(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / 2 / (a.length / HIST_BINS);
}

/**
 * Mudança de cena: entre dois quadros seguidos do mesmo clipe, distância ≥ 0,35. Mudanças
 * com menos de 1 s entre si ficam só com a maior (flash, movimento rápido).
 * O ponto de divisão é o quadro novo.
 */
export function detectSceneChanges(frames: readonly SceneFrame[]): SceneSplit[] {
  const ordered = [...frames].sort((a, b) => a.t - b.t);
  const found: SceneSplit[] = [];
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const cur = ordered[i];
    if (prev.clipId !== cur.clipId) continue;
    const score = histogramDistance(prev.histogram, cur.histogram);
    if (score < CUT_RULES.sceneThreshold) continue;
    const last = found[found.length - 1];
    if (last && cur.t - last.at < CUT_RULES.sceneMinGap) {
      if (score > last.score) found[found.length - 1] = { at: round3(cur.t), score, from: round3(prev.t) };
      continue;
    }
    found.push({ at: round3(cur.t), score, from: round3(prev.t) });
  }
  return found;
}

/**
 * Refina uma troca de cena com quadros densos (ex.: 30 por segundo) entre o quadro
 * anterior e o detectado: o ponto vira o quadro com a maior mudança em relação ao
 * anterior. Sem quadros suficientes, fica o ponto original.
 */
export function refineSceneChange(split: SceneSplit, dense: readonly SceneFrame[]): SceneSplit {
  const ordered = [...dense].sort((a, b) => a.t - b.t);
  let best: { t: number; score: number } | null = null;
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i].clipId !== ordered[i - 1].clipId) continue;
    const score = histogramDistance(ordered[i - 1].histogram, ordered[i].histogram);
    if (!best || score > best.score) best = { t: ordered[i].t, score };
  }
  if (!best || best.score < CUT_RULES.sceneThreshold) return split;
  return { ...split, at: round3(best.t) };
}

/** Instantes de amostragem de um clipe (no arquivo e na linha do tempo), 4 por segundo. */
export function sceneSampleTimes(clip: Pick<VideoClip, "start" | "in" | "duration">, fps: number = CUT_RULES.sceneFps): { source: number; timeline: number }[] {
  const step = 1 / fps;
  const out: { source: number; timeline: number }[] = [];
  for (let offset = 0; offset < clip.duration - 0.02; offset += step) {
    out.push({ source: round3(clip.in + offset), timeline: round3(clip.start + offset) });
  }
  return out;
}

/* ---------------- montagem da linha do tempo nova ---------------- */

/** Junta trechos sobrepostos (ou colados) numa lista ordenada de intervalos. */
export function mergeIntervals(ranges: readonly { start: number; end: number }[]): { start: number; end: number }[] {
  const sorted = ranges.filter((range) => range.end > range.start).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end + 0.001) last.end = Math.max(last.end, range.end);
    else out.push({ start: range.start, end: range.end });
  }
  return out;
}

/** Pedaço que fica: trecho [start, end) da linha do tempo atual, dentro do clipe `clip`. */
type Piece = { clip: VideoClip; start: number; end: number };

function keptPieces(clips: readonly VideoClip[], removed: readonly { start: number; end: number }[]): Piece[] {
  const pieces: Piece[] = [];
  for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
    let cursor = clip.start;
    const end = clip.start + clip.duration;
    for (const cut of removed) {
      if (cut.end <= cursor || cut.start >= end) continue;
      if (cut.start > cursor) pieces.push({ clip, start: cursor, end: Math.min(cut.start, end) });
      cursor = Math.max(cursor, cut.end);
      if (cursor >= end) break;
    }
    if (cursor < end) pieces.push({ clip, start: cursor, end });
  }
  return pieces;
}

/** Divide os pedaços nas mudanças de cena (longe das bordas); devolve também as divisões usadas. */
function splitPieces(pieces: Piece[], splits: readonly SceneSplit[]): { pieces: Piece[]; used: SceneSplit[] } {
  const out: Piece[] = [];
  const used: SceneSplit[] = [];
  for (const piece of pieces) {
    let cursor = piece.start;
    for (const split of splits) {
      if (split.at - cursor < CUT_RULES.minPiece || piece.end - split.at < CUT_RULES.minPiece) continue;
      out.push({ ...piece, start: cursor, end: split.at });
      used.push(split);
      cursor = split.at;
    }
    out.push({ ...piece, start: cursor, end: piece.end });
  }
  return { pieces: out, used };
}

/** Tempo novo de um instante da linha do tempo atual (trechos cortados encolhem para a borda). */
function remapper(pieces: readonly Piece[]): (t: number) => number {
  return (t: number) => {
    let acc = 0;
    for (const piece of pieces) {
      if (t <= piece.start) break;
      acc += Math.min(t, piece.end) - piece.start;
    }
    return round3(acc);
  };
}

export type CutsResult = {
  doc: SceneDocument;
  /** Segundos removidos (cortes + pedaços curtos absorvidos + buracos fechados). */
  removedSeconds: number;
  /** Cortes que entraram (depois de juntar e de respeitar o teto de clipes). */
  cuts: CutRange[];
  splits: SceneSplit[];
  notes: string[];
};

/**
 * Aplica cortes e divisões numa cópia: clipes recortados e juntados a partir de 0,
 * legenda e janelas das camadas no tempo novo. Respeita os limites da F4 (até 40 clipes,
 * vídeo com ao menos 1 s); para caber em 40 clipes, primeiro saem as divisões de cena e
 * depois os cortes menores, com observação.
 */
export function applyCuts(doc: SceneDocument, cutsIn: readonly CutRange[], splitsIn: readonly SceneSplit[] = []): CutsResult {
  const timeline = doc.video;
  if (!timeline) throw new Error("Esta peça não é um vídeo.");
  const notes: string[] = [];
  const duration = timeline.duration;
  let cuts = cutsIn
    .map((cut) => ({ ...cut, start: Math.max(0, cut.start), end: Math.min(duration, cut.end) }))
    .filter((cut) => cut.end - cut.start >= 0.05);
  let splits = [...splitsIn].filter((split) => split.at > 0 && split.at < duration).sort((a, b) => a.at - b.at);

  const build = () => {
    let removed = mergeIntervals(cuts);
    let pieces = keptPieces(timeline.clips, removed);
    // Pedaço curto demais entre cortes: sai junto (senão vira um piscar na tela).
    // Só pedaços criados pelos cortes (encostam num corte e não são o clipe original inteiro).
    const touches = (piece: Piece) => removed.some((cut) => Math.abs(cut.end - piece.start) < 1e-6 || Math.abs(cut.start - piece.end) < 1e-6);
    const intact = (piece: Piece) => Math.abs(piece.start - piece.clip.start) < 1e-6 && Math.abs(piece.end - (piece.clip.start + piece.clip.duration)) < 1e-6;
    const tiny = pieces.filter((piece) => piece.end - piece.start < CUT_RULES.minPiece && touches(piece) && !intact(piece));
    if (tiny.length) {
      removed = mergeIntervals([...removed, ...tiny]);
      pieces = keptPieces(timeline.clips, removed);
    }
    // Divisão só dentro do que fica e longe das bordas: pedaços de clipe com o mesmo id de origem.
    const relevant = splits.filter((split) => !removed.some((cut) => split.at >= cut.start - CUT_RULES.minPiece && split.at <= cut.end + CUT_RULES.minPiece));
    const divided = splitPieces(pieces, relevant);
    return { pieces: divided.pieces, absorbed: tiny.length, splitsUsed: divided.used };
  };

  let built = build();
  let droppedSplits = 0;
  let droppedCuts = 0;
  while (built.pieces.length > SCENE_LIMITS.maxClips) {
    if (built.splitsUsed.length) {
      // Sai a divisão de cena menos marcada entre as que de fato criam clipe.
      const weakest = built.splitsUsed.reduce((min, split) => (split.score < min.score ? split : min));
      splits = splits.filter((split) => split !== weakest);
      droppedSplits += 1;
    } else if (cuts.length) {
      const smallest = cuts.reduce((min, cut) => (cut.end - cut.start < min.end - min.start ? cut : min));
      cuts = cuts.filter((cut) => cut !== smallest);
      droppedCuts += 1;
    } else break;
    built = build();
  }
  if (droppedSplits) notes.push(`Limite de ${SCENE_LIMITS.maxClips} clipes: ${droppedSplits} divisão(ões) de cena ficaram de fora.`);
  if (droppedCuts) notes.push(`Limite de ${SCENE_LIMITS.maxClips} clipes: ${droppedCuts} corte(s) menor(es) ficaram de fora.`);
  if (built.absorbed) notes.push(`${built.absorbed} pedaço(s) com menos de ${String(CUT_RULES.minPiece).replace(".", ",")} s na borda de cortes saíram junto, para não piscar na tela.`);

  const { pieces } = built;
  const newDuration = round3(pieces.reduce((sum, piece) => sum + (piece.end - piece.start), 0));
  if (pieces.length === 0 || newDuration < 1) throw new Error("Os cortes deixariam o vídeo com menos de 1 s: nada foi proposto.");

  // Clipes: o primeiro pedaço de cada clipe mantém o id; os outros ganham ids novos.
  const draft = { ...timeline, clips: [...timeline.clips] };
  const usedIds = new Set<string>();
  const clips: VideoClip[] = pieces.map((piece) => {
    let id = piece.clip.id;
    if (usedIds.has(id)) {
      id = nextClipId(draft, piece.clip.id.replace(/-\d+$/, ""));
      draft.clips.push({ ...piece.clip, id });
    }
    usedIds.add(id);
    return {
      ...piece.clip,
      id,
      start: round3(piece.start),
      in: round3(piece.clip.in + (piece.start - piece.clip.start)),
      duration: round3(piece.end - piece.start),
    };
  });

  const remap = remapper(pieces);
  const words: CaptionWord[] = [];
  let droppedWords = 0;
  for (const word of timeline.captions?.words ?? []) {
    const start = remap(word.start);
    const end = Math.min(newDuration, remap(word.end));
    const previous = words[words.length - 1];
    const safeStart = previous ? Math.max(start, previous.end) : start;
    if (end - safeStart < 0.04) {
      droppedWords += 1;
      continue;
    }
    words.push({ text: word.text, start: safeStart, end });
  }
  if (droppedWords) notes.push(`${droppedWords} palavra(s) da legenda estavam nos trechos cortados e saíram.`);

  const remapLayer = (layer: SceneLayer): SceneLayer => {
    if (!layer.time) return layer;
    const end = Math.max(0.1, remap(layer.time.end));
    const start = Math.min(remap(layer.time.start), round3(end - 0.1));
    return { ...layer, time: { start, end } };
  };

  const captions = timeline.captions && words.length ? { ...timeline.captions, words } : undefined;
  const remapped: SceneDocument = {
    ...doc,
    pages: doc.pages.map((page) => ({ ...page, layers: page.layers.map(remapLayer) })),
    video: { ...timeline, ...(captions ? { captions } : {}) },
  };
  if (!captions) delete remapped.video!.captions;
  // withClips junta os clipes a partir de 0, ajusta a duração e refaz a camada do template.
  const next = withClips(remapped, clips, { ripple: true });

  const usedCuts = cuts.filter((cut) => cut.end - cut.start >= 0.05).sort((a, b) => a.start - b.start);
  return {
    doc: next,
    removedSeconds: round3(duration - newDuration),
    cuts: usedCuts,
    splits: built.splitsUsed,
    notes,
  };
}

/* ---------------- plano completo ---------------- */

export type AutoCutsOptions = { silences: boolean; retakes: boolean; scenes: boolean };

export type AutoCutsAnalysis = {
  /** Energia do áudio mixado da linha do tempo (null: vídeo sem áudio). */
  energy: EnergyFrames | null;
  /** Quadros amostrados (vazio quando a mudança de cena não foi pedida). */
  frames: readonly SceneFrame[];
  options: AutoCutsOptions;
  /** Quadros densos (30 por segundo) em volta de cada troca detectada, para achar o quadro exato. */
  denseFrames?: readonly SceneFrame[];
  /** Clipes que não entram no áudio (sem trilha de áudio, sem decodificador ou volume 0). */
  mutedClipIds?: readonly string[];
};

export type AutoCutsPlan = {
  doc: SceneDocument | null;
  cuts: CutRange[];
  splits: SceneSplit[];
  removedSeconds: number;
  notes: string[];
};

/**
 * Regras da R4 sobre a peça: silêncios e respiros (energia), retakes (legenda atual,
 * se ela bate com o áudio) e divisões por mudança de cena. Devolve o documento proposto
 * (null = nada a cortar) e as observações de cada decisão.
 */
export function planAutoCuts(doc: SceneDocument, analysis: AutoCutsAnalysis): AutoCutsPlan {
  const timeline = doc.video;
  if (!timeline) throw new Error("Esta peça não é um vídeo.");
  const { energy, options } = analysis;
  const notes: string[] = [];
  const cuts: CutRange[] = [];

  // Clipe mudo (B-roll sem áudio, volume 0) é silêncio de propósito: nunca é cortado por silêncio.
  const muted = new Set([...(analysis.mutedClipIds ?? []), ...timeline.clips.filter((clip) => clip.volume === 0).map((clip) => clip.id)]);
  const audible = mergeIntervals(timeline.clips.filter((clip) => !muted.has(clip.id)).map((clip) => ({ start: clip.start, end: clip.start + clip.duration })));

  if (options.silences) {
    if (!energy || audible.length === 0) notes.push("O vídeo não tem áudio: sem silêncios para cortar.");
    else {
      const levels = silenceLevels(energy);
      const found = detectSilences(energy, timeline.duration, levels).flatMap((cut) =>
        audible
          .map((range) => ({ ...cut, start: round3(Math.max(cut.start, range.start)), end: round3(Math.min(cut.end, range.end)) }))
          .filter((part) => part.end - part.start >= 0.1),
      );
      if (muted.size > 0) notes.push(`${muted.size} clipe(s) sem áudio (ou com volume 0) ficam fora do corte de silêncio.`);
      notes.push(
        found.length
          ? `Silêncio medido abaixo de ${dbfs(levels.thresholdDb)} dBFS (ruído de fundo ${dbfs(levels.noiseDb)}, fala ${dbfs(levels.speechDb)}): ${found.length} pausa(s) de ${fmt(CUT_RULES.minSilence)} ou mais.`
          : `Nenhuma pausa de ${fmt(CUT_RULES.minSilence)} ou mais abaixo de ${dbfs(levels.thresholdDb)} dBFS.`,
      );
      cuts.push(...found);
    }
  }

  if (options.retakes) {
    const words = timeline.captions?.words ?? [];
    if (words.length === 0) notes.push("Retakes: o vídeo não tem legenda. Gere a legenda automática antes para achar frases repetidas.");
    else if (!energy) notes.push("Retakes: sem áudio para conferir a legenda.");
    else {
      const match = captionsMatchAudio(words, energy);
      if (!match.ok) {
        notes.push(
          `Retakes: ${Math.round(match.silentRatio * 100)}% das palavras da legenda caem em silêncio (parece a legenda do roteiro, com tempo estimado). Gere a legenda automática para achar frases repetidas.`,
        );
      } else {
        const found = detectRetakes(words);
        notes.push(found.length ? `Retakes: ${found.length} frase(s) recomeçada(s); fica a última tentativa.` : "Retakes: nenhuma frase recomeçada na legenda.");
        // Pausa dentro de um retake já sai com ele: não aparece duas vezes na lista.
        const inside = (cut: CutRange) => found.some((retake) => cut.start >= retake.start && cut.end <= retake.end);
        const covered = cuts.filter(inside).length;
        if (covered) notes.push(`${covered} pausa(s) dentro dos retakes saem junto com eles.`);
        cuts.splice(0, cuts.length, ...cuts.filter((cut) => !inside(cut)), ...found);
      }
    }
  }

  let splits: SceneSplit[] = [];
  if (options.scenes) {
    // Bordas de clipe já são cortes: divisão a menos de 0,25 s delas não acrescenta nada.
    const edges = timeline.clips.flatMap((clip) => [clip.start, clip.start + clip.duration]);
    const dense = analysis.denseFrames ?? [];
    splits = detectSceneChanges(analysis.frames)
      .map((split) => (split.from === undefined ? split : refineSceneChange(split, dense.filter((frame) => frame.t >= split.from! - 1e-6 && frame.t <= split.at + 1e-6))))
      .filter((split) => edges.every((edge) => Math.abs(edge - split.at) >= CUT_RULES.minPiece));
    if (splits.length === 0) notes.push("Mudança de cena: nenhuma troca brusca dentro dos clipes.");
  }

  if (cuts.length === 0 && splits.length === 0) return { doc: null, cuts: [], splits: [], removedSeconds: 0, notes };

  const result = applyCuts(doc, cuts, splits);
  if (splits.length > 0) {
    const used = result.splits.length;
    const absorbed = splits.length - used;
    notes.push(
      `Mudança de cena: ${splits.length} ponto(s)` +
        (used ? `; ${used} ${used === 1 ? "divide" : "dividem"} o clipe ali (nada é apagado)` : "") +
        (absorbed ? `; ${absorbed} ${absorbed === 1 ? "cai" : "caem"} dentro ou na borda de um corte, que já separa as cenas` : "") +
        ".",
    );
  }
  notes.push(...result.notes);
  if (result.removedSeconds > 0) {
    const share = result.removedSeconds / timeline.duration;
    notes.push(`O vídeo passa de ${fmt(timeline.duration)} para ${fmt(timeline.duration - result.removedSeconds)} (${Math.round(share * 100)}% cortado).`);
    if (share > 0.5) notes.push("Mais da metade do vídeo sai: confira os trechos antes de aplicar.");
  }
  return { doc: result.doc, cuts: result.cuts, splits: result.splits, removedSeconds: result.removedSeconds, notes };
}

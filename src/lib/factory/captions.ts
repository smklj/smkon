/**
 * Fábrica de Reels R3 — legenda automática grátis.
 *
 * O Whisper roda no navegador (transformers.js, WASM) sobre o áudio mixado da linha do
 * tempo e devolve palavras com tempo. Este módulo, puro, transforma essa saída numa
 * `CaptionTrack` válida (limites da F4: até 1500 palavras, palavra até 40 caracteres, em
 * ordem e sem sobreposição) e decide quando ficar com a legenda do roteiro:
 *
 * 1. limpa a transcrição (marcas de não-fala como [Música], pontuação solta, laços de
 *    repetição e créditos que o Whisper inventa, como "Legendas pela comunidade Amara.org");
 * 2. tira palavras "ouvidas" em silêncio (energia do áudio abaixo do limiar);
 * 3. corrige a grafia pelo roteiro quando a palavra ouvida é a mesma do roteiro
 *    (nomes de produto e marca saem como foram escritos), sem mexer no tempo;
 * 4. sem fala no vídeo, a legenda fica a do roteiro (fallback).
 *
 * Preço dito na fala vira só aviso: a legenda não passa pela checagem de vínculo das
 * camadas, então a pessoa confere (regra em vigor: preço sem vínculo é aviso).
 */

import { activeRatio, peakDb, type EnergyFrames } from "../scene/audio-energy.ts";
import { SCENE_LIMITS } from "../scene/schema.ts";
import type { CaptionWord } from "../scene/types.ts";
import { captionsFromScript } from "../scene/video.ts";
import { hasPriceText } from "./script.ts";

/** Saída do pipeline "automatic-speech-recognition" com `return_timestamps: "word"`. */
export type AsrChunk = { text: string; timestamp: readonly [number, number | null] | readonly number[] };

/** Palavra precisa chegar a este pico (dBFS) para contar como fala. */
export const SPEECH_PEAK_DB = -45;
/** Abaixo desta fração de tempo com som, o vídeo é tratado como sem fala. */
export const MIN_ACTIVE_RATIO = 0.02;
const ACTIVE_DB = -40;
const MIN_WORD_SECONDS = 0.04;
const DEFAULT_WORD_SECONDS = 0.3;
/** A partir de quantas repetições seguidas da mesma palavra é laço do modelo. */
const LOOP_RUN = 5;
/** Semelhança mínima (0–1) para trocar a palavra ouvida pela do roteiro. */
const ALIGN_MIN_SIMILARITY = 0.75;
/** Teto de células do alinhamento (palavras × palavras do roteiro). */
const ALIGN_MAX_CELLS = 3_000_000;

/** Créditos que o Whisper escreve sozinho em trechos sem fala (normalizados). */
const HALLUCINATED_PHRASES = [
  "legendas pela comunidade amara org",
  "legenda pela comunidade amara org",
  "legendas pela comunidade de amara org",
  "subtitles by the amara org community",
  "sous titres realises para la communaute d amara org",
  "subtitulos realizados por la comunidad de amara org",
].map((phrase) => phrase.split(" "));

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** Minúsculas, sem acento e sem pontuação: base das comparações. */
export function normalizeToken(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const hasWordChar = (text: string) => /[\p{L}\p{N}]/u.test(text);

export type CleanStats = { nonSpeech: number; loops: number; hallucinated: number; outOfRange: number; split: number; truncated: number };

/** Divide um texto em pedaços de até `max` caracteres (primeiro por hífen ou barra). */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts = text.split(/(?<=[-/])/).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (part.length <= max) {
      const last = out.length ? out[out.length - 1] : null;
      if (last !== null && last.length + part.length <= max) out[out.length - 1] = last + part;
      else out.push(part);
      continue;
    }
    for (let i = 0; i < part.length; i += max) out.push(part.slice(i, i + max));
  }
  return out;
}

/** Divide o intervalo pelo tamanho de cada pedaço. */
function spread(pieces: string[], start: number, end: number): CaptionWord[] {
  if (pieces.length === 1) return [{ text: pieces[0], start, end }];
  const total = pieces.reduce((sum, piece) => sum + Math.max(1, piece.length), 0);
  let cursor = start;
  return pieces.map((text, index) => {
    const wordStart = cursor;
    cursor = index === pieces.length - 1 ? end : cursor + ((end - start) * Math.max(1, text.length)) / total;
    return { text, start: wordStart, end: cursor };
  });
}

/** Remove sequências de créditos inventados (comparação normalizada, palavra a palavra). */
function removePhrases(words: CaptionWord[], stats: CleanStats): CaptionWord[] {
  const norms = words.map((word) => normalizeToken(word.text));
  const drop = new Uint8Array(words.length);
  for (let i = 0; i < words.length; i += 1) {
    for (const phrase of HALLUCINATED_PHRASES) {
      // "Amara.org" pode vir como uma palavra ("amaraorg") ou duas ("amara", "org").
      let j = i;
      let k = 0;
      while (j < words.length && k < phrase.length) {
        if (norms[j] === phrase[k]) {
          j += 1;
          k += 1;
        } else if (phrase[k] === "amara" && phrase[k + 1] === "org" && norms[j] === "amaraorg") {
          j += 1;
          k += 2;
        } else break;
      }
      if (k === phrase.length) {
        for (let m = i; m < j; m += 1) drop[m] = 1;
        stats.hallucinated += j - i;
        break;
      }
    }
  }
  return words.filter((_, index) => !drop[index]);
}

/** Laço do modelo: a mesma palavra 5+ vezes seguidas vira 2. */
function collapseLoops(words: CaptionWord[], stats: CleanStats): CaptionWord[] {
  const out: CaptionWord[] = [];
  let i = 0;
  while (i < words.length) {
    const norm = normalizeToken(words[i].text);
    let j = i + 1;
    while (j < words.length && norm && normalizeToken(words[j].text) === norm) j += 1;
    const run = j - i;
    if (run >= LOOP_RUN) {
      out.push(words[i], words[i + 1]);
      stats.loops += run - 2;
    } else {
      for (let m = i; m < j; m += 1) out.push(words[m]);
    }
    i = j;
  }
  return out;
}

/**
 * Palavras do Whisper → palavras da legenda, dentro de [0, duration): texto limpo, uma
 * palavra por item, até 40 caracteres, tempos em ordem, sem sobreposição e com duração
 * mínima. Não aplica o teto de palavras (feito em `finalizeCaptionWords`).
 */
export function cleanAsrWords(chunks: readonly AsrChunk[], duration: number): { words: CaptionWord[]; stats: CleanStats } {
  const stats: CleanStats = { nonSpeech: 0, loops: 0, hallucinated: 0, outOfRange: 0, split: 0, truncated: 0 };
  const max = SCENE_LIMITS.maxCaptionWordLength;
  const raw: { text: string; start: number; end: number | null }[] = [];
  let bracket = 0;
  for (const chunk of chunks) {
    const text = String(chunk?.text ?? "").trim();
    const start = Number(chunk?.timestamp?.[0]);
    const endValue = chunk?.timestamp?.[1];
    const end = endValue === null || endValue === undefined ? null : Number(endValue);
    if (!text || !Number.isFinite(start)) continue;
    // Marcas de não-fala: [Música], (risos), ♪ ... ♪ — podem vir quebradas em vários pedaços.
    const opens = (text.match(/[[(]/g) ?? []).length;
    const closes = (text.match(/[\])]/g) ?? []).length;
    if (bracket > 0 || /^[[(]/.test(text)) {
      bracket = Math.max(0, bracket + opens - closes);
      stats.nonSpeech += 1;
      continue;
    }
    if (/[♪♫]/.test(text) || /^\*.*\*$/.test(text)) {
      stats.nonSpeech += 1;
      continue;
    }
    raw.push({ text, start, end: end !== null && Number.isFinite(end) ? end : null });
  }

  // Pontuação solta gruda na palavra anterior; fim ausente vira o início da próxima.
  const joined: CaptionWord[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!hasWordChar(item.text)) {
      const last = joined[joined.length - 1];
      if (last && last.text.length + item.text.length <= max) last.text += item.text;
      else stats.nonSpeech += 1;
      continue;
    }
    const next = raw.slice(i + 1).find((candidate) => candidate.start > item.start);
    // Fim ausente ou de duração zero (comum na última palavra antes de um corte): duração
    // padrão, sem invadir a próxima palavra.
    const end = item.end !== null && item.end > item.start ? item.end : Math.min(item.start + DEFAULT_WORD_SECONDS, next ? next.start : Infinity);
    joined.push({ text: item.text, start: item.start, end });
  }

  // Uma palavra por item (o modelo às vezes junta "R$ 59") e no máximo 40 caracteres.
  const pieces: CaptionWord[] = [];
  for (const word of joined) {
    const parts = word.text.split(/\s+/).filter(Boolean).flatMap((part) => splitLong(part, max));
    if (parts.length > 1) stats.split += parts.length - 1;
    pieces.push(...spread(parts, word.start, word.end));
  }

  let words = collapseLoops(removePhrases(pieces, stats), stats);

  // Dentro do vídeo, em ordem, sem sobreposição.
  words = words.filter((word) => {
    const inside = word.start < duration - MIN_WORD_SECONDS && word.end > 0;
    if (!inside) stats.outOfRange += 1;
    return inside;
  });
  words.sort((a, b) => a.start - b.start);
  const out: CaptionWord[] = [];
  let previousEnd = 0;
  for (let i = 0; i < words.length; i += 1) {
    const nextStart = i + 1 < words.length ? Math.max(words[i + 1].start, 0) : duration;
    let start = round3(Math.max(0, words[i].start, previousEnd));
    let end = round3(Math.min(duration, Math.max(words[i].end, start + MIN_WORD_SECONDS)));
    // Não invade a próxima palavra quando há espaço para as duas.
    if (end > nextStart && nextStart - start >= MIN_WORD_SECONDS) end = round3(nextStart);
    if (end <= start) {
      start = round3(previousEnd);
      end = round3(Math.min(duration, start + MIN_WORD_SECONDS));
    }
    if (end <= start || start >= duration) {
      stats.outOfRange += 1;
      continue;
    }
    out.push({ text: words[i].text, start, end });
    previousEnd = end;
  }
  return { words: out, stats };
}

/** Tira palavras sem energia de fala no áudio (o modelo "ouviu" algo no silêncio). */
export function dropSilentWords(words: readonly CaptionWord[], energy: EnergyFrames, peakThresholdDb = SPEECH_PEAK_DB): { words: CaptionWord[]; dropped: number } {
  const kept = words.filter((word) => peakDb(energy, Math.max(0, word.start - 0.05), word.end + 0.05) >= peakThresholdDb);
  return { words: kept, dropped: words.length - kept.length };
}

/** O vídeo tem fala para transcrever? (som acima de -40 dBFS em ao menos 2% do tempo) */
export function hasSpeechEnergy(energy: EnergyFrames): boolean {
  return activeRatio(energy, ACTIVE_DB) >= MIN_ACTIVE_RATIO;
}

/** Semelhança 0–1 pela distância de edição entre os textos normalizados. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const previous = new Array<number>(b.length + 1);
  const current = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) previous[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

/**
 * Grafia do roteiro sobre o tempo do Whisper: alinha as duas sequências (Needleman-Wunsch,
 * custo de troca = 1 − semelhança) e, onde a palavra ouvida corresponde à do roteiro com
 * semelhança ≥ 0,75, usa o texto do roteiro (acento, maiúscula, nome de produto). Palavras
 * ditas fora do roteiro ficam como foram ouvidas; trechos do roteiro não ditos não entram.
 */
export function alignToScript(words: readonly CaptionWord[], script: string): { words: CaptionWord[]; replaced: number; skipped: boolean } {
  const max = SCENE_LIMITS.maxCaptionWordLength;
  const target = script.split(/\s+/).map((token) => token.trim()).filter((token) => token && hasWordChar(token) && token.length <= max);
  const n = words.length;
  const m = target.length;
  if (n === 0 || m === 0) return { words: [...words], replaced: 0, skipped: false };
  if (n * m > ALIGN_MAX_CELLS) return { words: [...words], replaced: 0, skipped: true };
  const a = words.map((word) => normalizeToken(word.text));
  const b = target.map(normalizeToken);
  const GAP = 0.6;
  const width = m + 1;
  const score = new Float64Array((n + 1) * width);
  const move = new Uint8Array((n + 1) * width); // 1 diagonal, 2 cima (palavra ouvida sobra), 3 esquerda (roteiro sobra)
  for (let i = 1; i <= n; i += 1) {
    score[i * width] = i * GAP;
    move[i * width] = 2;
  }
  for (let j = 1; j <= m; j += 1) {
    score[j] = j * GAP;
    move[j] = 3;
  }
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const diag = score[(i - 1) * width + j - 1] + (1 - tokenSimilarity(a[i - 1], b[j - 1]));
      const up = score[(i - 1) * width + j] + GAP;
      const left = score[i * width + j - 1] + GAP;
      let best = diag;
      let dir = 1;
      if (up < best) {
        best = up;
        dir = 2;
      }
      if (left < best) {
        best = left;
        dir = 3;
      }
      score[i * width + j] = best;
      move[i * width + j] = dir;
    }
  }
  const out = words.map((word) => ({ ...word }));
  let replaced = 0;
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const dir = move[i * width + j];
    if (dir === 1) {
      if (tokenSimilarity(a[i - 1], b[j - 1]) >= ALIGN_MIN_SIMILARITY && out[i - 1].text !== target[j - 1]) {
        out[i - 1].text = target[j - 1];
        replaced += 1;
      }
      i -= 1;
      j -= 1;
    } else if (dir === 2) i -= 1;
    else j -= 1;
  }
  return { words: out, replaced, skipped: false };
}

/** Trechos em que a fala cita preço (janela de até 3 palavras), para avisar. */
export function spokenPriceMentions(words: readonly CaptionWord[]): number[] {
  const hits: number[] = [];
  const join = (from: number, to: number) => words.slice(from, to).map((word) => word.text).join(" ");
  for (let i = 0; i < words.length; i += 1) {
    const to = Math.min(words.length, i + 3);
    if (!hasPriceText(join(i, to))) continue;
    // Começo do preço: a primeira palavra da janela com número ou moeda.
    let from = i;
    while (from + 1 < to && !/[\d$€]/.test(words[from].text)) from += 1;
    const at = words[from].start;
    if (hits.length === 0 || at - hits[hits.length - 1] > 2) hits.push(at);
  }
  return hits;
}

export type AutoCaptionsInput = {
  /** Saída do Whisper (null quando não rodou: vídeo sem áudio). */
  chunks: readonly AsrChunk[] | null;
  duration: number;
  /** Energia do áudio mixado (null sem áudio). */
  energy: EnergyFrames | null;
  /** Roteiro para corrigir a grafia e para o fallback. */
  script: string;
  /** Usar a grafia do roteiro onde casar (padrão: sim). */
  alignScript?: boolean;
  /** Legenda atual (fica, se a transcrição não achar fala). */
  current?: readonly CaptionWord[] | null;
};

export type AutoCaptionsResult = {
  /** Palavras prontas para a `CaptionTrack` (vazio = sem legenda possível). */
  words: CaptionWord[];
  source: "transcription" | "script" | "current" | "none";
  notes: string[];
};

const fmt = (seconds: number) => `${seconds.toFixed(1).replace(".", ",")} s`;

/** Aplica o teto de palavras da F4. */
function cap(words: CaptionWord[], notes: string[]): CaptionWord[] {
  if (words.length <= SCENE_LIMITS.maxCaptionWords) return words;
  notes.push(`A legenda tem limite de ${SCENE_LIMITS.maxCaptionWords} palavras: as ${words.length - SCENE_LIMITS.maxCaptionWords} do final ficaram de fora (a partir de ${fmt(words[SCENE_LIMITS.maxCaptionWords].start)}).`);
  return words.slice(0, SCENE_LIMITS.maxCaptionWords);
}

/**
 * Decide a legenda: transcrição limpa quando há fala; senão a legenda atual, ou a do
 * roteiro distribuída pelo vídeo. As notas explicam cada decisão para a pessoa.
 */
export function buildAutoCaptions(input: AutoCaptionsInput): AutoCaptionsResult {
  const notes: string[] = [];
  const duration = input.duration;
  const fallback = (reason: string): AutoCaptionsResult => {
    if (input.current && input.current.length) {
      return { words: [...input.current], source: "current", notes: [...notes, `${reason} A legenda atual foi mantida.`] };
    }
    const fromScript = captionsFromScript(input.script, 0, duration);
    if (fromScript.length) return { words: cap(fromScript, notes), source: "script", notes: [...notes, `${reason} A legenda saiu do roteiro, com tempo estimado.`] };
    return { words: [], source: "none", notes: [...notes, `${reason} Escreva o roteiro para ter legenda.`] };
  };

  if (!input.chunks || !input.energy) return fallback("O vídeo não tem áudio para transcrever.");
  if (!hasSpeechEnergy(input.energy)) return fallback("Não há fala no áudio do vídeo.");

  const { words: cleaned, stats } = cleanAsrWords(input.chunks, duration);
  const silent = dropSilentWords(cleaned, input.energy);
  let words = silent.words;
  const removed = stats.nonSpeech + stats.loops + stats.hallucinated + silent.dropped;
  if (removed > 0) notes.push(`${removed} trecho(s) fora da fala tirados da transcrição (música, silêncio ou repetição do modelo).`);
  if (words.length === 0) return fallback("A transcrição não achou palavras faladas.");

  if (input.alignScript !== false && input.script.trim()) {
    const aligned = alignToScript(words, input.script);
    words = aligned.words;
    if (aligned.skipped) notes.push("Roteiro longo demais para conferir a grafia palavra a palavra: ficou a grafia ouvida.");
    else if (aligned.replaced > 0) notes.push(`${aligned.replaced} palavra(s) com a grafia do roteiro.`);
  }

  for (const at of spokenPriceMentions(words)) {
    notes.push(`A fala cita preço em ${fmt(at)}: na legenda ele aparece sem vínculo com a evidência. Confira se bate com o preço verificado.`);
  }
  words = cap(words, notes);
  return { words, source: "transcription", notes };
}

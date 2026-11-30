/**
 * Fábrica de Reels · R2 — roteiro automático por regras (sem modelo, custo zero).
 *
 * Entrada: o produto, as evidências VERIFICADAS dele e os padrões de gancho das
 * referências guardadas na R1 (só as etiquetas: nada do texto de outro criador é
 * reaproveitado). Saída: um roteiro no modelo "smkon-reels":
 *   - gancho nos primeiros 3 s (texto na tela + fala);
 *   - o meio com o produto, até 3 benefícios verificados, prova e o preço;
 *   - chamada final nos últimos 3 s ("LINK NA BIO").
 *
 * Regras que não se negociam aqui:
 *   - preço só de evidência verificada vista até 7 dias antes do dia da publicação
 *     (mesma regra da fila, scene_evidence). O preço NUNCA vai para a fala/legenda:
 *     aparece na tela em camadas ligadas à evidência, com fonte e data;
 *   - benefícios e prova só de evidência verificada (o texto da afirmação revisada);
 *   - sem escassez inventada: o padrão "urgência" nunca é usado, e "antes e depois"
 *     também não (a mídia própria precisaria provar a transformação);
 *   - produto de afiliado leva o aviso de link de afiliado na legenda do post.
 *
 * Funções puras: a rota, o editor (navegador) e as próximas etapas (R5/R8) usam as mesmas.
 */
import { ValidationError } from "../http/errors.ts";
import { assertBindingsMatch, formatBinding, formatDateBr, UNBOUND_PRICE_PATTERN, type BindingData, type BindingEvidence } from "../scene/bindings.ts";
import { brtDay, PRICE_EVIDENCE_MAX_AGE_DAYS, priceEvidenceLastDay } from "../scene/assist/verify.ts";
import type { SceneFormat } from "../scene/geometry.ts";
import {
  CTA_SECONDS,
  HOOK_SECONDS,
  reelsDuration,
  reelsToScene,
  REELS_DEFAULTS,
  type ReelsParams,
  type SourceClip,
} from "../scene/templates/smkon-reels.ts";
import type { CaptionStyle, CaptionWord, SceneDocument } from "../scene/types.ts";
import { captionsFromScript } from "../scene/video.ts";
import { normalizeText } from "../references/hooks.ts";
import { HOOK_TAG_LABEL, HOOK_TAGS, type HookTag } from "../references/types.ts";

export const SCRIPT_VERSION = 1;

/** Fala confortável para legenda: 2,5 palavras por segundo. */
export const WORDS_PER_SECOND = 2.5;
/** Nenhum trecho do meio fica menos que isso na tela. */
export const MIN_BEAT_SECONDS = 1.5;
export const MAX_BENEFITS = 3;
/** Afirmação verificada mais longa que isso não vira fala (cortar mudaria o sentido). */
export const MAX_CLAIM_CHARS = 110;
/** Avaliação abaixo disso não é citada. */
export const MIN_RATING_TO_MENTION = 4;
/** Prova social pelo gancho: avaliação a partir disso. */
export const MIN_RATING_FOR_PROOF_HOOK = 4.5;
export const SCRIPT_CTA = REELS_DEFAULTS.cta;
/** Prova (avaliação, demanda) vista há mais que isso não é dita como atual. */
export const MAX_PROOF_AGE_DAYS = 90;

/**
 * Preço escrito em texto livre: moeda + número, "N reais" ou valor com centavos
 * (49,90 · 1.299,00 · 49.90). Fala e roteiro nunca levam preço: ele vai para a tela, ligado.
 */
const PRICE_IN_TEXT = [UNBOUND_PRICE_PATTERN, /\b(BRL|USD|EUR)\s?\d/i, /\b\d+([.,]\d+)?\s?reais\b/i, /\b\d{1,3}(\.\d{3})*,\d{2}\b/, /\b\d+\.\d{2}\b/];

export function hasPriceText(text: string): boolean {
  return PRICE_IN_TEXT.some((pattern) => pattern.test(text));
}

export const AFFILIATE_DISCLOSURE = "Link de afiliado: posso receber comissão pelas compras.";
const CAPTION_MAX = 2200;

export type ScriptPattern = (typeof USABLE_PATTERNS)[number];

/** Padrões que o roteiro pode usar (os outros são lidos nas referências, mas nunca usados). */
export const USABLE_PATTERNS = ["achado", "preco", "pergunta", "lista", "review", "comparacao", "tutorial", "prova_social"] as const satisfies readonly HookTag[];
const NEVER_USED: Partial<Record<HookTag, string>> = {
  urgencia: "urgência não é usada: escassez sem prova engana quem compra",
  antes_depois: "antes e depois não é usado: a mídia própria precisaria mostrar a transformação",
};
export const DEFAULT_PATTERN: ScriptPattern = "achado";

export type ScriptProduct = {
  id: string;
  name: string;
  currency: string;
  status: string;
  revenueDomain: "owned_sales" | "affiliate" | "paid_media";
};

/** Evidência do produto com o texto da afirmação (só as verificadas entram). */
export type ScriptEvidence = BindingEvidence & { claim: string };

/** Etiquetas de gancho de uma referência ativa da R1 e se ela está ligada a este produto. */
export type ScriptReference = { tags: readonly HookTag[]; sameProduct: boolean };

export type ScriptInput = {
  product: ScriptProduct;
  evidence: readonly ScriptEvidence[];
  references: readonly ScriptReference[];
  /** Dia da publicação (aaaa-mm-dd, Brasília); padrão hoje. */
  publishOn?: string;
  /** Padrão escolhido pela pessoa; sem ele, o das referências. */
  pattern?: ScriptPattern;
  now?: Date;
};

export type BeatRole = "intro" | "benefit" | "proof" | "price";

/** Trecho do meio, ainda sem tempo. `priority`: 1 entra primeiro; `order`: posição no vídeo. */
export type BeatDraft = {
  role: BeatRole;
  text: string;
  priority: number;
  order: number;
  evidenceId?: string;
  /** Versões mais curtas, tentadas em ordem quando o texto não cabe (ex.: nome com menos palavras). */
  shorter?: string[];
};

export type TimedBeat = { role: BeatRole | "hook" | "cta"; text: string; start: number; end: number; evidenceId?: string };

export type ScriptPrice = {
  productId: string;
  evidenceId: string;
  /** Texto exato das camadas ligadas (formatBinding). */
  price: string;
  priceSource: string;
  /** Último dia (aaaa-mm-dd, Brasília) em que o preço vale para publicar. */
  validUntil: string;
};

/** Roteiro sem tempo: o mesmo serve para qualquer duração (timeScript). */
export type ReelsScript = {
  version: typeof SCRIPT_VERSION;
  productId: string;
  productName: string;
  /** Padrões em ordem de preferência (o primeiro que couber vira o gancho). */
  patterns: ScriptPattern[];
  patternReason: string;
  beats: BeatDraft[];
  price: ScriptPrice | null;
  cta: string;
  affiliate: boolean;
  /** Avaliação verificada citada (≥ 4) e se há sinal de demanda verificado: decidem a prova social. */
  rating: number | null;
  demand: boolean;
  evidenceIds: string[];
  notes: string[];
  publishOn: string;
};

/** Roteiro cronometrado para uma duração. */
export type TimedScript = {
  duration: number;
  pattern: ScriptPattern;
  hook: string;
  hookSpoken: string;
  cta: string;
  beats: TimedBeat[];
  /** Fala completa, na ordem (vai para a legenda e para o campo roteiro da peça). */
  narration: string;
  /** Janela do preço na tela (null = sem preço neste vídeo). */
  priceWindow: { start: number; end: number } | null;
  /** Legenda sugerida para o post (preço sempre com fonte e data). */
  caption: string;
  notes: string[];
};

/* ---------------- ganchos ---------------- */

type HookFacts = { priceShown: boolean; benefits: number; rating: number | null; demand: boolean };

type HookTemplate = {
  /** Texto na tela (até 60 caracteres, em maiúsculas) e fala. */
  build: (facts: HookFacts) => { overlay: string; spoken: string };
  /** null = pode; texto = por que não pode. */
  blocked: (facts: HookFacts) => string | null;
};

const NUMBER_WORD = ["", "um", "dois", "três"] as const;

const HOOKS: Record<ScriptPattern, HookTemplate> = {
  achado: {
    build: () => ({ overlay: "ACHADO QUE VALE CADA CENTAVO", spoken: "Olha esse achado." }),
    blocked: () => null,
  },
  preco: {
    build: () => ({ overlay: "OLHA O PREÇO DISSO", spoken: "Olha o preço disso." }),
    blocked: (facts) => (facts.priceShown ? null : "gancho de preço precisa do preço verificado na tela"),
  },
  pergunta: {
    build: () => ({ overlay: "VOCÊ JÁ CONHECIA ISSO?", spoken: "Você já conhecia isso?" }),
    blocked: () => null,
  },
  lista: {
    build: (facts) => ({ overlay: `${facts.benefits} MOTIVOS PARA TER ISSO`, spoken: `${capitalize(NUMBER_WORD[facts.benefits] ?? String(facts.benefits))} motivos pra ter isso.` }),
    blocked: (facts) => (facts.benefits >= 2 ? null : "lista precisa de ao menos 2 benefícios verificados no vídeo"),
  },
  review: {
    // Sem "testei": o SMKON não afirma uso que não aconteceu.
    build: () => ({ overlay: "VALE A PENA? OLHA ISSO", spoken: "Vale a pena? Olha só." }),
    blocked: (facts) => (facts.benefits >= 1 || facts.rating !== null ? null : "review precisa de benefício ou avaliação verificada"),
  },
  comparacao: {
    build: () => ({ overlay: "ANTES DE COMPRAR, VEJA ISSO", spoken: "Antes de comprar, veja isso." }),
    blocked: (facts) => (facts.benefits >= 1 || facts.priceShown ? null : "comparação precisa de benefício ou preço verificado"),
  },
  tutorial: {
    build: () => ({ overlay: "VEJA COMO FUNCIONA", spoken: "Veja como funciona." }),
    blocked: (facts) => (facts.benefits >= 1 ? null : "tutorial precisa de ao menos 1 benefício verificado"),
  },
  prova_social: {
    build: (facts) =>
      facts.rating !== null && facts.rating >= MIN_RATING_FOR_PROOF_HOOK
        ? { overlay: "QUEM COMPROU APROVOU", spoken: "Quem comprou aprovou." }
        : { overlay: "TÁ TODO MUNDO PROCURANDO", spoken: "Tá todo mundo procurando isso." },
    blocked: (facts) =>
      (facts.rating !== null && facts.rating >= MIN_RATING_FOR_PROOF_HOOK) || facts.demand
        ? null
        : `prova social precisa de avaliação verificada ≥ ${formatDecimal(MIN_RATING_FOR_PROOF_HOOK)} ou sinal de demanda verificado`,
  },
};

function capitalize(text: string): string {
  return text ? text[0].toLocaleUpperCase("pt-BR") + text.slice(1) : text;
}

function formatDecimal(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

export function isScriptPattern(value: unknown): value is ScriptPattern {
  return typeof value === "string" && (USABLE_PATTERNS as readonly string[]).includes(value);
}

/* ---------------- texto ---------------- */

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Afirmação verificada pronta para fala: uma frase, sem link e sem preço. Null = não usar. */
export function claimToSpeech(claim: string): { text: string } | { skip: string } {
  const text = claim.replace(/\s+/g, " ").trim().replace(/[.;:!]+$/, "");
  if (!text) return { skip: "afirmação vazia" };
  if (/https?:\/\/|www\./i.test(text)) return { skip: "afirmação com link" };
  if (hasPriceText(text)) {
    return { skip: "afirmação com preço (preço só aparece ligado à evidência, na tela)" };
  }
  if (text.length > MAX_CLAIM_CHARS) return { skip: `afirmação com mais de ${MAX_CLAIM_CHARS} caracteres (cortar mudaria o sentido)` };
  return { text: `${capitalize(text)}.` };
}

/** Nome curto para a fala: até 4 palavras e 32 caracteres, sem cortar palavra. */
export function spokenName(name: string): string {
  const words = name.replace(/\s+/g, " ").trim().split(" ");
  let out = "";
  for (const word of words.slice(0, 4)) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > 32 && out) break;
    out = next;
  }
  return out.slice(0, 40);
}

/* ---------------- planejamento ---------------- */

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Dia de publicação (aaaa-mm-dd) validado; padrão hoje em Brasília. */
export function parsePublishOn(value: unknown, now: Date = new Date()): string {
  const today = isoDay(brtDay(now.getTime()));
  if (value === undefined || value === null || value === "") return today;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new ValidationError("Data de publicação inválida (use aaaa-mm-dd).");
  }
  if (isoDay(Date.parse(`${value}T00:00:00Z`)) !== value) throw new ValidationError("Data de publicação inválida (use aaaa-mm-dd).");
  if (value < today) throw new ValidationError("A data de publicação não pode estar no passado.");
  if (Date.parse(`${value}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) > 60 * DAY_MS) {
    throw new ValidationError("Planeje até 60 dias à frente.");
  }
  return value;
}

/** Padrões por preferência: referências do produto pesam 3, as demais 1; empate pela ordem da R1. */
export function rankPatterns(references: readonly ScriptReference[], forced?: ScriptPattern): { patterns: ScriptPattern[]; reason: string; notes: string[] } {
  const score = new Map<HookTag, number>();
  const count = new Map<HookTag, number>();
  for (const ref of references) {
    for (const tag of new Set(ref.tags)) {
      score.set(tag, (score.get(tag) ?? 0) + (ref.sameProduct ? 3 : 1));
      count.set(tag, (count.get(tag) ?? 0) + 1);
    }
  }
  const notes: string[] = [];
  const ranked = HOOK_TAGS.filter((tag) => (score.get(tag) ?? 0) > 0).sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
  for (const tag of ranked) {
    const why = NEVER_USED[tag];
    if (why) notes.push(`Referências usam "${HOOK_TAG_LABEL[tag]}", mas ${why}.`);
  }
  const usable = ranked.filter(isScriptPattern);
  const ordered: ScriptPattern[] = forced ? [forced, ...usable.filter((tag) => tag !== forced)] : [...usable];
  if (!ordered.includes(DEFAULT_PATTERN)) ordered.push(DEFAULT_PATTERN);
  let reason: string;
  if (forced) reason = `Padrão escolhido: ${HOOK_TAG_LABEL[forced]}.`;
  else if (usable.length) {
    const top = usable[0];
    const own = references.filter((ref) => ref.sameProduct && ref.tags.includes(top)).length;
    reason = `${HOOK_TAG_LABEL[top]}: o padrão mais usado nas referências${own ? ` (${own} ligada(s) a este produto)` : ""} (${count.get(top)} de ${references.length}).`;
  } else reason = references.length ? "As referências não têm padrão que o roteiro use: gancho padrão da marca." : "Sem referências guardadas: gancho padrão da marca.";
  return { patterns: ordered, reason, notes };
}

/**
 * Roteiro do produto. Lança ValidationError se o produto não pode ganhar vídeo
 * (arquivado). Sem preço válido, o roteiro sai sem preço e explica por quê.
 */
export function planReelsScript(input: ScriptInput): ReelsScript {
  const { product } = input;
  if (product.status === "archived") throw new ValidationError("Produto arquivado não ganha vídeo.");
  const name = product.name.replace(/\s+/g, " ").trim();
  if (!name) throw new ValidationError("Produto sem nome.");
  const now = input.now ?? new Date();
  const publishOn = parsePublishOn(input.publishOn, now);
  const publishDay = Date.parse(`${publishOn}T00:00:00Z`);
  const notes: string[] = [];
  const verified = input.evidence
    .filter((item) => item.productId === product.id && item.reviewStatus === "verified")
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  const pending = input.evidence.filter((item) => item.productId === product.id && item.reviewStatus === "pending").length;
  if (pending) notes.push(`${pending} evidência(s) pendente(s) de revisão ficaram de fora: só evidência verificada entra no vídeo.`);

  const beats: BeatDraft[] = [];
  const evidenceIds: string[] = [];
  // Prioridade: o preço verificado entra primeiro (é o centro da oferta), depois o nome.
  const spoken = spokenName(name);
  const shorter: string[] = [];
  for (let count = spoken.split(" ").length - 1; count >= 1; count -= 1) shorter.push(`Esse é o ${spoken.split(" ").slice(0, count).join(" ")}.`);
  beats.push({ role: "intro", text: `Esse é o ${spoken}.`, priority: 2, order: 1, ...(shorter.length ? { shorter } : {}) });

  // Preço: a verificada mais recente, se ainda vale no dia da publicação.
  let price: ScriptPrice | null = null;
  const priceEvidence = verified.find((item) => item.kind === "price" && item.value !== null);
  if (!priceEvidence) {
    notes.push("Sem preço verificado: o vídeo sai sem preço. Registre e verifique uma evidência de preço em Produtos.");
  } else {
    const lastDay = priceEvidenceLastDay(priceEvidence.observedAt);
    if (Number.isNaN(lastDay)) {
      notes.push("Evidência de preço com data inválida: o vídeo sai sem preço.");
    } else if (publishDay > lastDay) {
      notes.push(
        `Preço visto em ${formatDateBr(priceEvidence.observedAt)}: passou de ${PRICE_EVIDENCE_MAX_AGE_DAYS} dias para publicar em ${formatDateBr(`${publishOn}T12:00:00Z`)}. O vídeo sai sem preço; registre uma evidência nova.`,
      );
    } else {
      const data: BindingData = {
        products: { [product.id]: { id: product.id, name, currency: product.currency } },
        evidence: { [priceEvidence.id]: priceEvidence },
      };
      const bind = { productId: product.id, evidenceId: priceEvidence.id };
      price = {
        ...bind,
        price: formatBinding({ field: "price.value", ...bind }, data),
        priceSource: formatBinding({ field: "price.source", ...bind }, data),
        validUntil: isoDay(lastDay),
      };
      evidenceIds.push(priceEvidence.id);
      beats.push({ role: "price", text: "Olha o preço.", priority: 1, order: 5, evidenceId: priceEvidence.id });
    }
  }

  // Benefícios: afirmações verificadas ("outra"), mais recentes primeiro, sem repetir.
  const seen = new Set<string>();
  let benefits = 0;
  for (const item of verified.filter((entry) => entry.kind === "other")) {
    const speech = claimToSpeech(item.claim);
    if ("skip" in speech) {
      notes.push(`Benefício "${item.claim.slice(0, 60)}${item.claim.length > 60 ? "…" : ""}" ficou de fora: ${speech.skip}.`);
      continue;
    }
    const key = normalizeText(speech.text);
    if (seen.has(key)) continue;
    seen.add(key);
    if (benefits >= MAX_BENEFITS) {
      notes.push(`Mais de ${MAX_BENEFITS} benefícios verificados: entram os ${MAX_BENEFITS} mais recentes.`);
      break;
    }
    benefits += 1;
    beats.push({ role: "benefit", text: speech.text, priority: 2 + benefits, order: 1 + benefits, evidenceId: item.id });
    evidenceIds.push(item.id);
  }

  // Prova: avaliação verificada boa, sinal de demanda e política de reembolso.
  let rating: number | null = null;
  // Prova antiga não é dita como atual.
  const fresh = (item: ScriptEvidence, label: string): boolean => {
    const observed = Date.parse(item.observedAt);
    if (!Number.isNaN(observed) && publishDay - brtDay(observed) <= MAX_PROOF_AGE_DAYS * DAY_MS) return true;
    notes.push(`${label} vista em ${formatDateBr(item.observedAt)} ficou de fora: mais de ${MAX_PROOF_AGE_DAYS} dias para publicar.`);
    return false;
  };
  const ratingEvidence = verified.find((item) => item.kind === "rating" && item.value !== null && fresh(item, "Avaliação"));
  if (ratingEvidence && ratingEvidence.value !== null) {
    if (ratingEvidence.value >= MIN_RATING_TO_MENTION) {
      rating = ratingEvidence.value;
      beats.push({ role: "proof", text: `Avaliação ${formatDecimal(ratingEvidence.value)} de 5 na loja.`, priority: 6, order: 6, evidenceId: ratingEvidence.id });
      evidenceIds.push(ratingEvidence.id);
    } else {
      notes.push(`Avaliação verificada de ${formatDecimal(ratingEvidence.value)}: abaixo de ${MIN_RATING_TO_MENTION}, não é citada.`);
    }
  }
  const demandEvidence = verified.find((item) => item.kind === "demand_signal" && fresh(item, "Sinal de demanda"));
  let demand = false;
  if (demandEvidence) {
    const speech = claimToSpeech(demandEvidence.claim);
    if ("text" in speech) {
      demand = true;
      beats.push({ role: "proof", text: speech.text, priority: 7, order: 7, evidenceId: demandEvidence.id });
      evidenceIds.push(demandEvidence.id);
    } else notes.push(`Sinal de demanda ficou de fora: ${speech.skip}.`);
  }
  const refund = verified.find((item) => item.kind === "refund_policy" && item.value !== null && item.value > 0);
  if (refund && refund.value !== null) {
    const days = Math.round(refund.value);
    beats.push({ role: "proof", text: `Reembolso em até ${days} ${days === 1 ? "dia" : "dias"}.`, priority: 8, order: 8, evidenceId: refund.id });
    evidenceIds.push(refund.id);
  }

  const ranking = rankPatterns(input.references, input.pattern);
  notes.push(...ranking.notes);

  return {
    version: SCRIPT_VERSION,
    productId: product.id,
    productName: name,
    patterns: ranking.patterns,
    patternReason: ranking.reason,
    beats,
    price,
    cta: SCRIPT_CTA,
    affiliate: product.revenueDomain === "affiliate",
    rating,
    demand,
    evidenceIds,
    notes,
    publishOn,
  };
}

/* ---------------- tempo ---------------- */

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function naturalSeconds(text: string): number {
  return Math.max(MIN_BEAT_SECONDS, wordCount(text) / WORDS_PER_SECOND);
}

/**
 * Duração em que o roteiro inteiro cabe no ritmo de fala (gancho + todos os trechos do meio
 * + chamada), até 180 s. É a duração padrão da montagem automática (R5): nenhum trecho sai
 * por falta de tempo e nenhum fica esticado.
 */
export function scriptNaturalDuration(script: ReelsScript): number {
  const lista = script.patterns[0] === "lista";
  const middle = script.beats.reduce(
    (sum, beat) => sum + naturalSeconds(beat.text) + (lista && beat.role === "benefit" ? 1 / WORDS_PER_SECOND : 0),
    0,
  );
  return round3(Math.min(180, HOOK_SECONDS + middle + CTA_SECONDS));
}

/**
 * Cronometra o roteiro numa duração: gancho em [0, 3), chamada em [D−3, D) e, no meio,
 * os trechos por prioridade enquanto couberem no ritmo de fala; o que não cabe sai,
 * com o motivo. Depois o gancho é escolhido com o que ficou de fato no vídeo.
 */
export function timeScript(script: ReelsScript, durationSeconds: number): TimedScript {
  const duration = round3(Math.min(Math.max(1, durationSeconds), 180));
  const hookEnd = Math.min(HOOK_SECONDS, duration);
  const ctaStart = Math.max(hookEnd, duration - CTA_SECONDS);
  const room = ctaStart - hookEnd;
  const notes = [...script.notes];

  const lista = script.patterns[0] === "lista";
  const sized = (beat: BeatDraft) => naturalSeconds(beat.text) + (lista && beat.role === "benefit" ? 1 / WORDS_PER_SECOND : 0);
  const kept: BeatDraft[] = [];
  let used = 0;
  for (const draft of [...script.beats].sort((a, b) => a.priority - b.priority)) {
    const options = [draft.text, ...(draft.shorter ?? [])];
    const fit = options.find((text) => used + sized({ ...draft, text }) <= room + 1e-9);
    const beat: BeatDraft = { ...draft, text: fit ?? draft.text };
    const need = sized(beat);
    if (fit !== undefined) {
      kept.push(beat);
      used += need;
    } else {
      notes.push(
        beat.role === "price"
          ? `Preço ficou de fora: vídeo curto demais (precisa de ao menos ${formatDecimal(HOOK_SECONDS + CTA_SECONDS + MIN_BEAT_SECONDS + used)} s).`
          : `"${beat.text}" ficou de fora: não coube em ${formatDecimal(duration)} s.`,
      );
    }
  }
  kept.sort((a, b) => a.order - b.order);

  const facts: HookFacts = {
    priceShown: kept.some((beat) => beat.role === "price"),
    benefits: Math.min(MAX_BENEFITS, kept.filter((beat) => beat.role === "benefit").length),
    rating: script.rating,
    demand: script.demand,
  };
  let pattern: ScriptPattern = DEFAULT_PATTERN;
  for (const candidate of script.patterns) {
    const blocked = HOOKS[candidate].blocked(facts);
    if (!blocked) {
      pattern = candidate;
      break;
    }
    notes.push(`Gancho "${HOOK_TAG_LABEL[candidate]}" não usado: ${blocked}.`);
  }
  const hook = HOOKS[pattern].build(facts);

  // Trechos do meio: o espaço que sobra se divide na proporção do tamanho de cada um.
  const scale = used > 0 ? room / used : 0;
  let benefitIndex = 0;
  let cursor = hookEnd;
  const middle: TimedBeat[] = kept.map((beat) => {
    let text = beat.text;
    if (pattern === "lista" && beat.role === "benefit") {
      benefitIndex += 1;
      text = `${capitalize(NUMBER_WORD[benefitIndex] ?? String(benefitIndex))}: ${text}`;
    }
    const start = cursor;
    cursor = cursor + sized(beat) * scale;
    return { role: beat.role, text, start: round3(start), end: round3(cursor), ...(beat.evidenceId ? { evidenceId: beat.evidenceId } : {}) };
  });
  if (middle.length) middle[middle.length - 1].end = round3(ctaStart);

  const beats: TimedBeat[] = [
    { role: "hook", text: hook.spoken, start: 0, end: round3(hookEnd) },
    ...middle,
    ...(ctaStart < duration ? [{ role: "cta" as const, text: "Link na bio.", start: round3(ctaStart), end: duration }] : []),
  ];
  const priceBeat = middle.find((beat) => beat.role === "price");
  const narration = beats.map((beat) => beat.text).join(" ");

  return {
    duration,
    pattern,
    hook: hook.overlay,
    hookSpoken: hook.spoken,
    cta: script.cta,
    beats,
    narration,
    priceWindow: priceBeat && script.price ? { start: priceBeat.start, end: priceBeat.end } : null,
    caption: postCaption(script, hook.spoken, middle),
    notes,
  };
}

/** Legenda do post: gancho, nome, preço com fonte e data, benefícios, chamada e aviso de afiliado. */
function postCaption(script: ReelsScript, hookSpoken: string, middle: readonly TimedBeat[]): string {
  const lines = [hookSpoken, script.productName];
  if (script.price && middle.some((beat) => beat.role === "price")) lines.push(`${script.price.price} · ${script.price.priceSource}.`);
  for (const beat of middle) if (beat.role === "benefit") lines.push(`✓ ${beat.text.replace(/^(Um|Dois|Três): /, "")}`);
  lines.push("Link na bio.");
  if (script.affiliate) lines.push(AFFILIATE_DISCLOSURE);
  return lines.join("\n").slice(0, CAPTION_MAX);
}

/** Legenda palavra a palavra: cada trecho no seu intervalo (gancho nos 3 primeiros segundos). */
export function scriptCaptions(timed: TimedScript): CaptionWord[] {
  return timed.beats.flatMap((beat) => captionsFromScript(beat.text, beat.start, beat.end));
}

/* ---------------- montagem ---------------- */

export type ScriptSceneOptions = {
  aspectRatio?: SceneFormat;
  captionStyle?: CaptionStyle;
  /** Textos trocados pela pessoa depois de gerar (o resto continua do roteiro). */
  hook?: string;
  cta?: string;
  /** Fala editada: a legenda passa a ser distribuída pelo vídeo inteiro. */
  narration?: string;
};

/**
 * Vídeo no modelo smkon-reels a partir do roteiro e dos clipes: gancho, chamada,
 * legenda cronometrada e o preço LIGADO à evidência na janela do trecho de preço.
 * Confere os vínculos antes de devolver (o mesmo que o servidor faz ao salvar).
 */
export function scriptToReelsScene(script: ReelsScript, sources: readonly SourceClip[], options: ScriptSceneOptions = {}): { doc: SceneDocument; timed: TimedScript } {
  if (sources.length === 0) throw new ValidationError("Escolha ao menos um vídeo da biblioteca.");
  const timed = timeScript(script, reelsDuration(sources));
  const narration = options.narration?.trim();
  if (narration && hasPriceText(narration)) {
    throw new ValidationError("Não escreva preço no roteiro: o preço aparece na tela ligado à evidência, com fonte e data.");
  }
  const params: ReelsParams = {
    aspectRatio: options.aspectRatio ?? REELS_DEFAULTS.aspectRatio,
    hook: (options.hook ?? timed.hook).trim(),
    cta: (options.cta ?? timed.cta).trim(),
    captionStyle: options.captionStyle ?? REELS_DEFAULTS.captionStyle,
    ...(script.price && timed.priceWindow
      ? { price: { productId: script.price.productId, evidenceId: script.price.evidenceId, ...timed.priceWindow } }
      : {}),
  };
  const useScript = narration && narration !== timed.narration;
  const doc = reelsToScene(params, sources, useScript ? narration : "", {
    ...(useScript ? {} : { captions: scriptCaptions(timed) }),
    ...(params.price && script.price ? { priceTexts: { price: script.price.price, priceSource: script.price.priceSource } } : {}),
  });
  return { doc, timed };
}

/** Dados que o vídeo precisa para conferir as camadas ligadas (mesmo formato da rota de bindings). */
export function scriptBindingData(product: ScriptProduct, evidence: readonly ScriptEvidence[]): BindingData {
  const data: BindingData = { products: { [product.id]: { id: product.id, name: product.name, currency: product.currency } }, evidence: {} };
  for (const item of evidence) {
    if (item.productId !== product.id) continue;
    const { claim: _claim, ...rest } = item;
    void _claim;
    data.evidence[item.id] = rest;
  }
  return data;
}

/** Conferência final do vídeo montado (lança BindingError se algum preço não bate com a evidência). */
export function assertScriptScene(doc: SceneDocument, data: BindingData): void {
  assertBindingsMatch(doc, data);
}

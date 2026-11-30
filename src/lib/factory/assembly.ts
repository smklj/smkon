/**
 * Fábrica de Reels · R5 — montagem automática da linha do tempo (regras, custo zero).
 *
 * Entrada: o roteiro da R2 (produto + evidências verificadas) e os vídeos próprios ou
 * licenciados da biblioteca que são DESTE produto. Saída: o vídeo completo no modelo
 * "smkon-reels", pronto para o editor (e, na R6, para o render sem pessoa):
 *   - duração em que o roteiro inteiro cabe no ritmo de fala (ou a pedida), limitada aos
 *     trechos de vídeo disponíveis e a 180 s;
 *   - cada trecho do roteiro coberto por tomadas de até 3,5 s, alternando os vídeos e sem
 *     repetir trecho de arquivo enquanto houver trecho novo;
 *   - cortes no quadro exato (30 quadros/s); no máximo 40 clipes;
 *   - logo travado, gancho nos 3 primeiros segundos, chamada nos 3 últimos, legenda
 *     palavra a palavra do roteiro e preço LIGADO à evidência na janela do preço.
 *
 * Escolha dos vídeos (selectProductMedia): só vídeo com licença comercial válida no dia da
 * publicação, cujo nome do arquivo traz o código do produto ou todas as palavras do nome.
 * Vídeo de outro produto nunca entra por "parecer": mostrar outro produto engana quem compra.
 *
 * Funções puras: o editor (navegador), os testes e as próximas etapas (R6 render, R8
 * missão diária) usam as mesmas. Nada aqui grava, aprova ou publica.
 */
import { ValidationError } from "../http/errors.ts";
import type { LicenseStatus } from "../media/types.ts";
import { normalizeText } from "../references/hooks.ts";
import { hasErrors, verifyScene, type SceneCheck } from "../scene/assist/verify.ts";
import type { BindingData } from "../scene/bindings.ts";
import type { SceneFormat } from "../scene/geometry.ts";
import { SCENE_LIMITS } from "../scene/schema.ts";
import { REELS_DEFAULTS, reelsSceneFromClips, type ReelsParams } from "../scene/templates/smkon-reels.ts";
import type { CaptionStyle, SceneDocument, VideoClip } from "../scene/types.ts";
import { VIDEO_FPS } from "../scene/video.ts";
import { isUuid } from "../validation/fields.ts";
import { hasPriceText, scriptCaptions, scriptNaturalDuration, timeScript, type ReelsScript, type TimedBeat, type TimedScript } from "./script.ts";

export const ASSEMBLY_VERSION = 1;

/** Tomada mais longa (ritmo de Reels); acima disso o trecho do roteiro ganha outra tomada. */
export const SHOT_MAX_SECONDS = 3.5;
/** Nenhum pedaço de vídeo menor que isso entra (pisca). */
export const SHOT_MIN_SECONDS = 0.5;
/** Começo e fim de cada arquivo que ficam de fora (tremida de começar e parar de gravar). */
export const EDGE_TRIM_SECONDS = 0.3;
/** Arquivo menor que isso entra inteiro (sem tirar as bordas). */
export const EDGE_TRIM_MIN_SOURCE = 2;
/** Salto na gravação quando o mesmo arquivo segue em outra tomada. */
export const JUMP_SECONDS = 1;
/** Nome com menos palavras significativas que isso só é achado pelo código do produto. */
export const MIN_NAME_TOKENS = 3;
/** Vídeos do produto usados numa montagem. */
export const MAX_POOL = 8;

const FPS = VIDEO_FPS;
const MIN_FRAMES = Math.round(SHOT_MIN_SECONDS * FPS);
const JUMP_FRAMES = Math.round(JUMP_SECONDS * FPS);
/** Pedaços de uma tomada dividida entre dois arquivos (regra 2): ao menos 1 s cada. */
const SPLIT_MIN_FRAMES = FPS;
/** Salto menor que isso (0,2 s) não se percebe: as tomadas viram um clipe contínuo. */
const MIN_JUMP_FRAMES = 6;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const secondsLabel = (n: number) => n.toFixed(1).replace(".", ",");

/* ---------------- escolha dos vídeos do produto ---------------- */

/** Vídeo da biblioteca como a rota /api/media devolve (licença calculada no servidor). */
export type LibraryVideo = {
  id: string;
  name: string;
  kind: string;
  licenseStatus: LicenseStatus;
  /** Último dia da licença válida (aaaa-mm-dd); null = sem prazo; ausente = não informado. */
  licenseUntil?: string | null;
};

export type PickedVideo<T extends LibraryVideo = LibraryVideo> = T & { reason: string };

export type MediaSelection<T extends LibraryVideo = LibraryVideo> = {
  picked: Array<PickedVideo<T>>;
  /** Vídeos do produto que ficaram de fora pela licença (nome e motivo). */
  blocked: Array<{ name: string; reason: string }>;
  notes: string[];
};

/** Palavras que não identificam produto nenhum. */
const STOPWORDS = new Set(["para", "pra", "com", "sem", "kit", "das", "dos", "uma", "uns", "umas", "the", "and", "for", "with", "novo", "nova", "original"]);

/** Código curto do produto (8 primeiros caracteres do id) para pôr no nome do arquivo. */
export function productCode(productId: string): string {
  return productId.replace(/-/g, "").slice(0, 8).toLowerCase();
}

function tokens(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Palavras do nome do produto que precisam estar no nome do arquivo: TODAS as significativas
 * (3+ letras, ou 2+ com número; sem "para", "com", "kit"...). Volume, cor e modelo contam:
 * "250ml" não aceita o arquivo do "500ml".
 */
export function productNameTokens(name: string): string[] {
  const out: string[] = [];
  for (const token of tokens(name)) {
    const significant = /\d/.test(token) ? token.length >= 2 : token.length >= 3;
    if (!significant || STOPWORDS.has(token) || out.includes(token)) continue;
    out.push(token);
  }
  return out;
}

/** Por que o arquivo é deste produto (null = não é). */
export function matchProductFile(fileName: string, product: { id: string; name: string }): string | null {
  const base = fileName.replace(/\.[a-z0-9]{2,4}$/i, "");
  const fileTokens = tokens(base);
  const compact = fileTokens.join("");
  const code = productCode(product.id);
  if (code.length === 8 && compact.includes(code)) return "código do produto no nome do arquivo";
  const wanted = productNameTokens(product.name);
  // Nome curto (até 2 palavras: "iPhone 15", "Copo Térmico") aceita variantes maiores de outro
  // produto ("iphone-15-pro-max"): só o código identifica.
  if (wanted.length < MIN_NAME_TOKENS) return null;
  // Palavra inteira (nunca dentro de outra: "mesa" não é "mesada"), ou palavras seguidas do
  // nome coladas num pedaço do arquivo ("airfryer" = "air" + "fryer").
  const joined = new Set<string>();
  for (let i = 0; i < wanted.length; i += 1) {
    let acc = wanted[i];
    for (let j = i + 1; j < wanted.length; j += 1) {
      acc += wanted[j];
      joined.add(acc);
    }
  }
  const covered = new Set<string>();
  for (const token of fileTokens) {
    if (wanted.includes(token)) covered.add(token);
    else if (joined.has(token)) {
      for (let i = 0; i < wanted.length; i += 1) {
        let acc = "";
        for (let j = i; j < wanted.length && acc.length < token.length; j += 1) {
          acc += wanted[j];
          if (acc === token) for (let k = i; k <= j; k += 1) covered.add(wanted[k]);
        }
      }
    }
  }
  return wanted.every((token) => covered.has(token)) ? `nome do arquivo tem ${wanted.map((token) => `"${token}"`).join(", ")}` : null;
}

const LICENSE_REASON: Record<Exclude<LicenseStatus, "valid">, string> = {
  expired: "licença vencida",
  revoked: "licença revogada",
  not_commercial: "licença sem uso comercial",
  none: "sem licença registrada",
};

/**
 * Vídeos deste produto na biblioteca, na ordem recebida (a rota devolve o mais recente
 * primeiro), até `max`. Só entra o que tem licença comercial válida no dia da publicação.
 */
export function selectProductMedia<T extends LibraryVideo>(input: {
  product: { id: string; name: string };
  library: readonly T[];
  /** aaaa-mm-dd (Brasília). */
  publishOn: string;
  max?: number;
}): MediaSelection<T> {
  const max = input.max ?? MAX_POOL;
  const picked: Array<PickedVideo<T>> = [];
  const blocked: MediaSelection["blocked"] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  let extra = 0;
  for (const video of input.library) {
    if (video.kind !== "video" || seen.has(video.id)) continue;
    const reason = matchProductFile(video.name, input.product);
    if (!reason) continue;
    seen.add(video.id);
    if (video.licenseStatus !== "valid") {
      blocked.push({ name: video.name, reason: LICENSE_REASON[video.licenseStatus] });
      continue;
    }
    if (video.licenseUntil && video.licenseUntil < input.publishOn) {
      blocked.push({ name: video.name, reason: `licença vale só até ${video.licenseUntil.split("-").reverse().join("/")}` });
      continue;
    }
    if (picked.length >= max) {
      extra += 1;
      continue;
    }
    picked.push({ ...video, reason });
  }
  if (blocked.length) {
    notes.push(
      `${blocked.length} vídeo(s) do produto ficaram de fora pela licença: ${blocked
        .slice(0, 3)
        .map((item) => `${item.name} (${item.reason})`)
        .join("; ")}${blocked.length > 3 ? "…" : ""}.`,
    );
  }
  if (extra) notes.push(`Mais de ${max} vídeos do produto: entram os ${max} mais recentes.`);
  if (picked.length === 0) {
    const words = productNameTokens(input.product.name);
    notes.push(
      `Nenhum vídeo licenciado deste produto na biblioteca. Ponha no nome do arquivo o código ${productCode(input.product.id)}` +
        (words.length >= MIN_NAME_TOKENS ? ` ou todas as palavras ${words.map((token) => `"${token}"`).join(", ")}` : "") +
        ", ou escolha os vídeos à mão.",
    );
  }
  return { picked, blocked, notes };
}

/* ---------------- montagem ---------------- */

export type AssemblySource = { assetId: string; duration: number; name?: string };

export type ClipAudio = "keep" | "mute";

export type AssemblyOptions = {
  /** Segundos; sem ela, a duração natural do roteiro. */
  duration?: number;
  aspectRatio?: SceneFormat;
  captionStyle?: CaptionStyle;
  /** Textos trocados pela pessoa (o resto continua do roteiro). */
  hook?: string;
  cta?: string;
  /** Fala editada: a legenda passa a ser distribuída pelo vídeo inteiro. */
  narration?: string;
  /** Som dos clipes: manter (padrão) ou mudo. */
  clipAudio?: ClipAudio;
  /** Dados dos vínculos (preço): com eles, o Verifier confere valores e a regra dos 7 dias. */
  bindingData?: BindingData;
  /** Relógio do Verifier; padrão: meio-dia (Brasília) do dia da publicação do roteiro. */
  now?: Date;
};

/** Tomada planejada: um pedaço de um arquivo cobrindo parte de um trecho do roteiro. */
export type AssemblyShot = { role: TimedBeat["role"]; assetId: string; start: number; in: number; duration: number };

export type AssemblyUsage = { assetId: string; name?: string; seconds: number; shots: number };

export type AssemblyResult = {
  version: typeof ASSEMBLY_VERSION;
  doc: SceneDocument;
  timed: TimedScript;
  shots: AssemblyShot[];
  usage: AssemblyUsage[];
  /** Duração natural do roteiro (o que ele pedia) e a usada. */
  naturalDuration: number;
  duration: number;
  checks: SceneCheck[];
  notes: string[];
};

/** Arquivo durante a montagem: faixa utilizável [first, last) e cursor, em quadros. */
export type ShotSource = AssemblySource & { first: number; last: number; cursor: number; used: number; shots: number; order: number };
type Source = ShotSource;
/** Tomada em quadros (30/s): começo na linha do tempo, ponto de entrada no arquivo e tamanho. */
export type Shot = { role: TimedBeat["role"]; source: Source; startF: number; inF: number; lengthF: number };
export type GridSlot = { role: TimedBeat["role"]; startF: number; lengthF: number };

/** Faixa utilizável do arquivo em quadros [first, last): sem as bordas quando ele é longo. */
export function usableRange(duration: number): { first: number; last: number } {
  const trim = duration >= EDGE_TRIM_MIN_SOURCE ? EDGE_TRIM_SECONDS : 0;
  return { first: Math.ceil(round3(trim * FPS)), last: Math.floor(round3((duration - trim) * FPS)) };
}

/** Divide cada trecho do roteiro em tomadas de até `maxF` quadros, de tamanhos iguais. */
export function shotGrid(beats: readonly TimedBeat[], durationF: number, maxF: number): GridSlot[] {
  const grid: GridSlot[] = [];
  // Cobre [0, D) inteiro: um trecho vai até o começo do seguinte. Quando o meio não coube
  // (vídeo de 6 a ~7,5 s), o buraco entre gancho e chamada fica com o gancho.
  beats.forEach((beat, index) => {
    const startF = index === 0 ? 0 : Math.round(beat.start * FPS);
    const endF = index === beats.length - 1 ? durationF : Math.min(durationF, Math.round(beats[index + 1].start * FPS));
    const lengthF = endF - startF;
    if (lengthF <= 0) return;
    const count = Math.max(1, Math.ceil(lengthF / maxF));
    const base = Math.floor(lengthF / count);
    let cursor = startF;
    for (let i = 0; i < count; i += 1) {
      const size = base + (i < lengthF % count ? 1 : 0);
      grid.push({ role: beat.role, startF: cursor, lengthF: size });
      cursor += size;
    }
  });
  return grid;
}

/**
 * Preenche as tomadas com os arquivos: o menos usado primeiro (empate: a ordem da lista),
 * sem repetir trecho enquanto houver trecho novo. Regras, nesta ordem:
 *   1. outro arquivo, nunca o da tomada anterior, se algum tiver trecho do tamanho;
 *   2. senão, a sobra (≥ 1 s) de outro arquivo, inteira se o resto da tomada ainda tiver
 *      0,5 s, e o resto fica para o próximo;
 *   3. senão, o mesmo arquivo de novo, pulando até 1 s da gravação (mínimo 0,2 s) com o trecho
 *      que sobra além do necessário (o salto marca a troca; sem ele, vira um clipe contínuo);
 *   4. acabou o trecho novo (só sobras menores que 0,5 s): recomeça o arquivo mais longo.
 */
export function fillShots(grid: readonly GridSlot[], sources: Source[], notes: string[]): Shot[] {
  const shots: Shot[] = [];
  const queue = grid.map((item) => ({ ...item }));
  let reusedF = 0;
  let guard = 0;
  const room = (source: Source) => source.last - source.cursor;
  while (queue.length) {
    if ((guard += 1) > 10_000) throw new Error("Montagem automática não convergiu.");
    const slot = queue.shift()!;
    const last = shots[shots.length - 1];
    const previous = last?.source;
    const byUse = (a: Source, b: Source) => a.used - b.used || a.order - b.order;
    const others = sources.filter((source) => source !== previous);
    let source: Source | undefined = others.filter((item) => room(item) >= slot.lengthF).sort(byUse)[0];
    let take = slot.lengthF;
    if (!source) {
      // Dividir a tomada só vale se os dois pedaços tiverem ao menos 1 s (senão é um pisca).
      const leftover = others.filter((item) => room(item) >= SPLIT_MIN_FRAMES).sort((a, b) => room(b) - room(a) || a.order - b.order)[0];
      // Usa a sobra inteira quando o resto ainda é uma tomada (≥ 0,5 s): não deixa farelo no arquivo.
      const piece = !leftover ? 0 : slot.lengthF - room(leftover) >= MIN_FRAMES ? room(leftover) : slot.lengthF - SPLIT_MIN_FRAMES;
      if (leftover && piece >= SPLIT_MIN_FRAMES) {
        source = leftover;
        take = piece;
      } else if (previous && room(previous) >= slot.lengthF) {
        source = previous;
        // Trecho que sobra além do que as tomadas que faltam precisam: paga o salto de 1 s.
        const needed = slot.lengthF + queue.reduce((sum, item) => sum + item.lengthF, 0);
        const spare = sources.reduce((sum, item) => sum + room(item), 0) - needed;
        const contiguous = last.inF + last.lengthF === source.cursor;
        const jump = Math.min(JUMP_FRAMES, spare, room(source) - slot.lengthF);
        if (contiguous && jump >= MIN_JUMP_FRAMES) source.cursor += jump;
      } else {
        const any = sources.filter((item) => room(item) >= MIN_FRAMES).sort((a, b) => room(b) - room(a) || a.order - b.order)[0];
        const anyPiece = any ? Math.min(room(any), slot.lengthF - MIN_FRAMES) : 0;
        if (any && anyPiece >= MIN_FRAMES) {
          source = any;
          take = anyPiece;
        } else {
          // Acabou o trecho novo (sobras menores que uma tomada): recomeça o arquivo mais longo.
          source = [...sources].sort((a, b) => b.last - b.first - (a.last - a.first) || a.order - b.order)[0];
          source.cursor = source.first;
          take = Math.min(slot.lengthF, source.last - source.first);
          reusedF += take;
        }
      }
    }
    if (take < slot.lengthF) queue.unshift({ role: slot.role, startF: slot.startF + take, lengthF: slot.lengthF - take });
    shots.push({ role: slot.role, source, startF: slot.startF, inF: source.cursor, lengthF: take });
    source.cursor += take;
    source.used += take;
    source.shots += 1;
  }
  if (reusedF > 0) notes.push(`Faltou trecho novo: ${secondsLabel(reusedF / FPS)} s repetem trechos já usados. Adicione mais vídeos do produto.`);
  return shots;
}

/** Junta tomadas seguidas do mesmo arquivo que continuam o mesmo trecho (um clipe só). */
export function mergeShots(shots: readonly Shot[]): Shot[] {
  const merged: Shot[] = [];
  for (const shot of shots) {
    const last = merged[merged.length - 1];
    if (last && last.source === shot.source && last.inF + last.lengthF === shot.inF && last.startF + last.lengthF === shot.startF) {
      merged[merged.length - 1] = { ...last, lengthF: last.lengthF + shot.lengthF };
    } else merged.push({ ...shot });
  }
  return merged;
}

/** Clipes no tempo do documento: início e ponto de entrada no quadro; a duração fecha no início do próximo. */
function toClips(shots: readonly Shot[], duration: number, volume: number | undefined): VideoClip[] {
  shots.forEach((shot, index) => {
    const next = shots[index + 1];
    if (shot.inF + shot.lengthF > shot.source.last || (next ? next.startF : Math.round(duration * FPS)) !== shot.startF + shot.lengthF) {
      throw new Error("Montagem automática inconsistente (tomada fora do arquivo ou com buraco).");
    }
  });
  const starts = shots.map((shot) => round3(shot.startF / FPS));
  return shots.map((shot, index) => ({
    id: index === 0 ? "clipe" : `clipe-${index + 1}`,
    assetId: shot.source.assetId,
    start: starts[index],
    in: round3(shot.inF / FPS),
    duration: round3((index === shots.length - 1 ? duration : starts[index + 1]) - starts[index]),
    ...(volume !== undefined ? { volume } : {}),
  }));
}

/**
 * Vídeo completo a partir do roteiro e dos vídeos do produto. Lança ValidationError se
 * não há vídeo utilizável. O documento sai validado e conferido pelo Verifier da F5
 * (formato, travas da marca, vínculos e idade da evidência do preço).
 */
export function planAssembly(script: ReelsScript, input: readonly AssemblySource[], options: AssemblyOptions = {}): AssemblyResult {
  const notes: string[] = [];
  const seen = new Set<string>();
  const sources: Source[] = [];
  let poolOverflow = 0;
  for (const item of input) {
    if (!isUuid(item.assetId)) throw new ValidationError("Vídeo da biblioteca inválido.");
    if (seen.has(item.assetId)) continue;
    seen.add(item.assetId);
    if (sources.length >= MAX_POOL) {
      poolOverflow += 1;
      continue;
    }
    if (!Number.isFinite(item.duration) || item.duration <= 0) {
      notes.push(`${item.name ?? "Um vídeo"} ficou de fora: duração desconhecida.`);
      continue;
    }
    const { first, last } = usableRange(item.duration);
    if (last - first < MIN_FRAMES) {
      notes.push(`${item.name ?? "Um vídeo"} ficou de fora: menos de ${secondsLabel(SHOT_MIN_SECONDS)} s utilizáveis.`);
      continue;
    }
    sources.push({ ...item, first, last, cursor: first, used: 0, shots: 0, order: sources.length });
  }
  if (input.length > seen.size) notes.push("Vídeo repetido na lista entra uma vez só (a montagem não repete trecho).");
  if (poolOverflow) notes.push(`Mais de ${MAX_POOL} vídeos na lista: entram os ${MAX_POOL} primeiros.`);
  if (sources.length === 0) throw new ValidationError("Nenhum vídeo utilizável: escolha vídeos do produto com ao menos 1 s.");

  const narration = options.narration?.trim();
  if (narration && hasPriceText(narration)) {
    throw new ValidationError("Não escreva preço no roteiro: o preço aparece na tela ligado à evidência, com fonte e data.");
  }

  const footageF = sources.reduce((sum, source) => sum + source.last - source.first, 0);
  const naturalDuration = scriptNaturalDuration(script);
  const asked = options.duration ?? naturalDuration;
  if (!Number.isFinite(asked) || asked < 1 || asked > SCENE_LIMITS.maxVideoSeconds) {
    throw new ValidationError(`Duração do vídeo: de 1 a ${SCENE_LIMITS.maxVideoSeconds} segundos.`);
  }
  const durationF = Math.min(Math.floor(round3(asked * FPS)), footageF, SCENE_LIMITS.maxVideoSeconds * FPS);
  if (durationF < FPS) throw new ValidationError("Os vídeos do produto somam menos de 1 s utilizável.");
  if (durationF < Math.floor(round3(asked * FPS))) {
    notes.push(
      `Os vídeos somam ${secondsLabel(footageF / FPS)} s utilizáveis (sem ${secondsLabel(EDGE_TRIM_SECONDS)} s de cada ponta): o vídeo ficou com ${secondsLabel(durationF / FPS)} s, o roteiro pedia ${secondsLabel(asked)} s.`,
    );
  }

  const timed = timeScript(script, durationF / FPS);
  const duration = timed.duration;
  const totalF = Math.round(duration * FPS);

  // Tomadas de até 3,5 s; se passar de 40 clipes, tomadas mais longas.
  let maxSeconds = SHOT_MAX_SECONDS;
  let shots: Shot[] = [];
  for (let attempt = 0; attempt < 200; attempt += 1) {
    for (const source of sources) Object.assign(source, { cursor: source.first, used: 0, shots: 0 });
    const attemptNotes: string[] = [];
    const filled = fillShots(shotGrid(timed.beats, totalF, Math.round(maxSeconds * FPS)), sources, attemptNotes);
    shots = mergeShots(filled);
    if (shots.length <= SCENE_LIMITS.maxClips) {
      notes.push(...attemptNotes);
      break;
    }
    maxSeconds += 0.5;
  }
  if (shots.length > SCENE_LIMITS.maxClips) throw new ValidationError(`A montagem passou de ${SCENE_LIMITS.maxClips} clipes.`);
  if (maxSeconds > SHOT_MAX_SECONDS) {
    notes.push(`Tomadas de até ${secondsLabel(maxSeconds)} s para caber no limite de ${SCENE_LIMITS.maxClips} clipes.`);
  }
  if (sources.length === 1) notes.push("Só um vídeo do produto: as tomadas saem dele, com saltos de 1 s na gravação quando sobra trecho.");
  const idle = sources.filter((source) => source.shots === 0);
  if (idle.length) notes.push(`${idle.length} vídeo(s) não precisaram entrar (o roteiro coube nos outros).`);

  const volume = options.clipAudio === "mute" ? 0 : undefined;
  const clips = toClips(shots, duration, volume);
  const params: ReelsParams = {
    aspectRatio: options.aspectRatio ?? REELS_DEFAULTS.aspectRatio,
    hook: (options.hook ?? timed.hook).trim(),
    cta: (options.cta ?? timed.cta).trim(),
    captionStyle: options.captionStyle ?? REELS_DEFAULTS.captionStyle,
    ...(script.price && timed.priceWindow
      ? { price: { productId: script.price.productId, evidenceId: script.price.evidenceId, ...timed.priceWindow } }
      : {}),
  };
  const useNarration = narration && narration !== timed.narration;
  const doc = reelsSceneFromClips(params, clips, duration, useNarration ? narration : "", {
    ...(useNarration ? {} : { captions: scriptCaptions(timed) }),
    ...(params.price && script.price ? { priceTexts: { price: script.price.price, priceSource: script.price.priceSource } } : {}),
  });

  // Documento novo: não há versão anterior para comparar travas; o Verifier confere formato,
  // vínculos e a idade do preço NO DIA DA PUBLICAÇÃO (meio-dia em Brasília), e a marca é
  // conferida aqui: o logo do modelo precisa estar presente e travado.
  const checks = verifyScene(doc, doc, {
    allowBrand: false,
    now: options.now ?? new Date(`${script.publishOn}T15:00:00Z`),
    ...(options.bindingData ? { bindingData: options.bindingData } : {}),
  });
  const logo = doc.pages[0]?.layers.find((layer) => layer.id === "logo");
  if (!logo || logo.type !== "brand" || logo.locked !== "brand") {
    checks.push({ id: "locks", severity: "error", message: "O logo da marca precisa estar no vídeo, travado." });
  }
  if (hasErrors(checks)) notes.push("O Verifier achou erro no vídeo montado: veja as checagens antes de salvar.");

  const usage: AssemblyUsage[] = sources.map((source) => ({
    assetId: source.assetId,
    ...(source.name ? { name: source.name } : {}),
    seconds: round3(source.used / FPS),
    shots: source.shots,
  }));

  return {
    version: ASSEMBLY_VERSION,
    doc,
    timed,
    shots: shots.map((shot, index) => ({
      role: shot.role,
      assetId: shot.source.assetId,
      start: clips[index].start,
      in: clips[index].in,
      duration: clips[index].duration,
    })),
    usage,
    naturalDuration,
    duration,
    checks,
    notes: [...timed.notes, ...notes],
  };
}

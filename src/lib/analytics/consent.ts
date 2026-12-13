/**
 * Consentimento de cookies da loja (LGPD, L5). Puro: vale no navegador, no Worker e nos testes.
 *
 * Categorias:
 * - Necessários: sacola, favoritos, acesso ao pedido e a própria escolha. Sempre ativos (execução do
 *   contrato, art. 7º, V).
 * - Medição da loja: funil próprio (`view_item` → `purchase`) e UTMs da visita, pseudônimos, sem
 *   terceiros, guardados 13 meses. Base: legítimo interesse (art. 7º, IX e art. 10), com oposição
 *   a qualquer momento (art. 18, §2º). Fica ativa até o visitante recusar; o sinal Global Privacy
 *   Control (GPC) conta como recusa enquanto não houver escolha explícita.
 * - Marketing de terceiros (pixels de anúncio, analytics de terceiros): só com consentimento
 *   explícito (art. 7º, I). Desligado por padrão; nada de terceiros carrega antes do "sim".
 *
 * "Recusar" desliga medição e marketing; "Aceitar" liga os dois; "Preferências" escolhe um a um.
 */

export const CONSENT_COOKIE = "smkon_consent";
export const CONSENT_VERSION = 1;
/** Pergunta de novo depois de 12 meses (boa prática do Guia de Cookies da ANPD). */
export const CONSENT_MAX_AGE_DAYS = 365;
export const CONSENT_MAX_AGE_SECONDS = CONSENT_MAX_AGE_DAYS * 24 * 60 * 60;

export type ConsentSource = "accept_all" | "reject_all" | "preferences";

export type ConsentState = {
  v: typeof CONSENT_VERSION;
  measurement: boolean;
  marketing: boolean;
  decided_at: string;
  source: ConsentSource;
};

export type EffectiveConsent = {
  /** Houve escolha explícita (banner some). */
  decided: boolean;
  measurement: boolean;
  marketing: boolean;
};

const SOURCES: Record<string, ConsentSource> = { a: "accept_all", r: "reject_all", p: "preferences" };
const SOURCE_CODES: Record<ConsentSource, string> = { accept_all: "a", reject_all: "r", preferences: "p" };

/** Formato do cookie, curto e sem caracteres que exijam escape: `1.m1.k0.<segundos>.<a|r|p>`. */
export function serializeConsent(state: ConsentState): string {
  const seconds = Math.floor(Date.parse(state.decided_at) / 1000);
  return `${CONSENT_VERSION}.m${state.measurement ? 1 : 0}.k${state.marketing ? 1 : 0}.${seconds}.${SOURCE_CODES[state.source]}`;
}

/** Cookie inválido, de outra versão ou vencido = sem escolha (o banner volta). */
export function parseConsent(raw: string | null | undefined, now: Date): ConsentState | null {
  if (!raw) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw).trim();
  } catch {
    return null; // cookie malformado (ex.: "%E0") = sem escolha; nunca derruba a loja
  }
  const match = /^(\d+)\.m([01])\.k([01])\.(\d{9,11})\.([arp])$/.exec(decoded);
  if (!match) return null;
  if (Number(match[1]) !== CONSENT_VERSION) return null;
  const decidedMs = Number(match[4]) * 1000;
  if (decidedMs > now.getTime() + 5 * 60 * 1000) return null;
  if (now.getTime() - decidedMs > CONSENT_MAX_AGE_SECONDS * 1000) return null;
  return {
    v: CONSENT_VERSION,
    measurement: match[2] === "1",
    marketing: match[3] === "1",
    decided_at: new Date(decidedMs).toISOString(),
    source: SOURCES[match[5]],
  };
}

export function consentFromChoice(
  choice: "accept_all" | "reject_all" | { measurement: boolean; marketing: boolean },
  now: Date,
): ConsentState {
  const decided_at = new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString();
  if (choice === "accept_all") return { v: CONSENT_VERSION, measurement: true, marketing: true, decided_at, source: "accept_all" };
  if (choice === "reject_all") return { v: CONSENT_VERSION, measurement: false, marketing: false, decided_at, source: "reject_all" };
  return {
    v: CONSENT_VERSION,
    measurement: Boolean(choice.measurement),
    marketing: Boolean(choice.marketing),
    decided_at,
    source: "preferences",
  };
}

/** O que vale agora. Sem escolha: medição própria ativa (salvo GPC), terceiros desligados. */
export function effectiveConsent(state: ConsentState | null, signals: { gpc: boolean }): EffectiveConsent {
  if (state) return { decided: true, measurement: state.measurement, marketing: state.marketing };
  return { decided: false, measurement: !signals.gpc, marketing: false };
}

/** Lê um cookie pelo nome de um cabeçalho `Cookie` (navegador: `document.cookie`). */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/**
 * Decisão do servidor ao receber um evento: respeita a escolha do cookie e, sem escolha, o GPC.
 * O navegador já não envia quando não pode; isto é a segunda trava.
 */
export function serverMayRecordMeasurement(input: { cookieHeader: string | null; secGpc: string | null; now: Date }): boolean {
  const state = parseConsent(readCookie(input.cookieHeader, CONSENT_COOKIE), input.now);
  return effectiveConsent(state, { gpc: input.secGpc === "1" }).measurement;
}

/** Consentimento valendo nesta requisição (cookie + cabeçalho Sec-GPC), igual ao do navegador. */
export function requestConsent(input: { cookieHeader: string | null; secGpc: string | null; now: Date }): EffectiveConsent {
  const state = parseConsent(readCookie(input.cookieHeader, CONSENT_COOKIE), input.now);
  return effectiveConsent(state, { gpc: input.secGpc === "1" });
}

/** Forma compacta ("decidido, medição, terceiros" → "101") usada pelo banner na hidratação. */
export function consentSnapshot(consent: EffectiveConsent): string {
  return `${consent.decided ? 1 : 0}${consent.measurement ? 1 : 0}${consent.marketing ? 1 : 0}`;
}

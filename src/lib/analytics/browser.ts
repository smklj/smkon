/**
 * Lado do navegador do funil (L5): consentimento, sessão pseudônima, atribuição e envio de eventos.
 * Só roda em Client Components; toda função é segura no servidor (retorna sem fazer nada).
 *
 * Armazenamento (todos primários, nenhum de terceiro):
 * - cookie `smkon_consent` (escolha do visitante, 12 meses);
 * - localStorage `smkon_attr_v1` (primeiro e último toque, 30 dias) e `smkon_sid_v1` (sessão, 30 min
 *   sem atividade). Os dois são apagados quando a medição é recusada.
 */

import {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  effectiveConsent,
  parseConsent,
  readCookie,
  serializeConsent,
  type ConsentState,
  type EffectiveConsent,
} from "./consent";
import {
  mergeAttribution,
  parseStoredAttribution,
  touchFromLanding,
  type OrderAttributionInput,
  type StoredAttribution,
} from "./attribution";
import { isUuid, type ClientEventItem, type ClientFunnelEventName } from "./events";

export const CONSENT_CHANGE_EVENT = "smkon:consent-change";
export const OPEN_CONSENT_EVENT = "smkon:open-consent";
const ATTRIBUTION_KEY = "smkon_attr_v1";
const SESSION_KEY = "smkon_sid_v1";
const SESSION_IDLE_MS = 30 * 60 * 1000;
const EVENTS_ENDPOINT = "/api/store/events";

function hasWindow(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* modo privado/cota cheia: segue sem guardar */
  }
}
function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* idem */
  }
}

export function globalPrivacyControl(): boolean {
  if (!hasWindow()) return false;
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

export function readConsentState(): ConsentState | null {
  if (!hasWindow()) return null;
  return parseConsent(readCookie(document.cookie, CONSENT_COOKIE), new Date());
}

export function currentConsent(): EffectiveConsent {
  if (!hasWindow()) return { decided: false, measurement: false, marketing: false };
  return effectiveConsent(readConsentState(), { gpc: globalPrivacyControl() });
}

export function saveConsent(state: ConsentState): void {
  if (!hasWindow()) return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(state)}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
  if (!state.measurement) {
    safeRemove(ATTRIBUTION_KEY);
    safeRemove(SESSION_KEY);
  }
  window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: state }));
}

export function openConsentPreferences(): void {
  if (!hasWindow()) return;
  window.dispatchEvent(new Event(OPEN_CONSENT_EVENT));
}

function newSessionId(): string {
  const raw = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
  return raw.replace(/[^a-zA-Z0-9]/g, "").slice(0, 32).padEnd(16, "0");
}

/** Sessão pseudônima (sem nome, e-mail ou IP): renova a cada evento, expira com 30 min parado. */
export function sessionId(now = Date.now()): string | null {
  if (!hasWindow() || !currentConsent().measurement) return null;
  let id: string | null = null;
  try {
    const parsed = JSON.parse(safeGet(SESSION_KEY) ?? "null") as { id?: string; at?: number } | null;
    if (parsed?.id && typeof parsed.at === "number" && now - parsed.at < SESSION_IDLE_MS && /^[A-Za-z0-9_-]{16,64}$/.test(parsed.id)) {
      id = parsed.id;
    }
  } catch {
    id = null;
  }
  id ??= newSessionId();
  safeSet(SESSION_KEY, JSON.stringify({ id, at: now }));
  return id;
}

export function readAttribution(): StoredAttribution | null {
  if (!hasWindow()) return null;
  return parseStoredAttribution(safeGet(ATTRIBUTION_KEY), new Date());
}

let landingCaptured = false;

/**
 * Chame a cada mudança de rota. Na primeira página da carga usa `document.referrer`; nas navegações
 * internas seguintes só um link com UTM cria toque (o referrer do documento não muda numa SPA).
 */
export function captureAttribution(): void {
  if (!hasWindow() || !currentConsent().measurement) return;
  const now = new Date();
  const referrer = landingCaptured ? window.location.origin : document.referrer;
  landingCaptured = true;
  const touch = touchFromLanding({ url: window.location.href, referrer, siteHost: window.location.hostname, now });
  const merged = mergeAttribution(readAttribution(), touch, now);
  if (merged) safeSet(ATTRIBUTION_KEY, JSON.stringify(merged));
}

/** O que vai junto do pedido no checkout (sem medição: só o "não"). */
export function orderAttributionPayload(): OrderAttributionInput {
  if (!currentConsent().measurement) return { session_id: null, first: null, last: null, measurement: false };
  const stored = readAttribution();
  return { session_id: sessionId(), first: stored?.first ?? null, last: stored?.last ?? null, measurement: true };
}

const recent = new Map<string, number>();

/**
 * Envia um evento de funil próprio. Não faz nada sem medição permitida; nunca lança erro na tela.
 * Repetição do mesmo evento em menos de 1,5 s (StrictMode, duplo clique) é ignorada.
 */
export function trackFunnelEvent(eventName: ClientFunnelEventName, rawItems: ClientEventItem[]): void {
  // Item de demonstração (id "demo-*") não existe no banco: não vira evento.
  const items = rawItems.filter((i) => isUuid(i.product_id) && (i.variant_id === null || isUuid(i.variant_id)));
  if (!hasWindow() || items.length === 0) return;
  if (!currentConsent().measurement) return;
  const key = `${eventName}:${items.map((i) => `${i.product_id}/${i.variant_id ?? ""}x${i.quantity}`).join(",")}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < 1500) return;
  recent.set(key, now);

  const session = sessionId(now);
  if (!session) return;
  const body = JSON.stringify({
    event_id: crypto.randomUUID(),
    event_name: eventName,
    session_id: session,
    items,
    touch: readAttribution()?.last ?? null,
  });
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(EVENTS_ENDPOINT, blob)) return;
  } catch {
    /* cai no fetch */
  }
  void fetch(EVENTS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => undefined);
}

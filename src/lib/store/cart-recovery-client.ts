"use client";
// L7 — lado do navegador do lembrete de sacola. Guarda no aparelho só o token (o banco guarda o
// hash) e o e-mail que a pessoa autorizou; a sacola é sincronizada quando muda.
import type { CartItem } from "./types";

const STORAGE_KEY = "smkon_cart_recovery_v1";

export type StoredRecovery = { token: string; email: string; signature: string };

export function recoveryCartSignature(items: Pick<CartItem, "productId" | "variantId" | "quantity">[]): string {
  return items
    .map((i) => `${i.productId}:${i.variantId ?? ""}:${i.quantity}`)
    .sort()
    .join("|");
}

export function readStoredRecovery(): StoredRecovery | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredRecovery>;
    if (typeof v.token !== "string" || !/^[a-f0-9]{48}$/.test(v.token) || typeof v.email !== "string") return null;
    return { token: v.token, email: v.email, signature: typeof v.signature === "string" ? v.signature : "" };
  } catch {
    return null;
  }
}

function writeStoredRecovery(value: StoredRecovery | null): void {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Sem armazenamento: o lembrete fica com o que foi enviado por último.
  }
}

/** Pedido criado: o servidor já marcou a sacola como comprada; o aparelho só esquece o token. */
export function dropStoredRecovery(): void {
  writeStoredRecovery(null);
}

function linesOf(items: CartItem[]) {
  return items
    .filter((i) => i.fulfillmentMode !== "external_affiliate")
    .map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity }));
}

export type RecoverySaveResult =
  | { ok: true }
  | { ok: false; code: string; message: string };

/** Guarda (ou atualiza) a sacola com o lembrete autorizado. */
export async function saveCartRecovery(params: { email: string; name: string; items: CartItem[] }): Promise<RecoverySaveResult> {
  const stored = readStoredRecovery();
  const items = linesOf(params.items);
  if (items.length === 0) return { ok: false, code: "empty", message: "A sacola está vazia." };
  try {
    const res = await fetch("/api/store/cart-recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        consent: true,
        email: params.email,
        name: params.name,
        items,
        token: stored?.token ?? undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { token?: string | null; error?: string; code?: string };
    if (!res.ok) return { ok: false, code: data.code ?? String(res.status), message: data.error ?? "Não conseguimos guardar a sacola agora." };
    if (typeof data.token === "string") {
      writeStoredRecovery({ token: data.token, email: params.email.trim().toLowerCase(), signature: recoveryCartSignature(params.items) });
    } else {
      writeStoredRecovery(null);
    }
    return { ok: true };
  } catch {
    return { ok: false, code: "offline", message: "Sem conexão. Tentamos de novo quando a sacola mudar." };
  }
}

/** Desmarcou o lembrete (ou a sacola ficou vazia): apaga no servidor e no aparelho. */
export async function forgetCartRecovery(): Promise<void> {
  const stored = readStoredRecovery();
  writeStoredRecovery(null);
  if (!stored) return;
  try {
    await fetch("/api/store/cart-recovery", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: stored.token }),
      keepalive: true,
    });
  } catch {
    // Sem rede: a sacola expira sozinha (7 dias sem lembrete, 30 dias apagada).
  }
}

/**
 * Sacola mudou fora do checkout (PDP, drawer): se há lembrete autorizado, atualiza o que foi
 * guardado — o lembrete nunca fala de uma sacola que não existe mais. Esvaziou: apaga.
 */
export async function syncCartRecovery(items: CartItem[]): Promise<void> {
  const stored = readStoredRecovery();
  if (!stored) return;
  if (linesOf(items).length === 0) {
    await forgetCartRecovery();
    return;
  }
  if (stored.signature === recoveryCartSignature(items)) return;
  await saveCartRecovery({ email: stored.email, name: "", items });
}

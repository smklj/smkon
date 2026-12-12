// L4 — e-mail transacional da loja (servidor).
// Provedor por variável de ambiente: hoje, API HTTP do Resend (plano gratuito), chamada com fetch
// (sem SDK, roda no Worker). Sem RESEND_API_KEY e STORE_EMAIL_FROM o status é "Aguardando
// configuração" e nada é enviado: a entrega continua na página do pedido.
import { log } from "../observability/log.ts";

export type StoreEmailStatus =
  | { configured: true; provider: "resend"; from: string }
  | { configured: false; provider: null; missing: string[] };

export function getStoreEmailStatus(env: Record<string, string | undefined> = process.env): StoreEmailStatus {
  const key = (env.RESEND_API_KEY || "").trim();
  const from = (env.STORE_EMAIL_FROM || "").trim();
  const missing = [!key ? "RESEND_API_KEY" : null, !from ? "STORE_EMAIL_FROM" : null].filter(Boolean) as string[];
  if (missing.length > 0) return { configured: false, provider: null, missing };
  return { configured: true, provider: "resend", from };
}

export type SendResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: "not_configured" | "provider_error" | "invalid_recipient"; detail?: string };

export async function sendStoreEmail(
  message: { to: string; subject: string; html: string; text: string },
  deps: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<SendResult> {
  const env = deps.env ?? process.env;
  const status = getStoreEmailStatus(env);
  if (!status.configured) return { sent: false, reason: "not_configured" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.to)) return { sent: false, reason: "invalid_recipient" };

  const doFetch = deps.fetchImpl ?? fetch;
  try {
    const res = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: status.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Só o status: o corpo do erro do provedor pode repetir endereços de e-mail.
      log("warn", "store.email.provider_error", { status: res.status });
      return { sent: false, reason: "provider_error", detail: `HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, id: data.id ? String(data.id) : null };
  } catch (err) {
    log("warn", "store.email.exception", { error: String(err) });
    return { sent: false, reason: "provider_error", detail: "network" };
  }
}

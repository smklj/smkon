/**
 * Rate limit persistente no Postgres (`rate_limit_buckets` / RPC `rate_limit_consume_store`)
 * para endpoints públicos críticos da loja (checkout, verificação de pedido, abertura de ticket).
 *
 * - Nunca grava IP ou e-mail bruto no banco: sempre envia o SHA-256 hex do sujeito.
 * - Aplica filtro rápido em memória antes de consultar o banco (corta rajadas locais em 0 ms).
 * - Tenta primeiro a RPC atômica `rate_limit_consume_store`; se ainda não foi aplicada, usa
 *   a tabela `rate_limit_buckets` via `service_role`; se o banco não estiver disponível, cai
 *   graciosamente no limite em memória sem quebrar compradores legítimos.
 */
import { createServiceClient } from "../supabase/service.ts";
import { log } from "../observability/log.ts";
import { checkStoreRateLimit, sha256Hex } from "./store-security.ts";

export type StoreRateLimitScope =
  | "store_checkout"
  | "store_order_verify"
  | "store_support_ticket"
  | "store_support_chat"
  | "store_shipping_calc"
  | "store_coupon_validate"
  | "store_back_in_stock"
  | "store_newsletter"
  | "store_abandoned_cart"
  | "store_product_question"
  | "store_return_request"
  | "store_customer_otp"
  | "store_customer_orders_verify"
  | "admin_integration_test"
  | "admin_metricool_save"
  | "admin_product_upload"
  | "admin_digital_upload"
  | "admin_audience_export"
  | "admin_external_execute";

export type StoreRateLimitResult = {
  allowed: boolean;
  retryAfterSec: number;
  backend: "postgres_rpc" | "postgres_table" | "memory";
};

type MinimalServiceClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{
    data: Array<{ allowed?: boolean; retry_after_seconds?: number }> | null;
    error: { code?: string; message?: string } | null;
  }>;
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        eq: (col: string, val: unknown) => {
          eq: (col: string, val: unknown) => {
            maybeSingle: () => PromiseLike<{
              data: { hits?: number } | null;
              error: { code?: string; message?: string } | null;
            }>;
          };
        };
      };
    };
    upsert: (
      row: Record<string, unknown>,
      opts?: Record<string, unknown>,
    ) => PromiseLike<{ error: { code?: string; message?: string } | null }>;
  };
};

export async function consumeStoreRateLimit(
  params: {
    scope: StoreRateLimitScope;
    subject: string;
    maxRequests: number;
    windowMs: number;
    now?: number;
  },
  clientOverride?: MinimalServiceClient | null,
): Promise<StoreRateLimitResult> {
  const now = params.now ?? Date.now();
  const windowSec = Math.max(10, Math.round(params.windowMs / 1000));
  const normalizedSubject = params.subject.trim().toLowerCase() || "unknown";
  const subjectHash = sha256Hex(normalizedSubject);

  // 1. Filtro rápido local por isolate
  const mem = checkStoreRateLimit(`${params.scope}:${subjectHash}`, params.maxRequests, params.windowMs, now);
  if (!mem.allowed) {
    return { allowed: false, retryAfterSec: mem.retryAfterSec, backend: "memory" };
  }

  const client =
    clientOverride !== undefined
      ? clientOverride
      : (createServiceClient() as unknown as MinimalServiceClient | null);

  if (!client) {
    return { allowed: true, retryAfterSec: 0, backend: "memory" };
  }

  // 2. Caminho preferencial: RPC atômica `rate_limit_consume_store`
  try {
    const { data, error } = await client.rpc("rate_limit_consume_store", {
      p_scope: params.scope,
      p_subject: subjectHash,
      p_limit: params.maxRequests,
      p_window: windowSec,
    });

    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0];
      return {
        allowed: Boolean(row.allowed),
        retryAfterSec: Math.max(0, Number(row.retry_after_seconds ?? 0)),
        backend: "postgres_rpc",
      };
    }

    // 3. Fallback imediato enquanto a RPC não foi aplicada: usa `rate_limit_buckets` existente (service_role)
    const missingRpc =
      error?.code === "42883" ||
      error?.code === "PGRST202" ||
      Boolean(error?.message?.includes("rate_limit_consume_store"));

    if (missingRpc) {
      const bucketStartMs = Math.floor(now / params.windowMs) * params.windowMs;
      const windowStartIso = new Date(bucketStartMs).toISOString();

      const { data: existing, error: selErr } = await client
        .from("rate_limit_buckets")
        .select("hits")
        .eq("scope", params.scope)
        .eq("subject", subjectHash)
        .eq("window_start", windowStartIso)
        .maybeSingle();

      if (!selErr) {
        const nextHits = (existing?.hits ?? 0) + 1;
        await client.from("rate_limit_buckets").upsert(
          {
            scope: params.scope,
            subject: subjectHash,
            window_start: windowStartIso,
            hits: nextHits,
          },
          { onConflict: "scope,subject,window_start" },
        );

        const allowed = nextHits <= params.maxRequests;
        const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((bucketStartMs + params.windowMs - now) / 1000));
        return { allowed, retryAfterSec, backend: "postgres_table" };
      }
    }

    if (error) {
      log("warn", "store_rate_limit.db_fallback", { scope: params.scope, code: error.code, message: error.message });
    }
  } catch (err) {
    log("warn", "store_rate_limit.exception_fallback", {
      scope: params.scope,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return { allowed: true, retryAfterSec: 0, backend: "memory" };
}

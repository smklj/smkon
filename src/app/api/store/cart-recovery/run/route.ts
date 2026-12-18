import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { bearerMatches, cronSecret } from "@/lib/agents/worker/auth";
import { getCartRecoveryReadiness } from "@/lib/commerce/cart-recovery";
import { runCartRecovery, supabaseRunDeps } from "@/lib/store/cart-recovery-service";
import { loadRecoveryCatalog } from "@/lib/store/cart-recovery-catalog";
import { getStoreSettings } from "@/lib/store/repository";
import { sendStoreEmail } from "@/lib/store/email";
import { storeSiteUrl } from "@/lib/store/seo";

/**
 * L7 — rodada agendada dos lembretes de sacola. Disparada pelo Cron Trigger do Worker
 * (`cloudflare/worker.ts`, de hora em hora) com `Authorization: Bearer CRON_SECRET`.
 * Desligada até `STORE_CART_RECOVERY_ENABLED=true` + provedor de e-mail + chave: responde
 * "Aguardando configuração" com a lista do que falta (nomes de variáveis, nunca valores).
 */
const noStore = { "Cache-Control": "no-store" };

function authorized(request: NextRequest): boolean {
  const secret = cronSecret(process.env);
  return Boolean(secret) && bearerMatches(request.headers.get("authorization"), secret as string);
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Não autorizado.", code: "unauthorized" }, { status: 401, headers: noStore });
  }
  const readiness = getCartRecoveryReadiness(process.env);
  if (!readiness.ready) {
    return NextResponse.json(
      { status: "not_configured", label: "Aguardando configuração", missing: readiness.missing },
      { status: 200, headers: noStore },
    );
  }
  const db = createServiceClient();
  if (!db) {
    return NextResponse.json({ error: "Banco indisponível.", code: "service_unavailable" }, { status: 503, headers: noStore });
  }
  try {
    const summary = await runCartRecovery({
      ...supabaseRunDeps(db),
      now: new Date(),
      env: process.env,
      siteUrl: storeSiteUrl(),
      loadCatalog: loadRecoveryCatalog,
      async storeInfo(orgId) {
        const settings = await getStoreSettings(orgId);
        return { storeName: settings.store_name, supportEmail: settings.support_email };
      },
      async send(message) {
        const result = await sendStoreEmail(message);
        return result.sent ? { sent: true } : { sent: false, reason: result.reason };
      },
    });
    log("info", "store.cart_recovery.run", summary as unknown as Record<string, unknown>);
    return NextResponse.json(summary, { headers: noStore });
  } catch (err) {
    log("error", "store.cart_recovery.run_exception", { error: String(err) });
    return NextResponse.json({ error: "Falha na rodada.", code: "run_error" }, { status: 500, headers: noStore });
  }
}

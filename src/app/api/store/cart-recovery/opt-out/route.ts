import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { parseRecoveryLinkToken } from "@/lib/commerce/cart-recovery";
import { optOutCartRecovery } from "@/lib/store/cart-recovery-service";

/**
 * L7 — sair dos lembretes de sacola daquela loja (permanente).
 *
 * POST com `{ token }` (página /loja/carrinho/lembretes) ou com `?t=` e corpo
 * `List-Unsubscribe=One-Click` (botão "cancelar inscrição" do próprio cliente de e-mail, RFC 8058).
 * GET não age: leva à página com o botão (verificadores de link abrem URLs sozinhos).
 */
const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function GET(request: NextRequest) {
  const t = request.nextUrl.searchParams.get("t") ?? "";
  const target = new URL("/loja/carrinho/lembretes", request.nextUrl.origin);
  if (parseRecoveryLinkToken(t)) target.searchParams.set("t", t);
  return NextResponse.redirect(target, { status: 303, headers: noStore });
}

export async function POST(request: NextRequest) {
  let token = request.nextUrl.searchParams.get("t") ?? "";
  if (!token && (request.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    token = typeof body?.token === "string" ? body.token : "";
  }
  token = token.trim();
  // Gmail/Outlook fazem o "cancelar inscrição" de poucos IPs compartilhados: o limite é por
  // sacola (token), não por IP; sem token válido, por IP.
  const parsed = parseRecoveryLinkToken(token);
  const rate = checkStoreRateLimit(
    parsed ? `cart-recovery-optout:${parsed.id}` : `cart-recovery-link:${getClientIp(request)}`,
    parsed ? 10 : 30,
    5 * 60 * 1000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas. Aguarde alguns minutos.", code: "rate_limited" },
      { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSec) } },
    );
  }
  if (!parsed) {
    return NextResponse.json({ error: "Link inválido. Confira se copiou o endereço inteiro do e-mail.", code: "invalid_token" }, { status: 400, headers: noStore });
  }
  const db = createServiceClient();
  if (!db) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503, headers: noStore });
  }
  try {
    const ok = await optOutCartRecovery(db, token);
    if (!ok) {
      return NextResponse.json(
        { error: "Não encontramos este lembrete. Ele pode ter expirado: depois de 30 dias apagamos a sacola e nada mais é enviado.", code: "not_found" },
        { status: 404, headers: noStore },
      );
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (err) {
    log("error", "store.cart_recovery.optout_exception", { error: String(err) });
    return NextResponse.json({ error: "Não conseguimos registrar agora. Tente de novo.", code: "optout_error" }, { status: 500, headers: noStore });
  }
}

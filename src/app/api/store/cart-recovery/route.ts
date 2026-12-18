import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { getCartRecoveryReadiness, isClientToken, parseRecoveryRegistration } from "@/lib/commerce/cart-recovery";
import { forgetCartRecovery, registerCartRecovery } from "@/lib/store/cart-recovery-service";
import { loadRecoveryCatalog } from "@/lib/store/cart-recovery-catalog";

/**
 * L7 — lembrete de sacola por e-mail, pedido no checkout.
 *
 * POST: guarda/atualiza a sacola de quem marcou o lembrete (`consent: true` obrigatório). Devolve
 *   o token do aparelho (o banco guarda só o hash) para as próximas mudanças da sacola.
 * DELETE: desmarcou ou esvaziou a sacola — apaga.
 *
 * Sem provedor de e-mail, rodada agendada e chave: 503 `not_configured` (o checkout nem oferece).
 */
const noStore = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 8 * 1024;

async function readJson(request: NextRequest): Promise<unknown | NextResponse> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Sacola grande demais.", code: "payload_too_large" }, { status: 413, headers: noStore });
  }
  try {
    return JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Corpo inválido.", code: "invalid_body" }, { status: 400, headers: noStore });
  }
}

export async function POST(request: NextRequest) {
  const rate = checkStoreRateLimit(`cart-recovery:${getClientIp(request)}`, 20, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas. Aguarde alguns minutos.", code: "rate_limited" },
      { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSec) } },
    );
  }
  if (!getCartRecoveryReadiness(process.env).ready) {
    return NextResponse.json(
      { error: "Lembrete por e-mail aguardando configuração da loja.", code: "not_configured" },
      { status: 503, headers: noStore },
    );
  }

  const body = await readJson(request);
  if (body instanceof NextResponse) return body;
  const parsed = parseRecoveryRegistration(body);
  if (!parsed.ok) {
    const message =
      parsed.error === "consent_required"
        ? "O lembrete só é guardado com a sua autorização."
        : parsed.error === "invalid_email"
          ? "Confira o e-mail."
          : "Sacola inválida.";
    return NextResponse.json({ error: message, code: parsed.error }, { status: 400, headers: noStore });
  }

  const db = createServiceClient();
  if (!db) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503, headers: noStore });
  }
  try {
    const result = await registerCartRecovery(db, parsed.value, { loadCatalog: loadRecoveryCatalog });
    if (!result.ok) {
      const status = result.code === "empty" ? 422 : 503;
      const message =
        result.code === "empty"
          ? "Nenhum item desta sacola está disponível agora."
          : "Não conseguimos guardar a sacola agora. Tente de novo.";
      return NextResponse.json({ error: message, code: result.code }, { status, headers: noStore });
    }
    return NextResponse.json({ ok: true, token: result.token }, { headers: noStore });
  } catch (err) {
    log("error", "store.cart_recovery.register_exception", { error: String(err) });
    return NextResponse.json({ error: "Não conseguimos guardar a sacola agora.", code: "storage_error" }, { status: 500, headers: noStore });
  }
}

export async function DELETE(request: NextRequest) {
  const rate = checkStoreRateLimit(`cart-recovery:${getClientIp(request)}`, 20, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas tentativas.", code: "rate_limited" }, { status: 429, headers: noStore });
  }
  const body = await readJson(request);
  if (body instanceof NextResponse) return body;
  const token = (body as { token?: unknown } | null)?.token;
  if (!isClientToken(token)) {
    return NextResponse.json({ error: "Token inválido.", code: "invalid_token" }, { status: 400, headers: noStore });
  }
  const db = createServiceClient();
  if (!db) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503, headers: noStore });
  }
  const ok = await forgetCartRecovery(db, token);
  return ok
    ? new NextResponse(null, { status: 204, headers: noStore })
    : NextResponse.json({ error: "Não conseguimos apagar agora.", code: "storage_error" }, { status: 503, headers: noStore });
}

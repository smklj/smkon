import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { parseRecoveryLinkToken } from "@/lib/commerce/cart-recovery";
import { restoreCartRecovery } from "@/lib/store/cart-recovery-service";
import { loadRecoveryCatalog } from "@/lib/store/cart-recovery-catalog";

/**
 * L7 — "Voltar para a sacola" do e-mail. POST (não GET). `confirm: false` (a página abrindo) só
 * devolve os itens; `confirm: true` (clique da pessoa num dos botões) encerra os lembretes —
 * verificador de link, mesmo o que executa JavaScript, não clica.
 * Resposta: linhas ainda disponíveis + catálogo de agora; a sacola do aparelho é montada no
 * navegador com as mesmas regras do carrinho (buildCartLine).
 */
const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: NextRequest) {
  const rate = checkStoreRateLimit(`cart-recovery-link:${getClientIp(request)}`, 30, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas. Aguarde alguns minutos.", code: "rate_limited" },
      { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSec) } },
    );
  }
  const body = (await request.json().catch(() => null)) as { token?: unknown; confirm?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!parseRecoveryLinkToken(token)) {
    return NextResponse.json({ error: "Link inválido. Confira se copiou o endereço inteiro do e-mail.", code: "invalid_token" }, { status: 400, headers: noStore });
  }
  const db = createServiceClient();
  if (!db) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503, headers: noStore });
  }
  try {
    const result = await restoreCartRecovery(db, token, { loadCatalog: loadRecoveryCatalog, confirm: body?.confirm === true });
    if (!result.ok) {
      return result.code === "not_found"
        ? NextResponse.json({ error: "Não encontramos esta sacola. Ela pode ter expirado (guardamos por 30 dias).", code: "not_found" }, { status: 404, headers: noStore })
        : NextResponse.json({ error: "Não conseguimos conferir estoque e preço agora. Tente de novo.", code: "catalog_unavailable" }, { status: 503, headers: noStore });
    }
    return NextResponse.json(result, { headers: noStore });
  } catch (err) {
    log("error", "store.cart_recovery.restore_exception", { error: String(err) });
    return NextResponse.json({ error: "Não conseguimos abrir a sacola agora.", code: "restore_error" }, { status: 500, headers: noStore });
  }
}

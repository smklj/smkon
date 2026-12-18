import { NextResponse, type NextRequest } from "next/server";
import { getCartCatalog } from "@/lib/store/repository";
import { parseCartCheckBody } from "@/lib/commerce/cart";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";

/**
 * Conferência da sacola (L3). O navegador manda só ids (produto + variação); a resposta traz o
 * catálogo como está agora — preço, estoque, publicação — e a sacola refaz as linhas com
 * `reconcileCart`. Nada é reservado aqui: o estoque é baixado de forma atômica no pedido
 * (RPC `store_create_order`). Sem cache: estoque muda a cada venda.
 */
export async function POST(request: NextRequest) {
  const rate = checkStoreRateLimit(`cart:${getClientIp(request)}`, 60, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas conferências seguidas. Aguarde um minuto.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec), "Cache-Control": "no-store" } },
    );
  }

  const body = await request.json().catch(() => null);
  const lines = parseCartCheckBody(body);
  if (!lines) {
    return NextResponse.json(
      { error: "Sacola inválida (de 1 a 30 itens).", code: "invalid_cart" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const catalog = await getCartCatalog(lines.map((l) => l.productId));
  if (catalog.source === "unavailable") {
    return NextResponse.json(
      { error: "Não conseguimos conferir estoque e preço agora.", code: "catalog_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    // O score interno de oportunidade (inteligência de produto) não é dado de vitrine.
    {
      products: catalog.products.map((p) => ({ ...p, score: null })),
      crossSell: catalog.crossSell.map((p) => ({ ...p, score: null })),
      source: catalog.source,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

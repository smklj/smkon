// Download pela página do pedido (L4): vale o cookie de acesso do pedido (criado no checkout ou
// depois de confirmar o e-mail), sem depender do e-mail transacional estar configurado.
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { getStoreOrderAccessMetadata } from "@/lib/store/repository";
import {
  checkStoreRateLimit,
  getClientIp,
  hasValidOrderAccessCookie,
  orderAccessCookieName,
  safeOrderCode,
} from "@/lib/security/store-security";
import { findDeliveryForOrder, openDelivery } from "@/lib/store/digital-delivery-service";
import { deliveryResponse } from "@/lib/store/digital-delivery-response";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string; deliveryId: string }> },
) {
  try {
    const { code, deliveryId } = await context.params;
    const cleanCode = safeOrderCode(code);
    if (!cleanCode || !UUID.test(String(deliveryId || ""))) {
      return NextResponse.json({ error: "Link de download inválido.", code: "invalid_request" }, { status: 400 });
    }

    const rate = checkStoreRateLimit(`download:${getClientIp(request)}`, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas. Aguarde alguns minutos.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const meta = await getStoreOrderAccessMetadata(cleanCode);
    const allowed =
      meta &&
      hasValidOrderAccessCookie({
        orderCode: meta.order_code,
        accessTokenHash: meta.access_token_hash,
        customerEmail: meta.customer_email,
        cookieValue: request.cookies.get(orderAccessCookieName(cleanCode))?.value,
      });
    if (!meta || !allowed) {
      // Sem acesso, volta para a página do pedido, que pede o e-mail da compra.
      return NextResponse.redirect(new URL(`/loja/pedido/${encodeURIComponent(cleanCode)}`, request.url), 303);
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503 });
    }
    const delivery = await findDeliveryForOrder(supabase, meta.id, deliveryId);
    if (!delivery) {
      return NextResponse.json({ error: "Download não encontrado neste pedido.", code: "not_found" }, { status: 404 });
    }
    return deliveryResponse(await openDelivery(supabase, delivery));
  } catch (err) {
    log("error", "store.digital.order_download_error", { error: String(err) });
    return NextResponse.json({ error: "Erro ao processar o download.", code: "download_error" }, { status: 500 });
  }
}

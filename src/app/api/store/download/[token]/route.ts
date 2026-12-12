// Link de download enviado por e-mail (L4). O token cru só existe no e-mail; o banco guarda o hash.
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { findDeliveryByToken, openDelivery } from "@/lib/store/digital-delivery-service";
import { deliveryResponse } from "@/lib/store/digital-delivery-response";

export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const cleanToken = (token || "").trim();

    const rate = checkStoreRateLimit(`download:${getClientIp(request)}`, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas. Aguarde alguns minutos.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    if (!/^[a-f0-9]{48}$/.test(cleanToken)) {
      return NextResponse.json({ error: "Link de download inválido.", code: "invalid_token" }, { status: 400 });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503 });
    }

    const delivery = await findDeliveryByToken(supabase, cleanToken);
    if (!delivery) {
      return NextResponse.json(
        { error: "Link não encontrado. Confira se copiou o endereço inteiro do e-mail.", code: "not_found" },
        { status: 404 },
      );
    }

    return deliveryResponse(await openDelivery(supabase, delivery));
  } catch (err) {
    log("error", "store.digital.download_error", { error: String(err) });
    return NextResponse.json({ error: "Erro ao processar o download.", code: "download_error" }, { status: 500 });
  }
}

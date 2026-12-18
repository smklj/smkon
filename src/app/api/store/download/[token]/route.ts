// Link de download enviado por e-mail (L4). O token cru só existe no e-mail; o banco guarda o hash.
// GET mostra só o botão (verificadores de link abrem URLs de e-mail sozinhos); o POST conta o acesso.
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { findDeliveryByToken, openDelivery } from "@/lib/store/digital-delivery-service";
import { deliveryResponse, downloadConfirmPage } from "@/lib/store/digital-delivery-response";

type Ctx = { params: Promise<{ token: string }> };

async function readToken(request: NextRequest, context: Ctx): Promise<{ token: string } | NextResponse> {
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
  return { token: cleanToken };
}

export async function GET(request: NextRequest, context: Ctx) {
  const read = await readToken(request, context);
  if (read instanceof NextResponse) return read;
  const res = downloadConfirmPage(`/api/store/download/${read.token}`);
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export async function POST(request: NextRequest, context: Ctx) {
  try {
    const read = await readToken(request, context);
    if (read instanceof NextResponse) return read;

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }, { status: 503 });
    }
    const delivery = await findDeliveryByToken(supabase, read.token);
    if (!delivery) {
      return deliveryResponse({
        ok: false,
        code: "not_found",
        status: 404,
        message: "Link não encontrado. Confira se copiou o endereço inteiro do e-mail.",
      });
    }
    return deliveryResponse(await openDelivery(supabase, delivery), 303);
  } catch (err) {
    log("error", "store.digital.download_error", { error: String(err) });
    return NextResponse.json({ error: "Erro ao processar o download.", code: "download_error" }, { status: 500 });
  }
}

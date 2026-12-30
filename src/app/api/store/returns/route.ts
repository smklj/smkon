import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreOrderAccessMetadata } from "@/lib/store/repository";
import {
  getClientIp,
  hasValidOrderAccessCookie,
  orderAccessCookieName,
  safeOrderCode,
} from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";

const VALID_REASONS = new Set(["regret_7d", "defect", "damaged_in_transit", "wrong_item", "other"]);

/** Solicitação de troca ou devolução (RMA / CDC 7 dias) autenticada pelo cookie de acesso do pedido. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_return_request",
    subject: getClientIp(request),
    maxRequests: 6,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const orderCode = safeOrderCode(String(body?.orderCode ?? ""));
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  const details = typeof body?.details === "string" ? body.details.trim().slice(0, 2000) : "";

  if (!orderCode || !VALID_REASONS.has(reason) || details.length < 10) {
    return NextResponse.json(
      { error: "Selecione o motivo e descreva o ocorrido com pelo menos 10 caracteres." },
      { status: 400 },
    );
  }

  const meta = await getStoreOrderAccessMetadata(orderCode);
  if (!meta) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });

  const cookieStore = await cookies();
  const isAuthorized = hasValidOrderAccessCookie({
    orderCode: meta.order_code,
    accessTokenHash: meta.access_token_hash,
    customerEmail: meta.customer_email,
    cookieValue: cookieStore.get(orderAccessCookieName(meta.order_code))?.value,
  });
  if (!isAuthorized) {
    return NextResponse.json({ error: "Acesso ao pedido expirado. Valide seu e-mail novamente." }, { status: 401 });
  }

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });

  const { data: orderRow } = await supabase
    .from("store_orders")
    .select("id, organization_id, order_code, customer_email, payment_status")
    .eq("id", meta.id)
    .maybeSingle();

  if (!orderRow || orderRow.payment_status !== "approved") {
    return NextResponse.json({ error: "Apenas pedidos pagos podem solicitar troca ou devolução." }, { status: 422 });
  }

  const { error } = await (supabase.from("store_return_requests" as never) as unknown as {
    insert: (v: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  }).insert({
    organization_id: orderRow.organization_id,
    order_id: orderRow.id,
    order_code: orderRow.order_code,
    customer_email: orderRow.customer_email,
    reason,
    details,
    status: "requested",
  });

  if (error) {
    if (/relation .* does not exist/i.test(error.message ?? "")) {
      return NextResponse.json(
        { error: "Solicitação direta aguardando migration V3. Use a Central de Suporte informando o código do pedido." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Não foi possível registrar a solicitação agora." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    message: "Solicitação registrada! Nossa equipe analisará seu pedido e enviará as instruções por e-mail.",
  });
}

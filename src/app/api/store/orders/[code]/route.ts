import { NextResponse, type NextRequest } from "next/server";
import { getStoreOrderAccessMetadata, getStoreOrderByCode } from "@/lib/store/repository";
import {
  checkStoreRateLimit,
  getClientIp,
  hasValidOrderAccessCookie,
  orderAccessCookieName,
  safeOrderCode,
} from "@/lib/security/store-security";

type RouteContext = {
  params: Promise<{ code: string }>;
};

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { code } = await params;
  const cleanCode = safeOrderCode(code);
  const mode = request.nextUrl.searchParams.get("mode");

  if (!cleanCode) {
    return NextResponse.json({ error: "Código do pedido inválido.", code: "invalid_code" }, { status: 400 });
  }

  const clientIp = getClientIp(request);
  // Polling autenticado de status (`?mode=status`) usa cota dedicada para nunca gerar auto-429.
  const isStatusPoll = mode === "status";
  const rate = checkStoreRateLimit(
    isStatusPoll ? `order-status:${clientIp}:${cleanCode}` : `order-lookup:${clientIp}`,
    isStatusPoll ? 120 : 40,
    5 * 60 * 1000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas consultas. Aguarde alguns instantes.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const cookieValue = request.cookies.get(orderAccessCookieName(cleanCode))?.value;
  if (!cookieValue) {
    return NextResponse.json(
      { error: "Valide o e-mail usado na compra para acessar os detalhes do pedido.", code: "email_required" },
      { status: 401 },
    );
  }

  const meta = await getStoreOrderAccessMetadata(cleanCode);
  const hasCookieAccess = Boolean(
    meta &&
      hasValidOrderAccessCookie({
        orderCode: meta.order_code,
        accessTokenHash: meta.access_token_hash,
        customerEmail: meta.customer_email,
        cookieValue,
      }),
  );

  // Resposta uniforme 401 evita enumeração de códigos SMK válidos.
  if (!meta || !hasCookieAccess) {
    return NextResponse.json(
      { error: "Valide o e-mail usado na compra para acessar os detalhes do pedido.", code: "email_required" },
      { status: 401 },
    );
  }

  if (isStatusPoll) {
    return NextResponse.json(
      {
        order: {
          order_code: meta.order_code,
          status: meta.status,
          payment_status: meta.payment_status,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const order = await getStoreOrderByCode(cleanCode);
  if (!order) {
    return NextResponse.json({ error: "Pedido não encontrado.", code: "order_not_found" }, { status: 404 });
  }

  return NextResponse.json({ order }, { headers: { "Cache-Control": "no-store" } });
}

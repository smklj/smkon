import { NextResponse, type NextRequest } from "next/server";
import { getStoreOrderAccessMetadata, getStoreOrderByCode } from "@/lib/store/repository";
import {
  checkStoreRateLimit,
  createVerifiedOrderCookieValue,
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
  const customerEmail = request.nextUrl.searchParams.get("email")?.trim().toLowerCase() || undefined;

  if (!cleanCode) {
    return NextResponse.json({ error: "Código do pedido inválido.", code: "invalid_code" }, { status: 400 });
  }

  const clientIp = getClientIp(request);
  const rate = checkStoreRateLimit(`order-lookup:${clientIp}`, 30, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas consultas. Aguarde alguns instantes.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const meta = await getStoreOrderAccessMetadata(cleanCode);
  if (!meta) {
    return NextResponse.json({ error: "Pedido não encontrado.", code: "order_not_found" }, { status: 404 });
  }

  const cookieValue = request.cookies.get(orderAccessCookieName(cleanCode))?.value;
  const hasCookieAccess = hasValidOrderAccessCookie({
    orderCode: meta.order_code,
    accessTokenHash: meta.access_token_hash,
    customerEmail: meta.customer_email,
    cookieValue,
  });

  const hasEmailMatch = Boolean(customerEmail && meta.customer_email.toLowerCase() === customerEmail);

  if (!hasCookieAccess && !hasEmailMatch) {
    return NextResponse.json(
      { error: "Informe o e-mail usado na compra para acessar os detalhes do pedido.", code: "email_required" },
      { status: 401 },
    );
  }

  // Modo apenas status usado pelo polling da tela de pagamento (exige sessão/cookie válido do pedido)
  if (mode === "status") {
    return NextResponse.json({
      order: {
        order_code: meta.order_code,
        status: meta.status,
        payment_status: meta.payment_status,
      },
    });
  }

  const order = await getStoreOrderByCode(cleanCode);
  if (!order) {
    return NextResponse.json({ error: "Pedido não encontrado.", code: "order_not_found" }, { status: 404 });
  }

  const res = NextResponse.json({ order });
  if (hasEmailMatch && !hasCookieAccess) {
    res.cookies.set(
      orderAccessCookieName(meta.order_code),
      createVerifiedOrderCookieValue(meta.order_code, meta.customer_email),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      },
    );
  }
  return res;
}

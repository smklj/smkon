import { NextResponse, type NextRequest } from "next/server";
import { getStoreOrderAccessMetadata } from "@/lib/store/repository";
import {
  createVerifiedOrderCookieValue,
  getClientIp,
  orderAccessCookieName,
  safeOrderCode,
} from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";

type RouteContext = {
  params: Promise<{ code: string }>;
};

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { code } = await params;
  const cleanCode = safeOrderCode(code);
  if (!cleanCode) {
    return NextResponse.json({ error: "Código do pedido inválido.", code: "invalid_code" }, { status: 400 });
  }

  const clientIp = getClientIp(request);
  const rate = await consumeStoreRateLimit({
    scope: "store_order_verify",
    subject: `${clientIp}:${cleanCode}`,
    maxRequests: 10,
    windowMs: 5 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas. Tente novamente em alguns minutos.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email || "").trim().toLowerCase();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { error: "Informe um e-mail válido.", code: "invalid_email" },
      { status: 400 },
    );
  }

  const meta = await getStoreOrderAccessMetadata(cleanCode);
  if (!meta || meta.customer_email.toLowerCase() !== email) {
    return NextResponse.json(
      { error: "Não foi possível validar o e-mail para este pedido.", code: "verification_failed" },
      { status: 401 },
    );
  }

  const res = NextResponse.json({ ok: true, orderCode: meta.order_code });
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
  return res;
}

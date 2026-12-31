import { NextResponse, type NextRequest } from "next/server";
import { getStoreSettings, validateCoupon } from "@/lib/store/repository";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = await consumeStoreRateLimit({
      scope: "store_coupon_validate",
      subject: clientIp,
      maxRequests: 25,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { valid: false, reason: "Muitas tentativas de cupom. Aguarde um minuto." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawCode = String(body?.code ?? "").trim().toUpperCase();
    const subtotalCents = Number(body?.subtotalCents);

    if (!rawCode || !/^[A-Z0-9_-]{3,40}$/.test(rawCode) || !Number.isFinite(subtotalCents) || subtotalCents < 0) {
      return NextResponse.json(
        { valid: false, reason: "Código de cupom inválido ou subtotal ausente." },
        { status: 400 },
      );
    }

    const settings = await getStoreSettings();
    const result = await validateCoupon(settings.organization_id, rawCode, Math.round(subtotalCents));
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { valid: false, reason: "Falha ao validar cupom." },
      { status: 500 },
    );
  }
}

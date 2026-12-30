import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

/** Registra rascunho de carrinho abandonado quando o comprador informa e-mail válido no checkout. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_abandoned_cart",
    subject: getClientIp(request),
    maxRequests: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) return NextResponse.json({ ok: false }, { status: 429 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = normalizeEmail(String(body?.email ?? ""));
  if (!isValidEmail(email)) return NextResponse.json({ ok: false }, { status: 400 });

  const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];
  if (rawItems.length === 0) return NextResponse.json({ ok: false }, { status: 400 });

  const items = rawItems
    .map((entry) => {
      const o = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
      return {
        productId: String(o.productId || "").slice(0, 64),
        name: String(o.name || "Produto").slice(0, 140),
        quantity: Math.max(1, Math.min(100, Math.round(Number(o.quantity || 1)))),
        priceCents: Math.max(0, Math.round(Number(o.priceCents || 0))),
      };
    })
    .filter((i) => i.productId && !i.productId.startsWith("demo-"));

  if (items.length === 0) return NextResponse.json({ ok: true });

  const supabase = createServiceClient();
  const settings = await getStoreSettings();
  if (!supabase || !settings.organization_id || settings.organization_id === "default") {
    return NextResponse.json({ ok: true });
  }

  const subtotalCents = items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 140) : null;
  const phone = typeof body?.phone === "string" ? body.phone.replace(/\D/g, "").slice(0, 20) : null;

  await (supabase.from("store_abandoned_carts" as never) as unknown as {
    insert: (v: Record<string, unknown>) => Promise<unknown>;
  })
    .insert({
      organization_id: settings.organization_id,
      customer_email: email,
      customer_name: name || null,
      customer_phone: phone || null,
      items,
      subtotal_cents: subtotalCents,
    })
    .catch(() => undefined);

  return NextResponse.json({ ok: true });
}

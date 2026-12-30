import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

/** Valida código OTP de 6 dígitos e retorna o histórico de pedidos do comprador. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_customer_orders_verify",
    subject: getClientIp(request),
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { email?: unknown; code?: unknown } | null;
  const email = normalizeEmail(String(body?.email ?? ""));
  const code = String(body?.code ?? "").replace(/\D/g, "");
  if (!isValidEmail(email) || code.length !== 6) {
    return NextResponse.json({ error: "Informe o e-mail e o código de 6 dígitos." }, { status: 400 });
  }

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });

  const { data: otpRows } = await (supabase.from("store_customer_otps" as never) as unknown as {
    select: (c: string) => {
      eq: (a: string, b: string) => {
        is: (a: string, b: null) => {
          gt: (a: string, b: string) => {
            order: (c: string, o: { ascending: boolean }) => {
              limit: (n: number) => Promise<{ data: Array<{ id: string; code_hash: string; attempts: number }> | null }>;
            };
          };
        };
      };
    };
  })
    .select("id, code_hash, attempts")
    .eq("email", email)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1);

  const otp = otpRows?.[0];
  if (!otp || otp.attempts >= 5) {
    return NextResponse.json({ error: "Código expirado ou inválido. Solicite um novo código." }, { status: 401 });
  }

  const candidateHash = createHash("sha256").update(`${email}:${code}`).digest("hex");
  const valid =
    candidateHash.length === otp.code_hash.length &&
    timingSafeEqual(Buffer.from(candidateHash), Buffer.from(otp.code_hash));

  if (!valid) {
    await (supabase.from("store_customer_otps" as never) as unknown as {
      update: (v: Record<string, unknown>) => { eq: (a: string, b: string) => Promise<unknown> };
    })
      .update({ attempts: otp.attempts + 1 })
      .eq("id", otp.id);
    return NextResponse.json({ error: "Código incorreto. Confira e tente novamente." }, { status: 401 });
  }

  await (supabase.from("store_customer_otps" as never) as unknown as {
    update: (v: Record<string, unknown>) => { eq: (a: string, b: string) => Promise<unknown> };
  })
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", otp.id);

  const { data: orders } = await supabase
    .from("store_orders")
    .select("order_code, status, payment_status, payment_method, total_cents, tracking_code, has_physical_items, has_digital_items, created_at")
    .ilike("customer_email", email)
    .order("created_at", { ascending: false })
    .limit(30);

  return NextResponse.json({ ok: true, orders: orders ?? [] });
}

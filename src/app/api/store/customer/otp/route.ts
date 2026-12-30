import { createHash, randomInt } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { sendStoreEmail, getStoreEmailStatus } from "@/lib/store/email";
import { buildCustomerOtpEmail } from "@/lib/store/order-emails";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

/** Envia código OTP de 6 dígitos por e-mail para consultar todos os pedidos do cliente sem senha. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_customer_otp",
    subject: getClientIp(request),
    maxRequests: 5,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitos códigos solicitados. Aguarde alguns minutos." }, { status: 429 });
  }

  if (!getStoreEmailStatus().configured) {
    return NextResponse.json(
      { error: "Envio de código por e-mail indisponível no momento. Consulte informando o código do pedido." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = normalizeEmail(String(body?.email ?? ""));
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });

  const code = String(randomInt(100000, 999999));
  const codeHash = createHash("sha256").update(`${email}:${code}`).digest("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const { error } = await (supabase.from("store_customer_otps" as never) as unknown as {
    insert: (v: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  }).insert({
    email,
    code_hash: codeHash,
    expires_at: expiresAt,
  });

  if (error) {
    if (/relation .* does not exist/i.test(error.message ?? "")) {
      return NextResponse.json(
        { error: "Consulta por e-mail aguardando ativação da migration V3. Use o código do pedido." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Não foi possível gerar o código agora." }, { status: 500 });
  }

  const settings = await getStoreSettings();
  await sendStoreEmail({
    to: email,
    ...buildCustomerOtpEmail({ storeName: settings.store_name, code }),
  });

  // Resposta uniforme para não vazar se o e-mail possui pedidos cadastrados.
  return NextResponse.json({
    ok: true,
    message: "Se houver compras nesse e-mail, enviamos um código de 6 dígitos (válido por 15 minutos).",
  });
}

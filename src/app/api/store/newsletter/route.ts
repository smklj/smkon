import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

/** Captura de Newsletter com consentimento LGPD e token de descadastro. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_newsletter",
    subject: getClientIp(request),
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = normalizeEmail(String(body?.email ?? ""));
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : null;
  const source = typeof body?.source === "string" ? body.source.trim().slice(0, 60) : "footer";

  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Serviço indisponível no momento." }, { status: 503 });
  }

  const settings = await getStoreSettings();
  if (!settings.organization_id || settings.organization_id === "default") {
    return NextResponse.json({ error: "Configuração da loja ainda pendente." }, { status: 503 });
  }

  const unsubTokenHash = createHash("sha256").update(randomBytes(24).toString("hex")).digest("hex");

  const { error } = await (supabase.from("store_newsletter_subscribers" as never) as unknown as {
    upsert: (v: Record<string, unknown>, opts: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  }).upsert(
    {
      organization_id: settings.organization_id,
      email,
      name: name || null,
      source,
      consent_at: new Date().toISOString(),
      unsubscribed_at: null,
      unsubscribe_token_hash: unsubTokenHash,
    },
    { onConflict: "organization_id,email", ignoreDuplicates: false },
  );

  if (error) {
    if (/relation .* does not exist/i.test(error.message ?? "")) {
      return NextResponse.json({ error: "Newsletter aguardando ativação da migration V3 no banco." }, { status: 503 });
    }
    return NextResponse.json({ error: "Não foi possível concluir sua inscrição agora." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Inscrição confirmada! Você receberá novidades e ofertas exclusivas." });
}

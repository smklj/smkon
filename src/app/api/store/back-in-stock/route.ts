import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cadastro de alerta "Avise-me quando chegar" para produtos/variações esgotados. */
export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_back_in_stock",
    subject: getClientIp(request),
    maxRequests: 15,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const productId = typeof body?.productId === "string" ? body.productId.trim() : "";
  const variantId = typeof body?.variantId === "string" && UUID_RE.test(body.variantId.trim()) ? body.variantId.trim() : null;
  const email = normalizeEmail(String(body?.email ?? ""));
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : null;

  if (!UUID_RE.test(productId) || !isValidEmail(email)) {
    return NextResponse.json({ error: "Informe um e-mail válido para receber o aviso." }, { status: 400 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível." }, { status: 503 });
  }

  const { data: prod } = await supabase
    .from("products")
    .select("id, organization_id")
    .eq("id", productId)
    .eq("is_published_in_store", true)
    .maybeSingle();

  if (!prod) {
    return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
  }

  const { error } = await (supabase.from("store_back_in_stock_alerts" as never) as unknown as {
    insert: (v: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
  }).insert({
    organization_id: prod.organization_id,
    product_id: prod.id,
    variant_id: variantId,
    customer_email: email,
    customer_name: name || null,
  });

  if (error && error.code !== "23505") {
    if (/relation .* does not exist/i.test(error.message ?? "")) {
      return NextResponse.json(
        { error: "Aviso de reposição aguardando ativação da migration V3 no banco." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Não foi possível registrar seu aviso agora." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    message: "Pronto! Avisaremos por e-mail assim que este item voltar ao estoque.",
  });
}

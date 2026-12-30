import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { isValidEmail, normalizeEmail } from "@/lib/commerce/checkout-form";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const productId = new URL(request.url).searchParams.get("productId")?.trim() ?? "";
  if (!UUID_RE.test(productId)) {
    return NextResponse.json({ questions: [] });
  }

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ questions: [] });

  const { data, error } = await (supabase.from("store_product_questions" as never) as unknown as {
    select: (c: string) => {
      eq: (a: string, b: string) => {
        eq: (a: string, b: string) => {
          order: (c: string, o: { ascending: boolean }) => {
            limit: (n: number) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message?: string } | null }>;
          };
        };
      };
    };
  })
    .select("id, author_name, question, answer, created_at, answered_at")
    .eq("product_id", productId)
    .eq("status", "answered")
    .order("answered_at", { ascending: false })
    .limit(20);

  if (error) return NextResponse.json({ questions: [] });
  return NextResponse.json({ questions: data ?? [] });
}

export async function POST(request: NextRequest) {
  const rate = await consumeStoreRateLimit({
    scope: "store_product_question",
    subject: getClientIp(request),
    maxRequests: 8,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Muitas perguntas em sequência. Aguarde alguns minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const productId = typeof body?.productId === "string" ? body.productId.trim() : "";
  const authorName = typeof body?.name === "string" ? body.name.trim().slice(0, 100) : "";
  const authorEmail = normalizeEmail(String(body?.email ?? ""));
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, 800) : "";

  if (!UUID_RE.test(productId) || authorName.length < 2 || !isValidEmail(authorEmail) || question.length < 8) {
    return NextResponse.json(
      { error: "Preencha seu nome, e-mail válido e uma pergunta com pelo menos 8 caracteres." },
      { status: 400 },
    );
  }

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });

  const { data: prod } = await supabase
    .from("products")
    .select("id, organization_id")
    .eq("id", productId)
    .eq("is_published_in_store", true)
    .maybeSingle();

  if (!prod) return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });

  const { error } = await (supabase.from("store_product_questions" as never) as unknown as {
    insert: (v: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  }).insert({
    organization_id: prod.organization_id,
    product_id: prod.id,
    author_name: authorName,
    author_email: authorEmail,
    question,
    status: "pending",
  });

  if (error) {
    if (/relation .* does not exist/i.test(error.message ?? "")) {
      return NextResponse.json({ error: "Perguntas aguardando ativação da migration V3 no banco." }, { status: 503 });
    }
    return NextResponse.json({ error: "Não foi possível enviar sua pergunta agora." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    message: "Pergunta enviada! Nossa equipe responderá em breve e ela aparecerá aqui.",
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { getStoreOrderAccessMetadata } from "@/lib/store/repository";
import { reviewErrorMessage, validateReviewDraft } from "@/lib/commerce/reviews";
import {
  checkStoreRateLimit,
  getClientIp,
  hasValidOrderAccessCookie,
  orderAccessCookieName,
  safeOrderCode,
} from "@/lib/security/store-security";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const KNOWN_ERRORS: Record<string, number> = {
  review_already_submitted: 409,
  review_not_allowed_yet: 409,
  review_invalid: 400,
  order_not_found: 404,
  order_item_not_found: 404,
};

/**
 * Avaliação de compra verificada (L1b). Só quem tem acesso ao pedido (mesmo cookie da página do
 * pedido) envia, uma vez por item, depois do pagamento (digital) ou da entrega (físico).
 * A avaliação entra como "pendente" e só aparece na PDP depois de aprovada pela loja.
 */
export async function POST(request: NextRequest) {
  const rate = checkStoreRateLimit(`review:${getClientIp(request)}`, 10, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas seguidas. Aguarde alguns minutos.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const orderCode = safeOrderCode(String(body?.orderCode ?? ""));
  const orderItemId = String(body?.orderItemId ?? "");
  if (!body || !orderCode || !UUID.test(orderItemId)) {
    return NextResponse.json({ error: reviewErrorMessage("order_not_found"), code: "order_not_found" }, { status: 400 });
  }

  const draft = validateReviewDraft({
    rating: body.rating,
    title: body.title,
    body: body.body,
    authorDisplayName: body.authorDisplayName,
  });
  if (!draft.ok) {
    return NextResponse.json({ error: "Confira os campos destacados.", code: "review_invalid", fields: draft.errors }, { status: 400 });
  }

  const meta = await getStoreOrderAccessMetadata(orderCode);
  const cookieValue = meta ? request.cookies.get(orderAccessCookieName(meta.order_code))?.value : undefined;
  if (
    !meta ||
    !meta.access_token_hash ||
    !hasValidOrderAccessCookie({
      orderCode: meta.order_code,
      accessTokenHash: meta.access_token_hash,
      customerEmail: meta.customer_email,
      cookieValue,
    })
  ) {
    // Mesma resposta para pedido inexistente e sem acesso: não confirma que o código existe.
    return NextResponse.json({ error: reviewErrorMessage("order_not_found"), code: "order_not_found" }, { status: 404 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: reviewErrorMessage("unavailable"), code: "service_unavailable" }, { status: 503 });
  }

  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: { message?: string; code?: string } | null }>)(
    "store_submit_review",
    {
      p_order_code: meta.order_code,
      // O acesso já foi conferido acima (token bruto ou e-mail verificado); o banco confere de novo.
      p_access_token_hash: meta.access_token_hash,
      p_order_item_id: orderItemId,
      p_rating: draft.value.rating,
      p_title: draft.value.title,
      p_body: draft.value.body,
      p_author_display_name: draft.value.authorDisplayName,
    },
  );

  if (error || !data) {
    const message = String(error?.message ?? "");
    const code = Object.keys(KNOWN_ERRORS).find((k) => message.includes(k));
    if (code) {
      return NextResponse.json({ error: reviewErrorMessage(code), code }, { status: KNOWN_ERRORS[code] });
    }
    log("error", "store.reviews.submit_failed", { message, code: error?.code });
    return NextResponse.json({ error: reviewErrorMessage("unavailable"), code: "service_unavailable" }, { status: 503 });
  }

  return NextResponse.json({ ok: true, status: "pending" }, { status: 201 });
}

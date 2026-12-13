import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { parseClientEventRequest } from "@/lib/analytics/events";
import { serverMayRecordMeasurement } from "@/lib/analytics/consent";
import { recordClientFunnelEvent } from "@/lib/analytics/server";

/**
 * Eventos de funil do navegador (L5): `view_item`, `add_to_cart`, `begin_checkout`.
 * `purchase` não entra por aqui: nasce no webhook, na aprovação do pagamento.
 *
 * Respostas: 204 gravado ou descartado de propósito (sem medição permitida, robô, repetido);
 * 400 corpo fora do contrato; 413 corpo grande; 429 excesso; 503 banco indisponível.
 * Nada aqui guarda IP, nome ou e-mail: só a sessão pseudônima gerada no navegador.
 */

const MAX_BODY_BYTES = 8 * 1024;
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|embedly|monitor/i;

const noContent = (reason: string) =>
  new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Funnel-Result": reason } });

export async function POST(request: NextRequest) {
  const rate = checkStoreRateLimit(`events:${getClientIp(request)}`, 120, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Muitos eventos em pouco tempo.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Evento grande demais.", code: "payload_too_large" }, { status: 413 });
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Evento grande demais.", code: "payload_too_large" }, { status: 413 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Corpo do evento inválido.", code: "invalid_body" }, { status: 400 });
  }

  const parsed = parseClientEventRequest(raw);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.message, code: parsed.code }, { status: 400 });
  }

  // Segunda trava: o navegador já não envia sem medição, mas a escolha gravada no cookie manda.
  const allowed = serverMayRecordMeasurement({
    cookieHeader: request.headers.get("cookie"),
    secGpc: request.headers.get("sec-gpc"),
    now: new Date(),
  });
  if (!allowed) return noContent("consent_refused");
  if (BOT_UA.test(request.headers.get("user-agent") ?? "")) return noContent("bot");

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Medição indisponível neste ambiente.", code: "analytics_unavailable" },
      { status: 503 },
    );
  }

  const result = await recordClientFunnelEvent(supabase, parsed.value);
  if (result.stored) return noContent("stored");
  if (result.reason === "product_unavailable") return noContent("product_unavailable");
  return NextResponse.json({ error: "Não foi possível registrar o evento.", code: result.reason }, { status: 503 });
}

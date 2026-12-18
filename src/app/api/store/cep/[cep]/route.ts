// Endereço pelo CEP (L4). O navegador não fala com o ViaCEP direto porque a CSP da loja só libera
// connect-src 'self' (e o Supabase); a consulta passa por aqui, com cache de 1 dia.
import { NextResponse, type NextRequest } from "next/server";
import { log } from "@/lib/observability/log";
import { parseViaCepResponse } from "@/lib/commerce/checkout-form";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";

export async function GET(request: NextRequest, context: { params: Promise<{ cep: string }> }) {
  const { cep } = await context.params;
  const clean = String(cep || "").replace(/\D/g, "");
  if (clean.length !== 8 || /^0{8}$/.test(clean)) {
    return NextResponse.json({ ok: false, code: "invalid_cep", error: "O CEP tem 8 números." }, { status: 400 });
  }

  const rate = checkStoreRateLimit(`cep:${getClientIp(request)}`, 40, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, code: "rate_limited", error: "Muitas consultas. Aguarde alguns instantes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  try {
    const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      log("warn", "store.cep.provider_status", { status: res.status });
      return NextResponse.json({ ok: false, code: "provider_unavailable" }, { status: 502 });
    }
    const parsed = parseViaCepResponse(await res.json().catch(() => null));
    if (!parsed.ok) {
      return NextResponse.json(
        { ok: false, code: "not_found" },
        { status: 404, headers: { "Cache-Control": "public, max-age=3600" } },
      );
    }
    return NextResponse.json(parsed, { headers: { "Cache-Control": "public, max-age=86400" } });
  } catch (err) {
    log("warn", "store.cep.provider_error", { error: String(err) });
    return NextResponse.json({ ok: false, code: "provider_unavailable" }, { status: 502 });
  }
}

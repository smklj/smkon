// L4 — resposta das rotas de download. O comprador chega aqui clicando num link (e-mail ou página
// do pedido), então erro e instrução viram uma página legível, não JSON cru.
import { NextResponse } from "next/server";
import type { OpenDeliveryResult } from "@/lib/store/digital-delivery-service";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function page(title: string, body: string, status: number, orderCode?: string): NextResponse {
  const back = orderCode
    ? `<a href="/loja/pedido/${encodeURIComponent(orderCode)}">Ver o pedido ${escapeHtml(orderCode)}</a>`
    : `<a href="/loja/rastrear">Consultar pedido</a>`;
  const html =
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">` +
    `<title>${escapeHtml(title)} · SMKON</title>` +
    `<style>body{margin:0;background:#0b0b0c;color:#f4f4f5;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}` +
    `main{max-width:560px;margin:0 auto;padding:56px 20px}h1{font-size:1.4rem;margin:0 0 12px;letter-spacing:-.01em}` +
    `p{color:#d4d4d8;margin:0 0 16px;white-space:pre-line}a{color:#fff;font-weight:600}` +
    `.k{font-size:.75rem;letter-spacing:.08em;text-transform:uppercase;color:#a1a1aa;margin-bottom:8px}</style></head>` +
    `<body><main><div class="k">SMKON · Entrega digital</div><h1>${escapeHtml(title)}</h1>${body}<p>${back}</p></main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

export function deliveryResponse(result: OpenDeliveryResult): NextResponse {
  if (result.ok && result.kind === "redirect") {
    const res = NextResponse.redirect(result.url, 302);
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  }
  if (result.ok && result.kind === "instructions") {
    return page(result.productName, `<p>${escapeHtml(result.text)}</p>`, 200, result.orderCode);
  }
  const titles: Record<string, string> = {
    payment_required: "Pagamento ainda não confirmado",
    refunded: "Acesso encerrado",
    revoked: "Acesso revogado",
    expired: "Link expirado",
    limit_reached: "Limite de acessos atingido",
    not_found: "Link não encontrado",
    unavailable: "Material indisponível no momento",
    concurrent_limit: "Tente de novo",
    service_unavailable: "Serviço indisponível",
  };
  return page(titles[result.code] ?? "Não foi possível abrir", `<p>${escapeHtml(result.message)}</p>`, result.status);
}

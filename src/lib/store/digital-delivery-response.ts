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

// A CSP da loja exige nonce em <style>; atributo style é permitido (style-src-attr), então o
// visual vai inline em cada elemento.
const S = {
  body: "margin:0;background:#0b0b0c;color:#f4f4f5;font:16px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif",
  main: "max-width:560px;margin:0 auto;padding:56px 20px",
  kicker: "font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#a1a1aa;margin-bottom:8px",
  h1: "font-size:22px;margin:0 0 12px;letter-spacing:-.01em",
  p: "color:#d4d4d8;margin:0 0 16px;white-space:pre-line",
  a: "color:#fff;font-weight:600",
  button: "min-height:48px;padding:0 20px;border:0;border-radius:8px;background:#fff;color:#0a0a0a;font:600 16px system-ui,sans-serif;cursor:pointer",
};

function para(text: string): string {
  return `<p style="${S.p}">${escapeHtml(text)}</p>`;
}

function page(title: string, body: string, status: number, orderCode?: string): NextResponse {
  const back = orderCode
    ? `<a style="${S.a}" href="/loja/pedido/${encodeURIComponent(orderCode)}">Ver o pedido ${escapeHtml(orderCode)}</a>`
    : `<a style="${S.a}" href="/loja/rastrear">Consultar pedido</a>`;
  const html =
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">` +
    `<title>${escapeHtml(title)} · SMKON</title></head>` +
    `<body style="${S.body}"><main style="${S.main}"><div style="${S.kicker}">SMKON · Entrega digital</div>` +
    `<h1 style="${S.h1}">${escapeHtml(title)}</h1>${body}<p style="${S.p}">${back}</p></main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

/**
 * Link do e-mail aberto com GET: só mostra o botão. O acesso é contado no POST, para que
 * verificadores de link (Outlook Safe Links, prévias) não gastem os acessos do comprador.
 */
export function downloadConfirmPage(actionPath: string): NextResponse {
  return page(
    "Seu download está pronto",
    para("Toque no botão para baixar. Cada toque conta um dos acessos do link.") +
      `<form method="post" action="${escapeHtml(actionPath)}" style="margin:0 0 24px"><button type="submit" style="${S.button}">Baixar arquivo</button></form>`,
    200,
  );
}

export function deliveryResponse(result: OpenDeliveryResult, redirectStatus: 302 | 303 = 302): NextResponse {
  if (result.ok && result.kind === "redirect") {
    const res = NextResponse.redirect(result.url, redirectStatus);
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  }
  if (result.ok && result.kind === "instructions") {
    return page(result.productName, para(result.text), 200, result.orderCode);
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
  return page(titles[result.code] ?? "Não foi possível abrir", para(result.message), result.status);
}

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
  body: "margin:0;background:#FAF8F3;color:#26231D;font:16px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif",
  main: "max-width:560px;margin:48px auto;padding:36px 28px;background:#FFFFFF;border:1px solid #E5DED0;border-radius:16px;box-shadow:0 16px 40px -24px rgba(72,56,25,0.18)",
  kicker: "font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#80611F;margin-bottom:10px",
  h1: "font-size:24px;font-weight:600;margin:0 0 14px;letter-spacing:-.02em;color:#17140F",
  p: "color:#5A5347;margin:0 0 18px;white-space:pre-line",
  a: "color:#80611F;font-weight:600;text-underline-offset:3px",
  button: "min-height:48px;padding:0 24px;border:1px solid #17140F;border-radius:999px;background:#17140F;color:#FAF8F3;font:600 15px system-ui,sans-serif;cursor:pointer",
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

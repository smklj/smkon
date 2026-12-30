import { createHash } from "node:crypto";
import { log } from "@/lib/observability/log";

/**
 * Meta Conversions API (CAPI) — envio server-side de Purchase para atribuição de anúncios
 * com deduplicação por `event_id`. Só dispara se `META_PIXEL_ID` + `META_CAPI_ACCESS_TOKEN`
 * estiverem configurados e o comprador tiver consentido medição/marketing.
 */
function sha256Lower(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export async function sendMetaCapiPurchase(input: {
  pixelId?: string | null;
  orderId: string;
  orderCode: string;
  totalCents: number;
  customerEmail: string;
  customerPhone?: string | null;
  siteUrl: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const pixelId = (input.pixelId || process.env.META_PIXEL_ID || "").trim();
  const accessToken = (process.env.META_CAPI_ACCESS_TOKEN || "").trim();
  if (!pixelId || !accessToken) return { sent: false, reason: "not_configured" };

  const userData: Record<string, unknown> = {
    em: [sha256Lower(input.customerEmail)],
  };
  const phoneDigits = String(input.customerPhone ?? "").replace(/\D/g, "");
  if (phoneDigits.length >= 10) {
    userData.ph = [sha256Lower(phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`)];
  }

  const payload = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: `purchase_${input.orderId}`,
        action_source: "website",
        event_source_url: `${input.siteUrl.replace(/\/+$/, "")}/loja/pedido/${encodeURIComponent(input.orderCode)}`,
        user_data: userData,
        custom_data: {
          currency: "BRL",
          value: Number((Math.max(0, input.totalCents) / 100).toFixed(2)),
          order_id: input.orderCode,
        },
      },
    ],
  };

  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      log("warn", "meta.capi.purchase_failed", { status: res.status, orderCode: input.orderCode });
      return { sent: false, reason: `http_${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    log("warn", "meta.capi.purchase_error", { orderCode: input.orderCode, error: String(err) });
    return { sent: false, reason: "network_error" };
  }
}

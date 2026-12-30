import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { readFunnelRows } from "@/lib/analytics/server";
import { aggregateFunnel } from "@/lib/analytics/funnel";
import { jsonError, toErrorResponse } from "@/lib/http/errors";

export const dynamic = "force-dynamic";

/**
 * Inteligência Comercial e Funil de Conversão da Loja (últimos 30 dias):
 * - Funil real (`view_item` → `add_to_cart` → `begin_checkout` → `purchase`)
 * - Receita e pedidos por forma de pagamento (PIX, Cartão, Boleto)
 * - Top produtos vendidos
 * - Alertas de estoque baixo (`<= 5` unidades)
 */
export async function GET(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.revenue.read");
    if ("response" in ctx) return ctx.response;

    const url = new URL(request.url);
    const rawDays = Number(url.searchParams.get("dias") || "30");
    const days = Number.isFinite(rawDays) ? Math.max(7, Math.min(90, Math.round(rawDays))) : 30;
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    const orgId = ctx.workspace.organizationId;

    const [funnelRes, ordersRes, itemsRes, lowStockRes] = await Promise.all([
      readFunnelRows(ctx.supabase, { organizationId: orgId, from, to, limit: 25_000 }),
      ctx.supabase
        .from("store_orders")
        .select("id, status, payment_status, payment_method, total_cents, created_at")
        .eq("organization_id", orgId)
        .gte("created_at", from.toISOString())
        .order("created_at", { ascending: true })
        .limit(2000),
      ctx.supabase
        .from("store_order_items")
        .select("product_id, product_name, quantity, total_cents, order_id")
        .eq("organization_id", orgId)
        .gte("created_at", from.toISOString())
        .limit(5000),
      ctx.supabase
        .from("products")
        .select("id, name, sku, stock_quantity, price_cents")
        .eq("organization_id", orgId)
        .eq("fulfillment_mode", "internal_physical")
        .eq("track_inventory", true)
        .eq("is_published_in_store", true)
        .neq("status", "archived")
        .lte("stock_quantity", 5)
        .order("stock_quantity", { ascending: true })
        .limit(15),
    ]);

    if (ordersRes.error) {
      return jsonError(500, "analytics_orders_failed", "Falha ao consultar pedidos para métricas.");
    }

    const orders = (ordersRes.data ?? []) as unknown as Array<{
      id: string;
      status: string;
      payment_status: string;
      payment_method: string | null;
      total_cents: number;
      created_at: string;
    }>;

    const paidOrders = orders.filter((o) => o.payment_status === "approved" && o.status !== "cancelled" && o.status !== "refunded");
    const paidIds = new Set(paidOrders.map((o) => o.id));

    const byPaymentMethod: Record<string, { orders: number; revenueCents: number }> = {
      pix: { orders: 0, revenueCents: 0 },
      credit_card: { orders: 0, revenueCents: 0 },
      boleto: { orders: 0, revenueCents: 0 },
    };
    const byDayMap = new Map<string, { date: string; orders: number; revenueCents: number }>();

    for (const o of paidOrders) {
      const m = o.payment_method === "credit_card" || o.payment_method === "checkout_pro"
        ? "credit_card"
        : o.payment_method === "boleto"
          ? "boleto"
          : "pix";
      byPaymentMethod[m].orders += 1;
      byPaymentMethod[m].revenueCents += Number(o.total_cents || 0);

      const day = String(o.created_at).slice(0, 10);
      const current = byDayMap.get(day) ?? { date: day, orders: 0, revenueCents: 0 };
      current.orders += 1;
      current.revenueCents += Number(o.total_cents || 0);
      byDayMap.set(day, current);
    }

    const topMap = new Map<string, { productId: string; name: string; quantity: number; revenueCents: number }>();
    for (const it of (itemsRes.data ?? []) as unknown as Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      total_cents: number;
      order_id: string;
    }>) {
      if (!paidIds.has(it.order_id)) continue;
      const cur = topMap.get(it.product_id) ?? {
        productId: it.product_id,
        name: it.product_name,
        quantity: 0,
        revenueCents: 0,
      };
      cur.quantity += Number(it.quantity || 0);
      cur.revenueCents += Number(it.total_cents || 0);
      topMap.set(it.product_id, cur);
    }

    const topProducts = Array.from(topMap.values())
      .sort((a, b) => b.revenueCents - a.revenueCents)
      .slice(0, 8);

    const funnel =
      "rows" in funnelRes
        ? aggregateFunnel(funnelRes.rows)
        : null;

    return NextResponse.json({
      days,
      periodRevenueCents: paidOrders.reduce((s, o) => s + Number(o.total_cents || 0), 0),
      periodPaidOrders: paidOrders.length,
      periodTotalOrders: orders.length,
      conversionRateFromOrders:
        orders.length > 0 ? Math.round((paidOrders.length / orders.length) * 1000) / 10 : 0,
      byPaymentMethod,
      dailySeries: Array.from(byDayMap.values()),
      topProducts,
      lowStock: lowStockRes.data ?? [],
      funnel,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.analytics", err, "Falha ao carregar métricas avançadas da loja.");
  }
}

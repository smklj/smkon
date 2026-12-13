import { NextResponse } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { orderUpdateErrorMessage, validateOrderUpdate, type OrderSnapshot } from "@/lib/admin/order-status";
import {
  ADMIN_ORDER_LIST_LIMIT,
  mapAdminOrderRow,
  mapOrderSummary,
  withoutCustomer,
} from "@/lib/admin/store-orders";

/**
 * Pedidos da Loja no Painel. Tudo com a sessão do usuário (RLS + funções do banco que conferem
 * o papel): o painel não usa service role para pedido. Status e rastreio só mudam por
 * `store_admin_update_order`; pagamento e reembolso só pelo provedor (`store_confirm_payment`).
 *
 * Permissões (A2): ler `store.orders.read` (dono, administrador, atendente, financeiro); mudar
 * `store.orders.update` (dono, administrador, atendente). Nome/e-mail do cliente só com
 * `store.customers.read`; receita do resumo só com `store.revenue.read` (o banco já devolve nula).
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export async function GET() {
  try {
    const ctx = await requirePanelPermission("store.orders.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;

    // A2: a lista vem de store_admin_list_orders (confere store.orders.read e só devolve nome/e-mail
    // do cliente com store.customers.read). A leitura direta de store_orders exige customers.read.
    const untyped = ctx.supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
    };
    const [list, summary] = await Promise.all([
      untyped.rpc("store_admin_list_orders", { p_organization_id: organizationId, p_limit: ADMIN_ORDER_LIST_LIMIT }),
      ctx.supabase.rpc("store_admin_order_summary", { p_organization_id: organizationId }),
    ]);

    if (list.error) throw list.error;
    if (summary.error) throw summary.error;

    const rows = (list.data ?? []) as unknown as Record<string, unknown>[];
    const summaryRow = Array.isArray(summary.data) ? (summary.data[0] as Record<string, unknown> | undefined) : undefined;

    const showCustomer = ctx.can("store.customers.read");
    return NextResponse.json({
      orders: rows.map(mapAdminOrderRow).map((order) => (showCustomer ? order : withoutCustomer(order))),
      summary: mapOrderSummary(summaryRow),
      listLimit: ADMIN_ORDER_LIST_LIMIT,
      access: {
        customers: showCustomer,
        revenue: ctx.can("store.revenue.read"),
        update: ctx.can("store.orders.update"),
      },
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.get", err, "Falha ao consultar pedidos da loja.");
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.orders.update");
    if ("response" in ctx) return ctx.response;

    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return jsonError(400, "invalid_input", "Corpo da requisição inválido.");
    }
    const input = body as Record<string, unknown>;
    const orderId = optionalString(input.orderId);
    if (!orderId || !UUID_RE.test(orderId)) return jsonError(400, "missing_order_id", "ID do pedido é obrigatório.");

    // Estado atual lido com a sessão (RLS): pedido de outra organização não aparece.
    const current = await ctx.supabase
      .from("store_orders")
      .select("id, status, payment_status, has_physical_items, tracking_code" as string)
      .eq("id", orderId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const snapshot = current.data as unknown as OrderSnapshot;
    const check = validateOrderUpdate(snapshot, {
      toStatus: optionalString(input.status),
      reason: optionalString(input.reason),
      trackingCode: optionalString(input.trackingCode),
      trackingUrl: optionalString(input.trackingUrl),
    });
    if (!check.ok) return jsonError(422, check.code, check.message);

    // O banco aplica as mesmas regras de novo, com o papel lido de organization_members.
    const { data, error } = await ctx.supabase.rpc("store_admin_update_order", {
      p_order_id: orderId,
      p_to_status: check.value.toStatus,
      p_reason: check.value.reason,
      p_tracking_code: check.value.trackingCode,
      p_tracking_url: check.value.trackingUrl,
    });
    if (error) {
      const code = error.message?.trim() ?? "";
      const message = orderUpdateErrorMessage(code);
      if (message) return jsonError(422, code, message);
      throw error;
    }

    return NextResponse.json({ result: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.patch", err, "Falha ao atualizar pedido.");
  }
}

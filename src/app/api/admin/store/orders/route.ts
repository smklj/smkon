import { NextResponse } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { orderUpdateErrorMessage, validateOrderUpdate, type OrderSnapshot } from "@/lib/admin/order-status";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import {
  ADMIN_ORDER_LIST_LIMIT,
  ORDER_TABLE_SPEC,
  isMissingFunction,
  lastPageIfBeyond,
  mapAdminOrderRow,
  mapOrderSearch,
  mapOrderSummary,
  orderSearchArgs,
  orderSearchErrorMessage,
  withoutCustomer,
  type AdminStoreOrder,
} from "@/lib/admin/store-orders";
import { pageInfo, parseTableState } from "@/lib/admin/table";
import { log } from "@/lib/observability/log";
import { sendStoreEmail } from "@/lib/store/email";
import { buildOrderShippedEmail } from "@/lib/store/order-emails";
import { siteBaseUrl } from "@/lib/store/digital-delivery-service";
import { getStoreSettings } from "@/lib/store/repository";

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

type RpcResult = { data: unknown; error: { message?: string; code?: string } | null };

/**
 * GET: uma página da tabela de pedidos (A3). Parâmetros da URL validados por
 * `ORDER_TABLE_SPEC` (`q`, `status`, `pagamento`, `tipo`, `de`, `ate`, `ordem`, `dir`, `pagina`,
 * `por`); inválido = 400 com o campo. Busca por nome/e-mail só para quem lê clientes (o banco
 * confere de novo). Sem a migration 20261213064700 no ambiente, devolve os 100 mais recentes
 * com `degraded: true` e a tela avisa que busca e filtros estão indisponíveis.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.orders.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;

    const parsed = parseTableState(ORDER_TABLE_SPEC, new URL(request.url).searchParams, { strict: true });
    if (!parsed.ok) return Response.json({ error: parsed.message, code: "invalid_table_query", field: parsed.field }, { status: 400 });
    const state = parsed.value;

    const untyped = ctx.supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
    };
    const [search, summary] = await Promise.all([
      untyped.rpc("store_admin_search_orders", orderSearchArgs(organizationId, state)),
      ctx.supabase.rpc("store_admin_order_summary", { p_organization_id: organizationId }),
    ]);
    if (summary.error) throw summary.error;

    const showCustomer = ctx.can("store.customers.read");
    const hide = (orders: AdminStoreOrder[]) => (showCustomer ? orders : orders.map(withoutCustomer));
    const summaryRow = Array.isArray(summary.data) ? (summary.data[0] as Record<string, unknown> | undefined) : undefined;
    const access = {
      customers: showCustomer,
      revenue: ctx.can("store.revenue.read"),
      update: ctx.can("store.orders.update"),
    };

    if (search.error && isMissingFunction(search.error)) {
      // Contingência honesta: a lista antiga (A2) sem busca, filtro nem paginação.
      log("warn", "api.admin.store.orders.search_unavailable", { organizationId, code: search.error.code ?? null });
      const list = await untyped.rpc("store_admin_list_orders", { p_organization_id: organizationId, p_limit: ADMIN_ORDER_LIST_LIMIT });
      if (list.error) throw list.error;
      const rows = (Array.isArray(list.data) ? list.data : []) as Record<string, unknown>[];
      const orders = hide(rows.map(mapAdminOrderRow));
      return NextResponse.json({
        orders,
        page: pageInfo(orders.length, 1, Math.max(orders.length, 1)),
        summary: mapOrderSummary(summaryRow),
        degraded: true,
        listLimit: ADMIN_ORDER_LIST_LIMIT,
        access,
      });
    }
    if (search.error) {
      const message = orderSearchErrorMessage(search.error.message?.trim() ?? "");
      if (message) return jsonError(400, "invalid_table_query", message);
      throw search.error;
    }

    let result = mapOrderSearch(search.data);
    let page = state.page;
    // Página além da última (filtro mudou, pedido cancelado saiu do filtro…): mostra a última.
    const last = result.orders.length === 0 ? lastPageIfBeyond(result.total, state) : null;
    if (last !== null) {
      const retry = await untyped.rpc("store_admin_search_orders", orderSearchArgs(organizationId, state, last));
      if (retry.error) throw retry.error;
      result = mapOrderSearch(retry.data);
      page = last;
    }

    return NextResponse.json({
      orders: hide(result.orders),
      page: pageInfo(result.total, page, state.pageSize),
      summary: mapOrderSummary(summaryRow),
      degraded: false,
      access,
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
      .select("id, order_code, customer_name, customer_email, status, payment_status, has_physical_items, tracking_code, tracking_url" as string)
      .eq("id", orderId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const currentRow = current.data as unknown as OrderSnapshot & {
      order_code?: string;
      customer_name?: string;
      customer_email?: string;
      tracking_url?: string | null;
    };
    const snapshot: OrderSnapshot = currentRow;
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

    if (check.value.toStatus === "cancelled") {
      revalidateStorefront();
    }

    if (
      (check.value.toStatus === "shipped" || (check.value.trackingCode && check.value.trackingCode !== snapshot.tracking_code)) &&
      currentRow.order_code &&
      currentRow.customer_email
    ) {
      const storeSettings = await getStoreSettings(ctx.workspace.organizationId).catch(() => null);
      await sendStoreEmail({
        to: currentRow.customer_email,
        ...buildOrderShippedEmail({
          storeName: storeSettings?.store_name || "SMKON Loja",
          orderCode: currentRow.order_code,
          customerName: currentRow.customer_name || "Cliente",
          trackingCode: check.value.trackingCode || snapshot.tracking_code || null,
          trackingUrl: check.value.trackingUrl || currentRow.tracking_url || null,
          siteUrl: siteBaseUrl(),
        }),
      }).catch((err) => {
        log("warn", "api.admin.store.orders.shipped_email_failed", { orderCode: currentRow.order_code, error: String(err) });
      });
    }

    return NextResponse.json({ result: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.patch", err, "Falha ao atualizar pedido.");
  }
}

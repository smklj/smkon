import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { orderUpdateErrorMessage, validateOrderUpdate, type OrderSnapshot } from "@/lib/admin/order-status";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import {
  ADMIN_ORDER_COLUMNS,
  ADMIN_ORDER_LIST_LIMIT,
  mapAdminOrderRow,
  mapOrderSummary,
} from "@/lib/admin/store-orders";

/**
 * Pedidos da Loja no Painel. Tudo com a sessão do usuário (RLS + funções do banco que conferem
 * o papel): o painel não usa service role para pedido. Status e rastreio só mudam por
 * `store_admin_update_order`; pagamento e reembolso só pelo provedor (`store_confirm_payment`).
 */
async function authContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  if (!isAdmin) return { response: jsonError(403, "forbidden", "Acesso restrito a administradores.") } as const;

  return { supabase, workspace } as const;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export async function GET(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;

    const url = new URL(request.url);
    const search = (url.searchParams.get("q") || "").trim().slice(0, 80);
    const statusFilter = (url.searchParams.get("status") || "").trim();
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(
      ADMIN_ORDER_LIST_LIMIT,
      Math.max(1, Number.parseInt(url.searchParams.get("pageSize") || "30", 10) || 30),
    );
    const offset = (page - 1) * pageSize;

    let ordersQuery = ctx.supabase
      .from("store_orders")
      .select(ADMIN_ORDER_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId);

    if (["pending_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "refunded"].includes(statusFilter)) {
      ordersQuery = ordersQuery.eq("status", statusFilter);
    }
    if (search) {
      const safe = search.replace(/[%_,()]/g, "");
      if (safe) {
        ordersQuery = ordersQuery.or(`order_code.ilike.%${safe}%,customer_name.ilike.%${safe}%,customer_email.ilike.%${safe}%`);
      }
    }

    const [list, summary] = await Promise.all([
      ordersQuery.order("created_at", { ascending: false }).range(offset, offset + pageSize - 1),
      ctx.supabase.rpc("store_admin_order_summary", { p_organization_id: organizationId }),
    ]);

    if (list.error) throw list.error;
    if (summary.error) throw summary.error;

    const rows = (list.data ?? []) as unknown as Record<string, unknown>[];
    const summaryRow = Array.isArray(summary.data) ? (summary.data[0] as Record<string, unknown> | undefined) : undefined;

    return NextResponse.json({
      orders: rows.map(mapAdminOrderRow),
      total: list.count ?? rows.length,
      page,
      pageSize,
      summary: mapOrderSummary(summaryRow),
      listLimit: ADMIN_ORDER_LIST_LIMIT,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.get", err, "Falha ao consultar pedidos da loja.");
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await authContext();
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
      .select("id, status, payment_status, has_physical_items, tracking_code")
      .eq("id", orderId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const snapshot: OrderSnapshot = current.data;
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

    return NextResponse.json({ result: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.patch", err, "Falha ao atualizar pedido.");
  }
}

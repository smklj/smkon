/**
 * Harness visual das tabelas da Gestão da Loja (Agendamento 2 · A3): renderiza o StoreAdminClient
 * real com o CSS do app, sem login. As rotas /api/admin/store/* são simuladas no navegador:
 * - pedidos: valida a URL com o MESMO parseTableState(ORDER_TABLE_SPEC, strict) da rota e aplica
 *   busca/filtros/ordem/página como store_admin_search_orders (a função do banco tem teste SQL próprio);
 * - produtos e cupons: listas inteiras, como as rotas reais.
 * Cenários (?cenario=): cheio (dono), financeiro, vazio, erro, degradado.
 */
import "../../../../src/app/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { StoreAdminClient } from "@/app/(app)/admin/loja/StoreAdminClient";
import { PageHeader } from "@/components/ui/PageHeader";
import { ORDER_STATUSES } from "@/lib/admin/order-status";
import { ORDER_TABLE_SPEC, mapAdminOrderRow, mapOrderSummary, orderSearchArgs, withoutCustomer } from "@/lib/admin/store-orders";
import { matchesSearch, pageInfo, parseTableState } from "@/lib/admin/table";
import type { StoreSettings } from "@/lib/store/types";

const query = new URLSearchParams(location.search);
const scenario = query.get("cenario") ?? "cheio";
const role = scenario === "financeiro" ? "finance" : "owner";

const NAMES = ["João da Silva", "Maria Souza", "Ana Beatriz Conceição Albuquerque de Oliveira", "Carlos Lima", "Beatriz Rocha", "Daniel Alves", "Fernanda Gonçalves"];
const STATUS_CYCLE = ["pending_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "paid"] as const;
const PAYMENT_FOR: Record<string, string> = {
  pending_payment: "pending",
  paid: "approved",
  preparing: "approved",
  shipped: "approved",
  delivered: "approved",
  cancelled: "cancelled",
  refunded: "refunded",
};

type Row = Record<string, unknown> & { order_code: string; status: string; total_cents: number; created_at: string; customer_name: string; customer_email: string; has_physical_items: boolean };

const ORDERS: Row[] = Array.from({ length: 63 }, (_, index) => {
  const status = STATUS_CYCLE[index % STATUS_CYCLE.length];
  const name = NAMES[index % NAMES.length];
  const physical = index % 3 !== 0;
  return {
    id: `a3000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    order_code: `SMK-A3PED${String(index + 1).padStart(3, "0")}`,
    status,
    payment_status: PAYMENT_FOR[status],
    payment_method: index % 2 ? "pix" : "credit_card",
    has_physical_items: physical,
    has_digital_items: !physical || index % 5 === 0,
    customer_name: name,
    customer_email: `${name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}.cliente.com.nome.bem.comprido${index}@exemplo.com.br`,
    total_cents: 1990 + ((index * 7919) % 250000),
    currency: "BRL",
    tracking_code: status === "shipped" || status === "delivered" ? `BR${String(100000000 + index * 37)}XYZ` : null,
    tracking_url: null,
    shipping_carrier: physical ? "Correios" : null,
    shipping_service_name: physical ? "PAC" : null,
    shipping_status: "pending_dispatch",
    created_at: new Date(Date.UTC(2026, 11, 13, 2, 30) - index * 5.3 * 3600_000).toISOString(),
    updated_at: new Date(Date.UTC(2026, 11, 13, 2, 30)).toISOString(),
  };
});


function searchOrders(params: URLSearchParams) {
  const parsed = parseTableState(ORDER_TABLE_SPEC, params, { strict: true });
  if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.message, code: "invalid_table_query", field: parsed.field }), { status: 400 });
  const args = orderSearchArgs("org-harness", parsed.value);
  const customers = role !== "finance";
  let rows = ORDERS.filter((order) => {
    if (args.p_status && order.status !== args.p_status) return false;
    if (args.p_payment_status && order.payment_status !== args.p_payment_status) return false;
    if (args.p_fulfillment === "physical" && !order.has_physical_items) return false;
    if (args.p_fulfillment === "digital" && order.has_physical_items) return false;
    if (args.p_from && order.created_at < args.p_from) return false;
    if (args.p_to && order.created_at >= args.p_to) return false;
    // Mesma regra do banco: palavras em qualquer ordem, sem acento; cliente só para quem lê clientes.
    if (args.p_query && !matchesSearch(customers ? `${order.order_code} ${order.customer_name} ${order.customer_email}` : order.order_code, args.p_query)) return false;
    return true;
  });
  const lifecycle = (status: string) => (ORDER_STATUSES as readonly string[]).indexOf(status);
  const key = (order: Row): number | string =>
    args.p_sort === "total_cents" ? order.total_cents : args.p_sort === "order_code" ? order.order_code : args.p_sort === "status" ? lifecycle(order.status) : order.created_at;
  rows = [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const cmp = ka < kb ? -1 : ka > kb ? 1 : 0;
    return (args.p_direction === "asc" ? cmp : -cmp) || (a.created_at < b.created_at ? 1 : -1);
  });
  const info = pageInfo(rows.length, parsed.value.page, parsed.value.pageSize);
  // Mesmo mapeamento e mesma redação da rota real.
  const page = rows
    .slice(info.offset, info.offset + parsed.value.pageSize)
    .map(mapAdminOrderRow)
    .map((order) => (customers ? order : withoutCustomer(order)));
  const approved = ORDERS.filter((order) => order.payment_status === "approved");
  const summary = mapOrderSummary({
    total_orders: ORDERS.length,
    pending_payment_orders: ORDERS.filter((order) => order.status === "pending_payment").length,
    approved_orders: approved.length,
    approved_revenue_cents: approved.reduce((sum, order) => sum + order.total_cents, 0),
    cancelled_orders: ORDERS.filter((order) => order.status === "cancelled").length,
    refunded_orders: 0,
    awaiting_dispatch_orders: 0,
  });
  return new Response(JSON.stringify({ orders: page, page: info, summary, degraded: false }), { status: 200 });
}

const PRODUCTS = Array.from({ length: 31 }, (_, index) => {
  const modes = ["internal_physical", "internal_digital", "external_affiliate"];
  const mode = modes[index % 3];
  return {
    id: `p3000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    name: index === 2 ? "Kit organizador de cabos magnético com 12 presilhas, base adesiva e acabamento fosco premium" : `${["Caneca térmica", "Curso de edição", "Fone Bluetooth", "Luminária", "Mochila"][index % 5]} ${index + 1}`,
    slug: `produto-${index + 1}`,
    sku: mode === "internal_physical" ? `SKU-${1000 + index}` : null,
    category: ["Casa", "Cursos", "Tecnologia", "Escritório"][index % 4],
    subcategory: null,
    price_cents: 990 + ((index * 3571) % 90000),
    currency: "BRL",
    fulfillment_mode: mode,
    is_published_in_store: index % 4 !== 0,
    stock_quantity: mode === "internal_physical" ? (index * 7) % 40 : 0,
    track_inventory: mode === "internal_physical",
    variant_option_names: index % 6 === 1 ? ["Cor"] : [],
    updated_at: new Date(Date.UTC(2026, 11, 12, 18) - index * 86_400_000).toISOString(),
  };
});

const COUPONS = [
  { id: "c1", code: "NATAL10", description: "Campanha de Natal nas redes", discount_type: "percent", discount_value: 10, min_order_cents: 5000, max_uses: 200, used_count: 37, expires_at: "2026-12-25T23:59:59.000Z", active: true, created_at: "2026-12-01T12:00:00Z" },
  { id: "c2", code: "FRETE15", description: null, discount_type: "fixed", discount_value: 1500, min_order_cents: 0, max_uses: null, used_count: 1204, expires_at: null, active: true, created_at: "2026-11-20T12:00:00Z" },
  { id: "c3", code: "BLACKFRIDAY2026SUPERDESCONTO", description: "Encerrado em 30/11", discount_type: "percent", discount_value: 25, min_order_cents: 10000, max_uses: 500, used_count: 500, expires_at: "2026-11-30T23:59:59.000Z", active: true, created_at: "2026-11-10T12:00:00Z" },
  { id: "c4", code: "VOLTA5", description: "Recompra", discount_type: "percent", discount_value: 5, min_order_cents: 0, max_uses: 50, used_count: 3, expires_at: null, active: false, created_at: "2026-10-02T12:00:00Z" },
];

let failedOnce = false;
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, location.href);
  if (!url.pathname.startsWith("/api/admin/store/")) return realFetch(input, init);
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (url.pathname === "/api/admin/store/orders") {
    if (scenario === "erro" && !failedOnce) {
      failedOnce = true;
      return new Response(JSON.stringify({ error: "Falha ao consultar pedidos da loja.", code: "internal_error" }), { status: 500 });
    }
    if (scenario === "vazio") {
      return new Response(JSON.stringify({ orders: [], page: pageInfo(0, 1, 25), summary: mapOrderSummary(null), degraded: false }), { status: 200 });
    }
    if (scenario === "degradado") {
      const rows = ORDERS.slice(0, 12).map(mapAdminOrderRow);
      return new Response(JSON.stringify({ orders: rows, page: pageInfo(rows.length, 1, rows.length), summary: mapOrderSummary({ total_orders: 63 }), degraded: true }), { status: 200 });
    }
    return searchOrders(url.searchParams);
  }
  if (url.pathname === "/api/admin/store/products") {
    if (init?.method === "PATCH") return new Response(JSON.stringify({ ok: true }), { status: 200 });
    return new Response(JSON.stringify({ products: scenario === "vazio" ? [] : PRODUCTS }), { status: 200 });
  }
  if (url.pathname === "/api/admin/store/coupons") {
    return new Response(JSON.stringify({ coupons: scenario === "vazio" ? [] : COUPONS, checkedAt: Date.UTC(2026, 11, 13, 5, 47) }), { status: 200 });
  }
  return new Response(JSON.stringify({ error: "não simulado" }), { status: 404 });
};

const settings = {
  id: "s",
  organization_id: "org-harness",
  store_name: "SMKON",
  store_tagline: "",
  logo_url: null,
  hero_banners: [],
  announcement_bar: { enabled: false, text: "" },
  categories_nav: [],
  primary_color: "#000000",
  accent_color: "#ffffff",
  support_email: null,
  support_whatsapp: null,
  social_links: {},
  shipping_origin_cep: "01001000",
  free_shipping_min_cents: null,
  is_store_active: true,
  updated_at: "2026-12-12T00:00:00Z",
  payment_terms: {},
} as unknown as StoreSettings;

const tab = query.get("aba");
const parsed = parseTableState(ORDER_TABLE_SPEC, query, { strict: false });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="page" style={{ padding: "24px clamp(16px, 3vw, 40px)" }}>
      <PageHeader eyebrow="09 · Loja Virtual & Comercial" title="Gestão da Loja Virtual" description="Harness visual das tabelas (A3)." />
      <StoreAdminClient
        userRole={role}
        initialSettings={settings}
        initialTab={tab === "produtos" || tab === "cupons" || tab === "pedidos" || tab === "metricas" ? tab : null}
        initialOrderState={parsed.ok ? parsed.value : (undefined as never)}
      />
    </div>
  </StrictMode>,
);

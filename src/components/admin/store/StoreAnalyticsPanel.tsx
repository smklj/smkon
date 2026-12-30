"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCents, formatInteger } from "@/lib/admin/table";

type AnalyticsResponse = {
  days: number;
  periodRevenueCents: number;
  periodPaidOrders: number;
  periodTotalOrders: number;
  conversionRateFromOrders: number;
  byPaymentMethod: {
    pix: { orders: number; revenueCents: number };
    credit_card: { orders: number; revenueCents: number };
    boleto: { orders: number; revenueCents: number };
  };
  topProducts: Array<{ productId: string; name: string; quantity: number; revenueCents: number }>;
  lowStock: Array<{ id: string; name: string; sku: string | null; stock_quantity: number; price_cents: number }>;
  funnel: {
    overall?: {
      view_item?: number;
      add_to_cart?: number;
      begin_checkout?: number;
      purchase?: number;
    };
  } | null;
};

/**
 * Painel de Inteligência Comercial, Funil Real (`store_funnel_events`), mix de pagamentos,
 * top produtos, alertas de estoque baixo e exportação CSV.
 */
export function StoreAnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [exporting, setExporting] = useState<"orders" | "products" | null>(null);

  const load = useCallback(async (windowDays: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/store/analytics?dias=${windowDays}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as AnalyticsResponse & { error?: string };
      if (!res.ok) {
        setError(payload.error || "Não foi possível carregar as métricas avançadas.");
        return;
      }
      setData(payload);
    } catch {
      setError("Sem conexão ao carregar o funil comercial.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load(days);
    }, 0);
    return () => window.clearTimeout(t);
  }, [days, load]);

  const downloadCsv = async (kind: "orders" | "products") => {
    setExporting(kind);
    try {
      const endpoint = kind === "orders" ? "/api/admin/store/orders?por=100" : "/api/admin/store/products";
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as Record<string, unknown>;
      const rows = (kind === "orders" ? json.orders : json.products) as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(rows) || rows.length === 0) return;

      const cols =
        kind === "orders"
          ? ["order_code", "created_at", "customer_name", "customer_email", "status", "payment_status", "payment_method", "total_cents", "tracking_code"]
          : ["name", "sku", "category", "fulfillment_mode", "price_cents", "stock_quantity", "is_published_in_store"];

      const escapeCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = [cols.join(";"), ...rows.map((r) => cols.map((c) => escapeCell(r[c])).join(";"))].join("\r\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `smkon-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  const funnelSteps = data?.funnel?.overall
    ? [
        { label: "Visualizações de produto", count: data.funnel.overall.view_item ?? 0 },
        { label: "Adições à sacola", count: data.funnel.overall.add_to_cart ?? 0 },
        { label: "Inícios de checkout", count: data.funnel.overall.begin_checkout ?? 0 },
        { label: "Compras aprovadas", count: data.funnel.overall.purchase ?? 0 },
      ]
    : [];
  const funnelMax = Math.max(1, ...funnelSteps.map((s) => s.count));

  return (
    <div style={{ display: "grid", gap: 20, marginTop: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8 }}>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              className={`button button-small ${days === d ? "button-primary" : "button-secondary"}`}
              onClick={() => setDays(d)}
            >
              Últimos {d} dias
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="button button-secondary button-small"
            disabled={exporting !== null}
            onClick={() => void downloadCsv("orders")}
          >
            {exporting === "orders" ? "Exportando…" : "Exportar Pedidos (CSV)"}
          </button>
          <button
            type="button"
            className="button button-secondary button-small"
            disabled={exporting !== null}
            onClick={() => void downloadCsv("products")}
          >
            {exporting === "products" ? "Exportando…" : "Exportar Catálogo (CSV)"}
          </button>
        </div>
      </div>

      {loading ? <p className="muted">Carregando inteligência comercial…</p> : null}
      {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}

      {data ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
          {/* Mix de Pagamento */}
          <section className="panel" style={{ padding: 16 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Receita por Pagamento ({data.days}d)</h3>
            <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
              {(
                [
                  ["PIX", data.byPaymentMethod.pix],
                  ["Cartão de Crédito", data.byPaymentMethod.credit_card],
                  ["Boleto", data.byPaymentMethod.boleto],
                ] as const
              ).map(([label, stat]) => (
                <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>
                    <strong>{label}</strong> <span className="muted">({formatInteger(stat.orders)} pedidos)</span>
                  </span>
                  <strong>{formatCents(stat.revenueCents)}</strong>
                </div>
              ))}
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 8, display: "flex", justifyContent: "space-between" }}>
                <span className="muted">Taxa de pagamento dos pedidos</span>
                <strong>{data.conversionRateFromOrders}%</strong>
              </div>
            </div>
          </section>

          {/* Funil de Conversão */}
          <section className="panel" style={{ padding: 16 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Funil da Vitrine ({data.days}d)</h3>
            {funnelSteps.length > 0 ? (
              <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
                {funnelSteps.map((step) => (
                  <div key={step.label} style={{ display: "grid", gap: 4 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>{step.label}</span>
                      <strong>{formatInteger(step.count)}</strong>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${Math.max(step.count > 0 ? 4 : 0, Math.round((step.count / funnelMax) * 100))}%`,
                          background: "var(--accent)",
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 13 }}>
                Os eventos do funil aparecem conforme visitantes consentem medição e navegam na loja.
              </p>
            )}
          </section>

          {/* Top Produtos */}
          <section className="panel" style={{ padding: 16 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Mais Vendidos ({data.days}d)</h3>
            {data.topProducts.length > 0 ? (
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {data.topProducts.map((p) => (
                  <div key={p.productId} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <span>
                      <strong>{p.name}</strong> <span className="muted">({p.quantity} un.)</span>
                    </span>
                    <strong>{formatCents(p.revenueCents)}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 13 }}>Nenhuma venda paga neste período ainda.</p>
            )}
          </section>

          {/* Alertas de Estoque Baixo */}
          <section className="panel" style={{ padding: 16 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Alertas de Estoque Baixo (≤ 5 un.)</h3>
            {data.lowStock.length > 0 ? (
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {data.lowStock.map((p) => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <span>
                      <strong>{p.name}</strong>
                      {p.sku ? <span className="muted"> · {p.sku}</span> : null}
                    </span>
                    <span className={`badge ${p.stock_quantity === 0 ? "badge-danger" : "badge-warn"}`}>
                      {p.stock_quantity === 0 ? "Esgotado" : `${p.stock_quantity} un.`}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 13 }}>Todos os produtos físicos publicados estão com estoque saudável.</p>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

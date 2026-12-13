"use client";

import React, { useState, useEffect } from "react";
import type { StoreProduct, StoreSettings } from "@/lib/store/types";
import { OrderManageDialog } from "@/components/admin/store/OrderManageDialog";
import { StoreProviderStatus, type StoreProviderStatusItem } from "@/components/admin/store/StoreProviderStatus";
import { PAYMENT_STATUS_TONE, orderStatusLabel, paymentStatusLabel } from "@/lib/admin/order-status";
import { EMPTY_ORDER_SUMMARY, isRefundDue, type AdminOrderSummary, type AdminStoreOrder } from "@/lib/admin/store-orders";
import { can, visibleStoreTabs, type StoreTab } from "@/lib/admin/permissions";

function formatBRL(cents: number | null): string {
  if (cents === null) return "—";
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

type TabType = StoreTab;

interface StoreCouponRow {
  id: string;
  code: string;
  description: string | null;
  discount_type: "percent" | "fixed" | string;
  discount_value: number;
  min_order_cents: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

export function StoreAdminClient({
  initialSettings,
  userRole,
  providerStatus = [],
}: {
  workspaceId?: string;
  userRole?: string;
  initialSettings: StoreSettings;
  providerStatus?: StoreProviderStatusItem[];
}) {
  // Abas por permissão (A2): atendente só vê Pedidos; financeiro, Pedidos e Vendas; editor, Produtos.
  // O servidor recusa de novo cada rota; esconder aqui só evita botão que daria 403.
  const tabs = visibleStoreTabs(userRole);
  const showTab = (tab: TabType) => tabs.includes(tab);
  const canUpdateOrders = can(userRole, "store.orders.update");
  const canSeeCustomers = can(userRole, "store.customers.read");
  const [activeTab, setActiveTab] = useState<TabType>(tabs[0] ?? "pedidos");

  // Products state
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [showNewProductModal, setShowNewProductModal] = useState(false);

  // New product form state
  const [newProd, setNewProd] = useState({
    name: "",
    price_cents: 0,
    compare_at_price_cents: 0,
    category: "Tecnologia",
    fulfillment_mode: "internal_physical",
    sku: "",
    stock_quantity: 10,
    track_inventory: true,
    is_published_in_store: true,
    is_featured: false,
    image_url: "",
    affiliate_url: "",
    description: "",
    digital_benefits: "",
    weight_grams: 300,
  });

  // Orders state
  const [orders, setOrders] = useState<AdminStoreOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ordersNotice, setOrdersNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminOrderSummary>(EMPTY_ORDER_SUMMARY);
  const [ordersListLimit, setOrdersListLimit] = useState(100);

  // Gestão de pedido (A0.1: transições pela máquina de estados, no servidor e no banco)
  const [selectedOrder, setSelectedOrder] = useState<AdminStoreOrder | null>(null);

  // Settings state
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // Coupons state
  const [coupons, setCoupons] = useState<StoreCouponRow[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(() => showTab("cupons"));
  const [couponsCheckedAt, setCouponsCheckedAt] = useState(0);
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [newCoupon, setNewCoupon] = useState({
    code: "",
    description: "",
    discount_type: "percent" as "percent" | "fixed",
    discount_value: "10",
    min_order_brl: "0",
    max_uses: "",
    expires_at: "",
  });

  const reloadCoupons = async () => {
    try {
      const res = await fetch("/api/admin/store/coupons");
      const data = await res.json();
      if (res.ok && Array.isArray(data.coupons)) {
        setCoupons(data.coupons);
        if (typeof data.checkedAt === "number") setCouponsCheckedAt(data.checkedAt);
      }
    } catch {
      // Ignora erro de rede
    } finally {
      setCouponsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!showTab("cupons")) return;
    fetch("/api/admin/store/coupons")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (active && ok && Array.isArray(data.coupons)) {
          setCoupons(data.coupons);
          if (typeof data.checkedAt === "number") setCouponsCheckedAt(data.checkedAt);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCouponsLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- papel fixo durante a página
  }, []);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCoupon(true);
    setCouponFeedback(null);

    try {
      const rawDiscount = Number(String(newCoupon.discount_value).replace(",", "."));
      const discountValue =
        newCoupon.discount_type === "percent"
          ? Math.round(rawDiscount)
          : Math.round(rawDiscount * 100);
      const minOrderCents = Math.max(
        0,
        Math.round(Number(String(newCoupon.min_order_brl || "0").replace(",", ".")) * 100),
      );

      const res = await fetch("/api/admin/store/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: newCoupon.code.trim().toUpperCase(),
          description: newCoupon.description.trim() || null,
          discount_type: newCoupon.discount_type,
          discount_value: discountValue,
          min_order_cents: Number.isFinite(minOrderCents) ? minOrderCents : 0,
          max_uses: newCoupon.max_uses.trim() ? Number(newCoupon.max_uses) : null,
          expires_at: newCoupon.expires_at ? `${newCoupon.expires_at}T23:59:59.000Z` : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setCouponFeedback({ type: "err", text: data.error || "Não foi possível criar o cupom." });
        return;
      }

      setCouponFeedback({ type: "ok", text: `Cupom ${data.coupon?.code ?? ""} criado com sucesso.` });
      setNewCoupon({
        code: "",
        description: "",
        discount_type: "percent",
        discount_value: "10",
        min_order_brl: "0",
        max_uses: "",
        expires_at: "",
      });
      await reloadCoupons();
    } catch {
      setCouponFeedback({ type: "err", text: "Erro de comunicação ao salvar cupom." });
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: StoreCouponRow) => {
    setCouponFeedback(null);
    try {
      const res = await fetch("/api/admin/store/coupons", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: coupon.id, active: !coupon.active }),
      });
      if (res.ok) {
        await reloadCoupons();
      } else {
        const data = await res.json();
        setCouponFeedback({ type: "err", text: data.error || "Erro ao atualizar status do cupom." });
      }
    } catch {
      setCouponFeedback({ type: "err", text: "Erro de comunicação ao atualizar cupom." });
    }
  };

  const handleDeleteCoupon = async (coupon: StoreCouponRow) => {
    setCouponFeedback(null);
    try {
      const res = await fetch(`/api/admin/store/coupons?id=${encodeURIComponent(coupon.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setCouponFeedback({ type: "ok", text: `Cupom ${coupon.code} removido.` });
        await reloadCoupons();
      } else {
        const data = await res.json();
        setCouponFeedback({ type: "err", text: data.error || "Erro ao remover cupom." });
      }
    } catch {
      setCouponFeedback({ type: "err", text: "Erro de comunicação ao remover cupom." });
    }
  };

  // Load products
  const fetchProducts = async () => {
    setProductsLoading(true);
    try {
      const res = await fetch("/api/admin/store/products");
      const data = await res.json();
      if (res.ok && Array.isArray(data.products)) {
        setProducts(data.products);
      }
    } catch {
      // Ignora erro de rede
    } finally {
      setProductsLoading(false);
    }
  };

  // Load orders
  const applyOrdersResponse = (ok: boolean, status: number, data: Record<string, unknown>) => {
    if (!ok) {
      setOrdersError(typeof data.error === "string" ? data.error : `Não foi possível carregar os pedidos (erro ${status}).`);
      return;
    }
    setOrdersError(null);
    setOrders(Array.isArray(data.orders) ? (data.orders as AdminStoreOrder[]) : []);
    setSummary((data.summary as AdminOrderSummary | undefined) ?? EMPTY_ORDER_SUMMARY);
    if (typeof data.listLimit === "number") setOrdersListLimit(data.listLimit);
  };

  const fetchOrders = async () => {
    setOrdersLoading(true);
    try {
      const res = await fetch("/api/admin/store/orders");
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      applyOrdersResponse(res.ok, res.status, data);
    } catch {
      setOrdersError("Sem conexão com o servidor. Confira a internet e tente de novo.");
    } finally {
      setOrdersLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const loadInitial = async () => {
      try {
        // Só busca o que o papel pode ver (A2).
        const [prodRes, ordRes] = await Promise.all([
          showTab("produtos") ? fetch("/api/admin/store/products") : Promise.resolve(null),
          showTab("pedidos") ? fetch("/api/admin/store/orders") : Promise.resolve(null),
        ]);
        if (!mounted) return;
        if (prodRes) {
          const prodData = await prodRes.json();
          if (prodRes.ok && Array.isArray(prodData.products)) {
            setProducts(prodData.products);
          }
        }
        if (ordRes) {
          const ordData = (await ordRes.json().catch(() => ({}))) as Record<string, unknown>;
          applyOrdersResponse(ordRes.ok, ordRes.status, ordData);
        }
      } catch {
        if (mounted) setOrdersError("Sem conexão com o servidor. Confira a internet e tente de novo.");
      } finally {
        if (mounted) {
          setProductsLoading(false);
          setOrdersLoading(false);
        }
      }
    };
    void loadInitial();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- papel fixo durante a página
  }, []);

  const handleTogglePublish = async (product: StoreProduct) => {
    const updatedStatus = !product.is_published_in_store;
    try {
      const res = await fetch("/api/admin/store/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: product.id,
          is_published_in_store: updatedStatus,
        }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === product.id ? { ...p, is_published_in_store: updatedStatus } : p
          )
        );
      }
    } catch {
      alert("Erro ao alterar publicação.");
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProd.name || newProd.price_cents <= 0) {
      alert("Preencha nome e preço válido.");
      return;
    }

    try {
      // Só campos da allowlist do servidor (src/lib/admin/product-input.ts). Sem foto, a vitrine
      // usa o neutro "sem foto"; imagem da marca não é foto de produto.
      const isPhysical = newProd.fulfillment_mode === "internal_physical";
      const payload = {
        name: newProd.name,
        price_cents: newProd.price_cents,
        compare_at_price_cents: newProd.compare_at_price_cents || null,
        category: newProd.category,
        fulfillment_mode: newProd.fulfillment_mode,
        sku: newProd.sku || null,
        stock_quantity: isPhysical ? newProd.stock_quantity : 0,
        track_inventory: isPhysical ? newProd.track_inventory : false,
        is_published_in_store: newProd.is_published_in_store,
        is_featured: newProd.is_featured,
        image_urls: newProd.image_url.trim() ? [newProd.image_url.trim()] : [],
        affiliate_url: newProd.affiliate_url || null,
        description: newProd.description || null,
        digital_benefits: newProd.digital_benefits
          ? newProd.digital_benefits.split("\n").filter(Boolean)
          : [],
        weight_grams: isPhysical ? newProd.weight_grams || null : null,
      };

      const res = await fetch("/api/admin/store/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setShowNewProductModal(false);
        fetchProducts();
        alert("Produto cadastrado com sucesso!");
      } else {
        const err = await res.json();
        alert(err.error || "Erro ao cadastrar produto.");
      }
    } catch {
      alert("Erro de comunicação ao criar produto.");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsNotice(null);

    try {
      const res = await fetch("/api/admin/store/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });

      if (res.ok) {
        setSettingsNotice("Configurações salvas com sucesso!");
        setTimeout(() => setSettingsNotice(null), 3500);
      }
    } catch {
      setSettingsNotice("Falha ao salvar configurações.");
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: "24px" }}>
      {/* Abas */}
      <div style={{ display: "flex", gap: "8px", borderBottom: "1px solid var(--line)", paddingBottom: "12px" }}>
        {showTab("produtos") && (
          <button
            type="button"
            onClick={() => setActiveTab("produtos")}
            className={`app-nav-item ${activeTab === "produtos" ? "active" : ""}`}
            style={{ width: "auto", padding: "8px 18px", borderRadius: "8px" }}
          >
            🛍️ Produtos & Shopee ({products.length})
          </button>
        )}
        {showTab("pedidos") && (
          <button
            type="button"
            onClick={() => setActiveTab("pedidos")}
            className={`app-nav-item ${activeTab === "pedidos" ? "active" : ""}`}
            style={{ width: "auto", padding: "8px 18px", borderRadius: "8px" }}
          >
            📦 Pedidos & Envios ({orders.length})
          </button>
        )}
        {showTab("metricas") && (
          <button
            type="button"
            onClick={() => setActiveTab("metricas")}
            className={`app-nav-item ${activeTab === "metricas" ? "active" : ""}`}
            style={{ width: "auto", padding: "8px 18px", borderRadius: "8px" }}
          >
            📈 Vendas & Métricas
          </button>
        )}
        {showTab("cupons") && (
          <button
            type="button"
            onClick={() => setActiveTab("cupons")}
            className={`app-nav-item ${activeTab === "cupons" ? "active" : ""}`}
            style={{ width: "auto", padding: "8px 18px", borderRadius: "8px" }}
          >
            🎟️ Cupons ({coupons.length})
          </button>
        )}
        {showTab("aparencia") && (
          <button
            type="button"
            onClick={() => setActiveTab("aparencia")}
            className={`app-nav-item ${activeTab === "aparencia" ? "active" : ""}`}
            style={{ width: "auto", padding: "8px 18px", borderRadius: "8px" }}
          >
            ⚙️ Aparência & Integrações
          </button>
        )}
      </div>

      {/* ABA 1: PRODUTOS */}
      {tabs.length === 0 && (
        <p className="feedback-error" role="alert">
          Seu papel não tem acesso à Gestão da Loja. Peça ao dono do workspace para ajustar seu papel.
        </p>
      )}

      {activeTab === "produtos" && showTab("produtos") && (
        <section className="panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
            <div>
              <h2 style={{ fontSize: "18px", fontWeight: "700", color: "#fff" }}>
                Produtos Cadastrados na Loja
              </h2>
              <p className="muted">
                Gerencie produtos físicos próprios, infoprodutos digitais e links oficiais de achados da Shopee.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewProductModal(true)}
              className="store-btn store-btn-primary"
              style={{ padding: "10px 18px", fontSize: "13px" }}
            >
              + Novo Produto / Achado
            </button>
          </div>

          {productsLoading ? (
            <div style={{ padding: "40px", textAlign: "center", color: "var(--muted)" }}>
              Carregando catálogo...
            </div>
          ) : products.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center", color: "var(--muted)" }}>
              Nenhum produto cadastrado no catálogo ainda.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)" }}>
                    <th style={{ padding: "12px 8px" }}>Produto</th>
                    <th style={{ padding: "12px 8px" }}>Tipo</th>
                    <th style={{ padding: "12px 8px" }}>Categoria</th>
                    <th style={{ padding: "12px 8px" }}>Preço</th>
                    <th style={{ padding: "12px 8px" }}>Estoque</th>
                    <th style={{ padding: "12px 8px" }}>Na Loja?</th>
                    <th style={{ padding: "12px 8px" }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "12px 8px" }}>
                        <div style={{ fontWeight: "600", color: "#fff" }}>{p.name}</div>
                        {p.sku && <div style={{ fontSize: "11px", color: "var(--muted)" }}>SKU: {p.sku}</div>}
                      </td>
                      <td style={{ padding: "12px 8px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            background:
                              p.fulfillment_mode === "external_affiliate"
                                ? "rgba(238, 77, 45, 0.2)"
                                : p.fulfillment_mode === "internal_digital"
                                ? "rgba(124, 58, 237, 0.2)"
                                : "rgba(37, 99, 255, 0.2)",
                            color:
                              p.fulfillment_mode === "external_affiliate"
                                ? "var(--store-shopee)"
                                : p.fulfillment_mode === "internal_digital"
                                ? "#c084fc"
                                : "#6ea8fe",
                          }}
                        >
                          {p.fulfillment_mode === "external_affiliate"
                            ? "Shopee Afiliado"
                            : p.fulfillment_mode === "internal_digital"
                            ? "Infoproduto"
                            : "Físico Próprio"}
                        </span>
                      </td>
                      <td style={{ padding: "12px 8px" }}>{p.category}</td>
                      <td style={{ padding: "12px 8px", fontWeight: "600", color: "#fff" }}>
                        {formatBRL(p.price_cents)}
                      </td>
                      <td style={{ padding: "12px 8px" }}>
                        {p.fulfillment_mode === "external_affiliate" ? (
                          <span style={{ color: "var(--muted)" }}>Externo</span>
                        ) : p.track_inventory ? (
                          `${p.stock_quantity} un.`
                        ) : (
                          "Infinito"
                        )}
                      </td>
                      <td style={{ padding: "12px 8px" }}>
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(p)}
                          style={{
                            padding: "4px 10px",
                            fontSize: "11px",
                            borderRadius: "999px",
                            border: "1px solid",
                            background: p.is_published_in_store ? "rgba(34, 197, 94, 0.15)" : "rgba(255, 255, 255, 0.05)",
                            borderColor: p.is_published_in_store ? "var(--ok)" : "var(--line)",
                            color: p.is_published_in_store ? "var(--ok)" : "var(--muted)",
                            cursor: "pointer",
                          }}
                        >
                          {p.is_published_in_store ? "✓ Publicado" : "Oculto"}
                        </button>
                      </td>
                      <td style={{ padding: "12px 8px" }}>
                        <a
                          href={`/loja/produtos/${p.slug || p.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="link"
                          style={{ fontSize: "12px" }}
                        >
                          Ver na Loja ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ABA 2: PEDIDOS */}
      {activeTab === "pedidos" && showTab("pedidos") && (
        <section className="panel">
          <div style={{ marginBottom: "20px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "#fff" }}>
              Pedidos da Loja Virtual
            </h2>
            <p className="muted">
              Consulte pedidos, pagamentos processados via PIX/Cartão e envie códigos de rastreamento.
            </p>
          </div>

          {ordersNotice ? (
            <p className="feedback feedback-ok" role="status" style={{ marginBottom: 12 }}>
              {ordersNotice}
            </p>
          ) : null}

          {!ordersLoading && !ordersError && summary.refundDueOrders > 0 ? (
            <p className="feedback feedback-error" role="alert" style={{ marginBottom: 12 }}>
              {summary.refundDueOrders === 1
                ? "1 pedido fechado recebeu pagamento depois do cancelamento."
                : `${summary.refundDueOrders.toLocaleString("pt-BR")} pedidos fechados receberam pagamento depois do cancelamento.`}{" "}
              O SMKON não aprovou, não entregou e não lançou receita: estorne o valor no provedor de pagamento. O aviso
              some quando o provedor confirmar o estorno.
            </p>
          ) : null}

          {ordersLoading ? (
            <div className="skeleton-list" aria-busy="true" aria-label="Carregando pedidos">
              <span />
              <span />
              <span />
            </div>
          ) : ordersError ? (
            <div className="feedback feedback-error" role="alert" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 200 }}>{ordersError}</span>
              <button type="button" className="button button-secondary button-small" onClick={() => void fetchOrders()}>
                Tentar de novo
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center", color: "var(--muted)" }}>
              Nenhum pedido registrado até o momento.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              {summary.totalOrders > orders.length ? (
                <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                  Mostrando os {Math.min(orders.length, ordersListLimit).toLocaleString("pt-BR")} pedidos mais recentes de{" "}
                  {summary.totalOrders.toLocaleString("pt-BR")}. Busca e paginação chegam no padrão de tabela (A3).
                </p>
              ) : null}
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)" }}>
                    <th style={{ padding: "12px 8px" }}>Código</th>
                    {canSeeCustomers && <th style={{ padding: "12px 8px" }}>Cliente</th>}
                    <th style={{ padding: "12px 8px" }}>Total</th>
                    <th style={{ padding: "12px 8px" }}>Pagamento</th>
                    <th style={{ padding: "12px 8px" }}>Status</th>
                    <th style={{ padding: "12px 8px" }}>Rastreio</th>
                    {canUpdateOrders && <th style={{ padding: "12px 8px" }}>Ações</th>}
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "12px 8px", fontWeight: "700", color: "var(--store-accent)" }}>
                        {o.order_code}
                      </td>
                      {canSeeCustomers && (
                        <td style={{ padding: "12px 8px" }}>
                          <div style={{ color: "#fff" }}>{o.customer_name}</div>
                          <div style={{ fontSize: "11px", color: "var(--muted)" }}>{o.customer_email}</div>
                        </td>
                      )}
                      <td style={{ padding: "12px 8px", fontWeight: "700", color: "#fff" }}>
                        {formatBRL(o.total_cents)}
                      </td>
                      <td style={{ padding: "12px 8px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            background: "var(--surface-2)",
                            color: `var(--${o.payment_status ? PAYMENT_STATUS_TONE[o.payment_status] : "muted"})`,
                          }}
                        >
                          {paymentStatusLabel(o.payment_status)}
                        </span>
                        {isRefundDue(o) ? (
                          <span
                            style={{
                              display: "inline-block",
                              marginTop: 4,
                              fontSize: "11px",
                              padding: "3px 8px",
                              borderRadius: "4px",
                              background: "var(--surface-2)",
                              color: "var(--danger)",
                            }}
                            title="O provedor aprovou o pagamento depois que o pedido foi cancelado. Estorne no provedor."
                          >
                            Estornar no provedor
                          </span>
                        ) : null}
                      </td>
                      <td style={{ padding: "12px 8px" }}>{orderStatusLabel(o.raw_status)}</td>
                      <td style={{ padding: "12px 8px" }}>
                        {o.tracking_code ? (
                          <code style={{ color: "var(--store-accent)" }}>{o.tracking_code}</code>
                        ) : (
                          <span style={{ color: "var(--muted)" }}>Sem rastreio</span>
                        )}
                      </td>
                      {canUpdateOrders && (
                        <td style={{ padding: "12px 8px" }}>
                          <button
                            type="button"
                            onClick={() => {
                              setOrdersNotice(null);
                              setSelectedOrder(o);
                            }}
                            className="button button-secondary button-small"
                          >
                            Gerenciar
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ABA 3: VENDAS & MÉTRICAS */}
      {activeTab === "metricas" && showTab("metricas") && (
        <section className="panel">
          <div style={{ marginBottom: "24px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "#fff" }}>
              Desempenho Comercial da Loja
            </h2>
            <p className="muted">
              Receita aprovada = soma dos pedidos com pagamento aprovado pelo provedor, sobre todos os pedidos da loja.
              Cancelados e estornados ficam fora. Valores ainda não liquidados pelo provedor.
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "16px",
              marginBottom: "32px",
            }}
          >
            <div style={{ background: "var(--surface-2)", padding: "20px", borderRadius: "10px", border: "1px solid var(--line)" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", textTransform: "uppercase" }}>Receita aprovada</div>
              <div style={{ fontSize: "26px", fontWeight: "800", color: "var(--store-accent)", marginTop: "6px" }}>
                {formatBRL(summary.approvedRevenueCents)}
              </div>
            </div>

            <div style={{ background: "var(--surface-2)", padding: "20px", borderRadius: "10px", border: "1px solid var(--line)" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", textTransform: "uppercase" }}>Pedidos aprovados</div>
              <div style={{ fontSize: "26px", fontWeight: "800", color: "var(--ok)", marginTop: "6px" }}>
                {summary.approvedOrders}
              </div>
            </div>

            <div style={{ background: "var(--surface-2)", padding: "20px", borderRadius: "10px", border: "1px solid var(--line)" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", textTransform: "uppercase" }}>Ticket médio (aprovados)</div>
              <div style={{ fontSize: "26px", fontWeight: "800", color: "#fff", marginTop: "6px" }}>
                {formatBRL(summary.approvedAverageTicketCents)}
              </div>
            </div>

            <div style={{ background: "var(--surface-2)", padding: "20px", borderRadius: "10px", border: "1px solid var(--line)" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", textTransform: "uppercase" }}>Aguardando pagamento</div>
              <div style={{ fontSize: "26px", fontWeight: "800", color: "var(--warn)", marginTop: "6px" }}>
                {summary.pendingPaymentOrders}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ABA 4: APARÊNCIA & INTEGRAÇÕES */}
      {activeTab === "aparencia" && showTab("aparencia") && (
        <section className="panel">
          <div style={{ marginBottom: "24px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "#fff" }}>
              Aparência da Loja & Integrações
            </h2>
            <p className="muted">
              Configure banners de destaque, contatos, dados de envio e veja o status das APIs de pagamento e frete.
            </p>
          </div>

          <form onSubmit={handleSaveSettings} style={{ display: "grid", gap: "20px", maxWidth: "640px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                Nome da Loja
              </label>
              <input
                type="text"
                value={settings.store_name}
                onChange={(e) => setSettings({ ...settings, store_name: e.target.value })}
                className="store-search-input"
                style={{ borderRadius: "8px", height: "40px" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                Slogan / Tagline
              </label>
              <input
                type="text"
                value={settings.store_tagline}
                onChange={(e) => setSettings({ ...settings, store_tagline: e.target.value })}
                className="store-search-input"
                style={{ borderRadius: "8px", height: "40px" }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  CEP de Origem do Frete (Seu CD)
                </label>
                <input
                  type="text"
                  value={settings.shipping_origin_cep}
                  onChange={(e) => setSettings({ ...settings, shipping_origin_cep: e.target.value })}
                  className="store-search-input"
                  style={{ borderRadius: "8px", height: "40px" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  WhatsApp de Suporte
                </label>
                <input
                  type="text"
                  value={settings.support_whatsapp || ""}
                  onChange={(e) => setSettings({ ...settings, support_whatsapp: e.target.value })}
                  className="store-search-input"
                  style={{ borderRadius: "8px", height: "40px" }}
                />
              </div>
            </div>

            <StoreProviderStatus items={providerStatus} restricted={!can(userRole, "integrations.manage")} />

            {settingsNotice && (
              <div style={{ color: "var(--ok)", fontSize: "13px" }}>{settingsNotice}</div>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="store-btn store-btn-primary"
              style={{ width: "200px", padding: "12px" }}
            >
              {savingSettings ? "Salvando..." : "Salvar Configurações"}
            </button>
          </form>
        </section>
      )}

      {/* ABA 5: CUPONS */}
      {activeTab === "cupons" && showTab("cupons") && (
        <section style={{ display: "grid", gap: "18px" }}>
          <div className="panel" style={{ padding: "22px" }}>
            <h2 style={{ fontSize: "16px", fontWeight: "700", color: "#fff", marginBottom: "6px" }}>
              Criar Cupom Promocional
            </h2>
            <p style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "16px" }}>
              Cupons ativos são validados automaticamente no carrinho e no checkout da loja.
            </p>

            <form
              onSubmit={handleCreateCoupon}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  Código *
                </label>
                <input
                  type="text"
                  required
                  value={newCoupon.code}
                  onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px", textTransform: "uppercase" }}
                  placeholder="SMKON10"
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  Tipo
                </label>
                <select
                  value={newCoupon.discount_type}
                  onChange={(e) =>
                    setNewCoupon({
                      ...newCoupon,
                      discount_type: e.target.value === "fixed" ? "fixed" : "percent",
                    })
                  }
                  style={{
                    width: "100%",
                    height: "38px",
                    background: "var(--surface-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    color: "#fff",
                    padding: "0 10px",
                    fontSize: "13px",
                  }}
                >
                  <option value="percent">Percentual (%)</option>
                  <option value="fixed">Valor Fixo (R$)</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  {newCoupon.discount_type === "percent" ? "Desconto (% até 90) *" : "Desconto (R$) *"}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max={newCoupon.discount_type === "percent" ? "90" : undefined}
                  step={newCoupon.discount_type === "percent" ? "1" : "0.01"}
                  value={newCoupon.discount_value}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discount_value: e.target.value })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  Pedido Mínimo (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newCoupon.min_order_brl}
                  onChange={(e) => setNewCoupon({ ...newCoupon, min_order_brl: e.target.value })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  Limite de Usos
                </label>
                <input
                  type="number"
                  min="1"
                  value={newCoupon.max_uses}
                  onChange={(e) => setNewCoupon({ ...newCoupon, max_uses: e.target.value })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px" }}
                  placeholder="Ilimitado"
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>
                  Validade
                </label>
                <input
                  type="date"
                  value={newCoupon.expires_at}
                  onChange={(e) => setNewCoupon({ ...newCoupon, expires_at: e.target.value })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px" }}
                />
              </div>

              <div style={{ gridColumn: "1 / -1", display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  value={newCoupon.description}
                  onChange={(e) => setNewCoupon({ ...newCoupon, description: e.target.value })}
                  className="store-search-input"
                  style={{ height: "38px", borderRadius: "8px", flex: "1 1 240px" }}
                  placeholder="Descrição opcional (ex: Boas-vindas primeira compra)"
                />
                <button
                  type="submit"
                  disabled={savingCoupon}
                  className="store-btn store-btn-primary"
                  style={{ height: "38px", padding: "0 20px" }}
                >
                  {savingCoupon ? "Criando..." : "+ Criar Cupom"}
                </button>
              </div>
            </form>

            {couponFeedback && (
              <div
                style={{
                  marginTop: "12px",
                  fontSize: "13px",
                  color: couponFeedback.type === "ok" ? "var(--ok)" : "#ff8a8a",
                }}
              >
                {couponFeedback.text}
              </div>
            )}
          </div>

          <div className="panel" style={{ padding: "22px" }}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "#fff", marginBottom: "14px" }}>
              Cupons Cadastrados ({coupons.length})
            </h3>

            {couponsLoading ? (
              <p style={{ fontSize: "13px", color: "var(--muted)" }}>Carregando cupons...</p>
            ) : coupons.length === 0 ? (
              <p style={{ fontSize: "13px", color: "var(--muted)" }}>
                Nenhum cupom cadastrado ainda neste workspace.
              </p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--line)", color: "var(--muted)", textAlign: "left" }}>
                      <th style={{ padding: "10px 8px" }}>Código</th>
                      <th style={{ padding: "10px 8px" }}>Desconto</th>
                      <th style={{ padding: "10px 8px" }}>Mínimo</th>
                      <th style={{ padding: "10px 8px" }}>Usos</th>
                      <th style={{ padding: "10px 8px" }}>Validade</th>
                      <th style={{ padding: "10px 8px" }}>Status</th>
                      <th style={{ padding: "10px 8px", textAlign: "right" }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {coupons.map((coupon) => {
                      const isExpired =
                        couponsCheckedAt > 0 &&
                        Boolean(coupon.expires_at) &&
                        new Date(String(coupon.expires_at)).getTime() < couponsCheckedAt;
                      return (
                        <tr key={coupon.id} style={{ borderBottom: "1px solid var(--line)" }}>
                          <td style={{ padding: "10px 8px" }}>
                            <strong style={{ color: "#fff", letterSpacing: "0.04em" }}>{coupon.code}</strong>
                            {coupon.description && (
                              <div style={{ fontSize: "11px", color: "var(--muted)" }}>{coupon.description}</div>
                            )}
                          </td>
                          <td style={{ padding: "10px 8px", color: "#fff" }}>
                            {coupon.discount_type === "percent"
                              ? `${coupon.discount_value}%`
                              : (coupon.discount_value / 100).toLocaleString("pt-BR", {
                                  style: "currency",
                                  currency: "BRL",
                                })}
                          </td>
                          <td style={{ padding: "10px 8px", color: "var(--muted)" }}>
                            {coupon.min_order_cents > 0
                              ? (coupon.min_order_cents / 100).toLocaleString("pt-BR", {
                                  style: "currency",
                                  currency: "BRL",
                                })
                              : "Sem mínimo"}
                          </td>
                          <td style={{ padding: "10px 8px", color: "var(--muted)" }}>
                            {coupon.used_count} / {coupon.max_uses ?? "∞"}
                          </td>
                          <td style={{ padding: "10px 8px", color: "var(--muted)" }}>
                            {coupon.expires_at
                              ? new Date(coupon.expires_at).toLocaleDateString("pt-BR")
                              : "Sem prazo"}
                          </td>
                          <td style={{ padding: "10px 8px" }}>
                            <span
                              style={{
                                fontSize: "11px",
                                padding: "3px 8px",
                                borderRadius: "999px",
                                border: "1px solid var(--line)",
                                color: isExpired ? "#ff8a8a" : coupon.active ? "var(--ok)" : "var(--muted)",
                              }}
                            >
                              {isExpired ? "Expirado" : coupon.active ? "Ativo" : "Pausado"}
                            </span>
                          </td>
                          <td style={{ padding: "10px 8px", textAlign: "right", whiteSpace: "nowrap" }}>
                            <button
                              type="button"
                              onClick={() => handleToggleCoupon(coupon)}
                              className="store-btn store-btn-secondary"
                              style={{ padding: "5px 10px", fontSize: "12px", marginRight: "6px" }}
                            >
                              {coupon.active ? "Pausar" : "Ativar"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCoupon(coupon)}
                              className="store-btn store-btn-secondary"
                              style={{ padding: "5px 10px", fontSize: "12px", color: "#ff8a8a" }}
                            >
                              Excluir
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Modal de Novo Produto */}
      {showNewProductModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(6px)",
            zIndex: 60,
            display: "grid",
            placeItems: "center",
            padding: "20px",
          }}
          onClick={() => setShowNewProductModal(false)}
        >
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--line-strong)",
              borderRadius: "16px",
              padding: "28px",
              maxWidth: "540px",
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "16px" }}>
              <h3 style={{ fontSize: "18px", fontWeight: "700", color: "#fff" }}>
                Cadastrar Novo Item na Loja
              </h3>
              <button
                type="button"
                onClick={() => setShowNewProductModal(false)}
                style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: "18px" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateProduct} style={{ display: "grid", gap: "14px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  Tipo de Produto *
                </label>
                <select
                  value={newProd.fulfillment_mode}
                  onChange={(e) => setNewProd({ ...newProd, fulfillment_mode: e.target.value })}
                  style={{
                    width: "100%",
                    height: "38px",
                    background: "var(--surface-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    color: "#fff",
                    padding: "0 10px",
                  }}
                >
                  <option value="internal_physical">Físico Próprio (com frete e estoque)</option>
                  <option value="internal_digital">Infoproduto (entrega digital por link/download)</option>
                  <option value="external_affiliate">Achado da Shopee (Link de Afiliado Oficial)</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  Nome do Produto *
                </label>
                <input
                  type="text"
                  required
                  value={newProd.name}
                  onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
                  className="store-search-input"
                  style={{ borderRadius: "8px", height: "38px" }}
                  placeholder="Ex: Teclado Mecânico RGB Pro"
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                    Preço (em centavos: R$ 99,90 = 9990) *
                  </label>
                  <input
                    type="number"
                    required
                    value={newProd.price_cents || ""}
                    onChange={(e) => setNewProd({ ...newProd, price_cents: Number(e.target.value) })}
                    className="store-search-input"
                    style={{ borderRadius: "8px", height: "38px" }}
                    placeholder="9990"
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                    Categoria
                  </label>
                  <input
                    type="text"
                    value={newProd.category}
                    onChange={(e) => setNewProd({ ...newProd, category: e.target.value })}
                    className="store-search-input"
                    style={{ borderRadius: "8px", height: "38px" }}
                    placeholder="Tecnologia, Periféricos..."
                  />
                </div>
              </div>

              {newProd.fulfillment_mode === "external_affiliate" ? (
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--store-shopee)", fontWeight: "600", marginBottom: "4px" }}>
                    Link Oficial da Shopee (Afiliado) *
                  </label>
                  <input
                    type="url"
                    required
                    value={newProd.affiliate_url}
                    onChange={(e) => setNewProd({ ...newProd, affiliate_url: e.target.value })}
                    className="store-search-input"
                    style={{ borderRadius: "8px", height: "38px", borderColor: "rgba(238, 77, 45, 0.4)" }}
                    placeholder="https://shope.ee/..."
                  />
                </div>
              ) : newProd.fulfillment_mode === "internal_digital" ? (
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--store-secondary)", fontWeight: "600", marginBottom: "4px" }}>
                    Benefícios / Conteúdos Inclusos (um por linha)
                  </label>
                  <textarea
                    rows={3}
                    value={newProd.digital_benefits}
                    onChange={(e) => setNewProd({ ...newProd, digital_benefits: e.target.value })}
                    className="store-search-input"
                    style={{ borderRadius: "8px", height: "80px", padding: "10px" }}
                    placeholder="Acesso vitalício aos templates&#10;Planilha de precificação comercial&#10;Vídeo aula de configuração"
                  />
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                      Estoque Inicial
                    </label>
                    <input
                      type="number"
                      value={newProd.stock_quantity}
                      onChange={(e) => setNewProd({ ...newProd, stock_quantity: Number(e.target.value) })}
                      className="store-search-input"
                      style={{ borderRadius: "8px", height: "38px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                      SKU
                    </label>
                    <input
                      type="text"
                      value={newProd.sku}
                      onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })}
                      className="store-search-input"
                      style={{ borderRadius: "8px", height: "38px" }}
                      placeholder="SMK-TEC-001"
                    />
                  </div>
                </div>
              )}

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  URL da Imagem do Produto
                </label>
                <input
                  type="text"
                  value={newProd.image_url}
                  onChange={(e) => setNewProd({ ...newProd, image_url: e.target.value })}
                  className="store-search-input"
                  style={{ borderRadius: "8px", height: "38px" }}
                  placeholder="https://… (foto real do produto; vazio = sem foto)"
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>
                  Descrição Completa
                </label>
                <textarea
                  rows={3}
                  value={newProd.description}
                  onChange={(e) => setNewProd({ ...newProd, description: e.target.value })}
                  className="store-search-input"
                  style={{ borderRadius: "8px", height: "80px", padding: "10px" }}
                  placeholder="Detalhes, especificações e diferenciais do item..."
                />
              </div>

              <button
                type="submit"
                className="store-btn store-btn-primary"
                style={{ width: "100%", padding: "14px", marginTop: "10px" }}
              >
                Cadastrar e Publicar na Loja
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Gestão de pedido (A0.1) */}
      {selectedOrder && (
        <OrderManageDialog
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onSaved={(message) => {
            setSelectedOrder(null);
            setOrdersNotice(message);
            void fetchOrders();
          }}
        />
      )}
    </div>
  );
}

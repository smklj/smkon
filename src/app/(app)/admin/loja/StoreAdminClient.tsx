"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { StoreProduct, StoreSettings } from "@/lib/store/types";
import { OrderManageDialog } from "@/components/admin/store/OrderManageDialog";
import { OrdersTable } from "@/components/admin/store/OrdersTable";
import { ProductsTable } from "@/components/admin/store/ProductsTable";
import { CouponsTable, type StoreCouponRow } from "@/components/admin/store/CouponsTable";
import { StoreProviderStatus, type StoreProviderStatusItem } from "@/components/admin/store/StoreProviderStatus";
import { QuotesAdminPanel } from "@/components/admin/store/QuotesAdminPanel";
import { EMPTY_ORDER_SUMMARY, type AdminOrderSummary, type AdminStoreOrder, type OrderTableState } from "@/lib/admin/store-orders";
import { formatCents, formatInteger } from "@/lib/admin/table";
import { can, visibleStoreTabs, type StoreTab } from "@/lib/admin/permissions";

const formatBRL = (cents: number | null) => formatCents(cents);

type TabType = StoreTab;

const TAB_LABEL: Record<TabType, string> = {
  produtos: "Produtos",
  pedidos: "Pedidos e envios",
  metricas: "Vendas e métricas",
  cupons: "Cupons",
  aparencia: "Aparência e integrações",
  orcamentos: "Orçamentos & Preços",
};

const NETWORK_ERROR = "Sem conexão com o servidor. Confira a internet e tente de novo.";

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: unknown };
  return typeof data.error === "string" ? data.error : `${fallback} (erro ${res.status}).`;
}

type ProductsLoad = { products: StoreProduct[] } | { error: string };
type CouponsLoad = { coupons: StoreCouponRow[]; checkedAt: number | null } | { error: string };

/** Lê o catálogo; erro de rede ou do servidor vira mensagem (nunca lista vazia falsa). */
async function loadProducts(): Promise<ProductsLoad> {
  try {
    const res = await fetch("/api/admin/store/products", { cache: "no-store" });
    if (!res.ok) return { error: await readError(res, "Não foi possível carregar o catálogo") };
    const data = (await res.json()) as { products?: unknown };
    return { products: Array.isArray(data.products) ? (data.products as StoreProduct[]) : [] };
  } catch {
    return { error: NETWORK_ERROR };
  }
}

async function loadCoupons(): Promise<CouponsLoad> {
  try {
    const res = await fetch("/api/admin/store/coupons", { cache: "no-store" });
    if (!res.ok) return { error: await readError(res, "Não foi possível carregar os cupons") };
    const data = (await res.json()) as { coupons?: unknown; checkedAt?: unknown };
    return {
      coupons: Array.isArray(data.coupons) ? (data.coupons as StoreCouponRow[]) : [],
      checkedAt: typeof data.checkedAt === "number" ? data.checkedAt : null,
    };
  } catch {
    return { error: NETWORK_ERROR };
  }
}

export function StoreAdminClient({
  initialSettings,
  userRole,
  providerStatus = [],
  initialTab,
  initialOrderState,
}: {
  workspaceId?: string;
  userRole?: string;
  initialSettings: StoreSettings;
  providerStatus?: StoreProviderStatusItem[];
  /** Aba vinda da URL (`?aba=`), já conferida contra as abas do papel. */
  initialTab?: TabType | null;
  /** Busca, filtros, ordem e página dos pedidos vindos da URL (A3). */
  initialOrderState: OrderTableState;
}) {
  // Abas por permissão (A2): atendente só vê Pedidos; financeiro, Pedidos e Vendas; editor, Produtos.
  // O servidor recusa de novo cada rota; esconder aqui só evita botão que daria 403.
  const tabs = visibleStoreTabs(userRole);
  const showTab = (tab: TabType) => tabs.includes(tab);
  const canUpdateOrders = can(userRole, "store.orders.update");
  const canSeeCustomers = can(userRole, "store.customers.read");
  const [activeTab, setActiveTab] = useState<TabType>(initialTab && tabs.includes(initialTab) ? initialTab : (tabs[0] ?? "pedidos"));
  const [ordersQuery, setOrdersQuery] = useState("");

  // URL = aba + estado da tabela de pedidos (só quando a aba é Pedidos): dá para recarregar e compartilhar.
  useEffect(() => {
    const params = new URLSearchParams(activeTab === "pedidos" ? ordersQuery : "");
    if (activeTab !== tabs[0]) params.set("aba", activeTab);
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, "", next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- abas fixas durante a página
  }, [activeTab, ordersQuery]);

  const selectTab = (tab: TabType) => setActiveTab(tab);

  // Products state
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(() => showTab("produtos"));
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

  const [productsError, setProductsError] = useState<string | null>(null);
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);
  const [productNotice, setProductNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Pedidos: a tabela (A3) busca a própria página; aqui ficam o resumo e o diálogo.
  const [ordersNotice, setOrdersNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminOrderSummary>(EMPTY_ORDER_SUMMARY);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [ordersReloadKey, setOrdersReloadKey] = useState(0);
  const handleSummary = useCallback((next: AdminOrderSummary) => {
    setSummary(next);
    setSummaryLoaded(true);
  }, []);

  // Gestão de pedido (A0.1: transições pela máquina de estados, no servidor e no banco)
  const [selectedOrder, setSelectedOrder] = useState<AdminStoreOrder | null>(null);
  const openOrder = useCallback((order: AdminStoreOrder) => {
    setOrdersNotice(null);
    setSelectedOrder(order);
  }, []);

  // Settings state
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // Coupons state
  const [coupons, setCoupons] = useState<StoreCouponRow[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(() => showTab("cupons"));
  const [couponsCheckedAt, setCouponsCheckedAt] = useState(0);
  const [couponsError, setCouponsError] = useState<string | null>(null);
  const [pendingCouponId, setPendingCouponId] = useState<string | null>(null);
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

  const applyCoupons = (result: CouponsLoad) => {
    if ("error" in result) setCouponsError(result.error);
    else {
      setCouponsError(null);
      setCoupons(result.coupons);
      if (result.checkedAt !== null) setCouponsCheckedAt(result.checkedAt);
    }
    setCouponsLoading(false);
  };
  const reloadCoupons = () => loadCoupons().then(applyCoupons);

  useEffect(() => {
    if (!showTab("cupons")) return;
    let active = true;
    void loadCoupons().then((result) => {
      if (active) applyCoupons(result);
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
    if (pendingCouponId) return;
    setPendingCouponId(coupon.id);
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
    } finally {
      setPendingCouponId(null);
    }
  };

  const handleDeleteCoupon = async (coupon: StoreCouponRow) => {
    if (pendingCouponId) return;
    setPendingCouponId(coupon.id);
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
    } finally {
      setPendingCouponId(null);
    }
  };

  // Catálogo (lista inteira do workspace; busca, filtro e paginação na tabela).
  const applyProducts = (result: ProductsLoad) => {
    if ("error" in result) setProductsError(result.error);
    else {
      setProductsError(null);
      setProducts(result.products);
    }
    setProductsLoading(false);
  };
  const fetchProducts = () => {
    setProductsLoading(true);
    return loadProducts().then(applyProducts);
  };

  useEffect(() => {
    // Só busca o que o papel pode ver (A2). Pedidos: a própria tabela busca.
    if (!showTab("produtos")) return;
    let active = true;
    void loadProducts().then((result) => {
      if (active) applyProducts(result);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- papel fixo durante a página
  }, []);

  const handleTogglePublish = async (product: StoreProduct) => {
    if (pendingProductId) return;
    const updatedStatus = !product.is_published_in_store;
    setPendingProductId(product.id);
    setProductNotice(null);
    try {
      const res = await fetch("/api/admin/store/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: product.id, is_published_in_store: updatedStatus }),
      });
      if (!res.ok) {
        setProductNotice({ type: "err", text: await readError(res, "Não foi possível alterar a publicação") });
        return;
      }
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, is_published_in_store: updatedStatus } : p)));
      setProductNotice({ type: "ok", text: `${product.name}: ${updatedStatus ? "publicado na loja" : "oculto da loja"}.` });
    } catch {
      setProductNotice({ type: "err", text: NETWORK_ERROR });
    } finally {
      setPendingProductId(null);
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

  const tabCount = (tab: TabType): number | null => {
    if (tab === "produtos") return productsLoading || productsError ? null : products.length;
    if (tab === "pedidos") return summaryLoaded ? summary.totalOrders : null;
    if (tab === "cupons") return couponsLoading || couponsError ? null : coupons.length;
    return null;
  };

  return (
    <div className="store-admin" style={{ display: "grid", gap: "24px" }}>
      {/* Abas (na URL: ?aba=...) */}
      <div className="store-tabs" role="tablist" aria-label="Áreas da gestão da loja">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`store-tab-${tab}`}
            aria-selected={activeTab === tab}
            onClick={() => selectTab(tab)}
            className={`app-nav-item ${activeTab === tab ? "active" : ""}`}
          >
            {TAB_LABEL[tab]}
            {tabCount(tab) !== null ? <span className="tab-count">{formatInteger(tabCount(tab))}</span> : null}
          </button>
        ))}
      </div>

      {tabs.length === 0 && (
        <p className="feedback-error" role="alert">
          Seu papel não tem acesso à Gestão da Loja. Peça ao dono do workspace para ajustar seu papel.
        </p>
      )}

      {/* ABA 1: PRODUTOS */}
      {activeTab === "produtos" && showTab("produtos") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-produtos">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap", marginBottom: "16px" }}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <h2 style={{ fontSize: "18px", fontWeight: "700", color: "var(--text)" }}>Produtos cadastrados na loja</h2>
              <p className="muted">Produtos físicos próprios, infoprodutos digitais e links oficiais de afiliado.</p>
            </div>
            <button type="button" onClick={() => setShowNewProductModal(true)} className="button button-primary">
              Novo produto
            </button>
          </div>

          {productNotice ? (
            <p className={`feedback ${productNotice.type === "ok" ? "feedback-ok" : "feedback-error"} dt-notice`} role={productNotice.type === "ok" ? "status" : "alert"}>
              {productNotice.text}
            </p>
          ) : null}

          <ProductsTable
            products={products}
            status={productsLoading ? "loading" : productsError ? "error" : "ready"}
            errorMessage={productsError}
            onRetry={() => void fetchProducts()}
            onCreate={() => setShowNewProductModal(true)}
            onTogglePublish={(product) => void handleTogglePublish(product)}
            pendingId={pendingProductId}
          />
        </section>
      )}

      {/* ABA 2: PEDIDOS — sempre montada para manter filtros e página ao trocar de aba (A3) */}
      {showTab("pedidos") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-pedidos" hidden={activeTab !== "pedidos"}>
          <div style={{ marginBottom: "16px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "var(--text)" }}>Pedidos da loja virtual</h2>
            <p className="muted">Busque, filtre e acompanhe pagamentos, envio e rastreio. Status muda só pelas regras do pedido.</p>
          </div>

          {ordersNotice ? (
            <p className="feedback feedback-ok dt-notice" role="status">
              {ordersNotice}
            </p>
          ) : null}

          {summaryLoaded && summary.refundDueOrders > 0 ? (
            <p className="feedback feedback-error dt-notice" role="alert">
              {summary.refundDueOrders === 1
                ? "1 pedido fechado recebeu pagamento depois do cancelamento."
                : `${summary.refundDueOrders.toLocaleString("pt-BR")} pedidos fechados receberam pagamento depois do cancelamento.`}{" "}
              O SMKON não aprovou, não entregou e não lançou receita: estorne o valor no provedor. O aviso some quando o provedor confirmar o estorno.
            </p>
          ) : null}
          <OrdersTable
            initialState={initialOrderState}
            canSeeCustomers={canSeeCustomers}
            canUpdate={canUpdateOrders}
            onManage={openOrder}
            reloadKey={ordersReloadKey}
            onQueryChange={setOrdersQuery}
            onSummary={handleSummary}
          />
        </section>
      )}

      {/* ABA 3: VENDAS & MÉTRICAS */}
      {activeTab === "metricas" && showTab("metricas") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-metricas">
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
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-aparencia">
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
        <section role="tabpanel" aria-labelledby="store-tab-cupons" style={{ display: "grid", gap: "18px" }}>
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
                  id="coupon-code"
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

          <div className="panel" id="cupons-cadastrados">
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text)", marginBottom: "14px" }}>Cupons cadastrados</h3>
            <CouponsTable
              coupons={coupons}
              checkedAt={couponsCheckedAt}
              status={couponsLoading ? "loading" : couponsError ? "error" : "ready"}
              errorMessage={couponsError}
              onRetry={() => void reloadCoupons()}
              onToggle={(coupon) => void handleToggleCoupon(coupon)}
              onDelete={(coupon) => void handleDeleteCoupon(coupon)}
              pendingId={pendingCouponId}
              onCreate={() => document.getElementById("coupon-code")?.focus()}
            />
          </div>
        </section>
      )}

      {/* Orçamentos & Preços (Simulador V2) */}
      {activeTab === "orcamentos" && showTab("orcamentos") && (
        <section className="panel">
          <QuotesAdminPanel />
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
            setOrdersReloadKey((key) => key + 1);
          }}
        />
      )}
    </div>
  );
}

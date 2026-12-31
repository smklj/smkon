"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import type {
  StoreBanner,
  StoreCategoryNav,
  StoreFulfillmentMode,
  StoreProduct,
  StoreSettings,
  StoreSocialLinks,
} from "@/lib/store/types";
import type { StoreSettingsPatch } from "@/lib/commerce/store-settings";
import { OrderManageDialog } from "@/components/admin/store/OrderManageDialog";
import { OrderDetailDialog } from "@/components/admin/store/OrderDetailDialog";
import { StoreAnalyticsPanel } from "@/components/admin/store/StoreAnalyticsPanel";
import { OrdersTable } from "@/components/admin/store/OrdersTable";
import { ProductsTable } from "@/components/admin/store/ProductsTable";
import { ProductVariantsDialog } from "@/components/admin/store/ProductVariantsDialog";
import { ReviewsModerationPanel } from "@/components/admin/store/ReviewsModerationPanel";
import { CouponsTable, type StoreCouponRow } from "@/components/admin/store/CouponsTable";
import { StoreProviderStatus, type StoreProviderStatusItem } from "@/components/admin/store/StoreProviderStatus";
import { QuotesAdminPanel } from "@/components/admin/store/QuotesAdminPanel";
import { compressProductImage } from "@/lib/admin/image-compress";
import { EMPTY_ORDER_SUMMARY, ORDER_TABLE_SPEC, type AdminOrderSummary, type AdminStoreOrder, type OrderTableState } from "@/lib/admin/store-orders";
import { formatCents, formatInteger, tableQuery } from "@/lib/admin/table";
import { can, visibleStoreTabs, type StoreTab } from "@/lib/admin/permissions";
import { useModalA11y } from "@/lib/ui/use-modal-a11y";

const formatBRL = (cents: number | null) => formatCents(cents);

type TabType = StoreTab;

type AdminStoreProduct = StoreProduct & {
  digital_asset_path?: string | null;
  digital_external_url?: string | null;
};

type DigitalDeliveryOption = "" | "file" | "link" | "license_key" | "course_access";

type ProductFormState = {
  fulfillment_mode: StoreFulfillmentMode;
  name: string;
  short_description: string;
  description: string;
  category: string;
  subcategory: string;
  sku: string;
  price_brl: string;
  compare_at_price_brl: string;
  stock_quantity: string;
  track_inventory: boolean;
  weight_grams: string;
  height_cm: string;
  width_cm: string;
  length_cm: string;
  image_urls_text: string;
  affiliate_url: string;
  digital_delivery_type: DigitalDeliveryOption;
  digital_asset_path: string;
  digital_external_url: string;
  digital_instructions: string;
  digital_benefits_text: string;
  brand: string;
  gtin_ean: string;
  ncm: string;
  cost_brl: string;
  video_url: string;
  is_published_in_store: boolean;
  is_featured: boolean;
  is_bestseller: boolean;
  is_new_arrival: boolean;
};

const TAB_LABEL: Record<TabType, string> = {
  produtos: "Produtos",
  pedidos: "Pedidos e envios",
  metricas: "Vendas e métricas",
  cupons: "Cupons",
  aparencia: "Aparência e integrações",
  orcamentos: "Orçamentos & Preços",
};

const NETWORK_ERROR = "Sem conexão com o servidor. Confira a internet e tente de novo.";

function centsToBrlInput(cents: number | null | undefined): string {
  if (typeof cents !== "number" || !Number.isFinite(cents) || cents <= 0) return "";
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** Converte entrada em reais ("149,90", "1.299,90" ou "149.90") para centavos inteiros. */
function parseBrlToCents(raw: string): number | null {
  const cleaned = raw.replace(/R\$/gi, "").replace(/\s+/g, "").trim();
  if (!cleaned) return null;
  let normalized = cleaned;
  if (cleaned.includes(",")) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, "");
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

function parseOptionalInt(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isInteger(value)) return null;
  return value;
}

function parseOptionalDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function normalizeDigitalDeliveryOption(raw: string | null | undefined): DigitalDeliveryOption {
  if (raw === "file" || raw === "link" || raw === "license_key" || raw === "course_access") return raw;
  if (raw === "file_download") return "file";
  if (raw === "external_access") return "link";
  return "";
}

function createEmptyProductForm(defaultCategory: string): ProductFormState {
  return {
    fulfillment_mode: "internal_physical",
    name: "",
    short_description: "",
    description: "",
    category: defaultCategory || "Tecnologia",
    subcategory: "",
    sku: "",
    price_brl: "",
    compare_at_price_brl: "",
    stock_quantity: "10",
    track_inventory: true,
    weight_grams: "300",
    height_cm: "10",
    width_cm: "15",
    length_cm: "20",
    image_urls_text: "",
    affiliate_url: "",
    digital_delivery_type: "file",
    digital_asset_path: "",
    digital_external_url: "",
    digital_instructions: "",
    digital_benefits_text: "",
    brand: "",
    gtin_ean: "",
    ncm: "",
    cost_brl: "",
    video_url: "",
    is_published_in_store: true,
    is_featured: false,
    is_bestseller: false,
    is_new_arrival: false,
  };
}

function productToForm(product: AdminStoreProduct): ProductFormState {
  return {
    fulfillment_mode: product.fulfillment_mode,
    name: product.name ?? "",
    short_description: product.short_description ?? "",
    description: product.description ?? "",
    category: product.category ?? "Tecnologia",
    subcategory: product.subcategory ?? "",
    sku: product.sku ?? "",
    price_brl: centsToBrlInput(product.price_cents),
    compare_at_price_brl: centsToBrlInput(product.compare_at_price_cents),
    stock_quantity: String(product.stock_quantity ?? 0),
    track_inventory: Boolean(product.track_inventory),
    weight_grams: product.weight_grams ? String(product.weight_grams) : "",
    height_cm: product.height_cm ? String(product.height_cm) : "",
    width_cm: product.width_cm ? String(product.width_cm) : "",
    length_cm: product.length_cm ? String(product.length_cm) : "",
    image_urls_text: (product.image_urls ?? []).join("\n"),
    affiliate_url: product.affiliate_url ?? "",
    digital_delivery_type: normalizeDigitalDeliveryOption(product.digital_delivery_type),
    digital_asset_path: product.digital_asset_path ?? "",
    digital_external_url: product.digital_external_url ?? "",
    digital_instructions: product.digital_instructions ?? "",
    digital_benefits_text: (product.digital_benefits ?? []).join("\n"),
    brand: product.brand ?? "",
    gtin_ean: product.gtin_ean ?? "",
    ncm: product.ncm ?? "",
    cost_brl: centsToBrlInput(product.cost_cents),
    video_url: product.video_url ?? "",
    is_published_in_store: Boolean(product.is_published_in_store),
    is_featured: Boolean(product.is_featured),
    is_bestseller: Boolean(product.is_bestseller),
    is_new_arrival: Boolean(product.is_new_arrival),
  };
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: unknown };
  return typeof data.error === "string" ? data.error : `${fallback} (erro ${res.status}).`;
}

type ProductsLoad = { products: AdminStoreProduct[] } | { error: string };
type CouponsLoad = { coupons: StoreCouponRow[]; checkedAt: number | null } | { error: string };

/** Lê o catálogo; erro de rede ou do servidor vira mensagem (nunca lista vazia falsa). */
async function loadProducts(): Promise<ProductsLoad> {
  try {
    const res = await fetch("/api/admin/store/products", { cache: "no-store" });
    if (!res.ok) return { error: await readError(res, "Não foi possível carregar o catálogo") };
    const data = (await res.json()) as { products?: unknown };
    return { products: Array.isArray(data.products) ? (data.products as AdminStoreProduct[]) : [] };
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
  workspaceId,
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
  const [ordersQuery, setOrdersQuery] = useState(() => tableQuery(ORDER_TABLE_SPEC, initialOrderState));
  const productModalTitleId = useId();
  const productModalRef = useRef<HTMLDivElement>(null);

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
  const [products, setProducts] = useState<AdminStoreProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(() => showTab("produtos"));
  const [productsView, setProductsView] = useState<"catalog" | "reviews">("catalog");
  const [pendingReviewsCount, setPendingReviewsCount] = useState<number | null>(null);
  const [variantsProduct, setVariantsProduct] = useState<StoreProduct | null>(null);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadingDigital, setUploadingDigital] = useState(false);
  const [confirmArchiveProduct, setConfirmArchiveProduct] = useState<StoreProduct | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<StoreProduct | null>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminStoreProduct | null>(null);
  const [productForm, setProductForm] = useState<ProductFormState>(() =>
    createEmptyProductForm(initialSettings.categories_nav?.[0]?.name ?? "Tecnologia"),
  );
  const [savingProduct, setSavingProduct] = useState(false);
  const [productModalError, setProductModalError] = useState<string | null>(null);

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
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);
  const openOrder = useCallback((order: AdminStoreOrder) => {
    setOrdersNotice(null);
    setSelectedOrder(order);
  }, []);
  const inspectOrder = useCallback((order: AdminStoreOrder) => {
    setOrdersNotice(null);
    setInspectOrderId(order.id);
  }, []);

  // Settings state
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);
  const [freeShippingMinBrl, setFreeShippingMinBrl] = useState(() => centsToBrlInput(initialSettings.free_shipping_min_cents));
  const [pixDiscountInput, setPixDiscountInput] = useState(() =>
    initialSettings.payment_terms?.pixDiscountPercent ? String(initialSettings.payment_terms.pixDiscountPercent) : "",
  );
  const [maxInstallmentsInput, setMaxInstallmentsInput] = useState(() =>
    initialSettings.payment_terms?.maxInterestFreeInstallments
      ? String(initialSettings.payment_terms.maxInterestFreeInstallments)
      : "",
  );
  const [minInstallmentBrl, setMinInstallmentBrl] = useState(() =>
    centsToBrlInput(initialSettings.payment_terms?.minInstallmentCents ?? 500),
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Coupons state
  const [coupons, setCoupons] = useState<StoreCouponRow[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(() => showTab("cupons"));
  const [couponsCheckedAt, setCouponsCheckedAt] = useState(0);
  const [couponsError, setCouponsError] = useState<string | null>(null);
  const [pendingCouponId, setPendingCouponId] = useState<string | null>(null);
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState<StoreCouponRow | null>(null);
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

  // Acessibilidade do modal de produto (Escape, focus trap, restauração e lock de scroll).
  useModalA11y(productModalRef, productModalOpen, () => {
    if (!savingProduct) setProductModalOpen(false);
  });
  useModalA11y(deleteModalRef, confirmDeleteProduct !== null, () => {
    if (!pendingProductId) setConfirmDeleteProduct(null);
  });

  const openCreateProduct = () => {
    setEditingProduct(null);
    setProductModalError(null);
    setProductForm(createEmptyProductForm(settings.categories_nav?.[0]?.name ?? "Tecnologia"));
    setProductModalOpen(true);
  };

  const openEditProduct = (product: StoreProduct) => {
    const adminProd = product as AdminStoreProduct;
    setEditingProduct(adminProd);
    setProductModalError(null);
    setProductForm(productToForm(adminProd));
    setProductModalOpen(true);
  };

  const closeProductModal = () => {
    if (savingProduct) return;
    setProductModalOpen(false);
    setProductModalError(null);
  };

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
          expires_at: newCoupon.expires_at ? `${newCoupon.expires_at}T23:59:59-03:00` : null,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string; coupon?: { code?: string } };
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
        setCouponFeedback({ type: "err", text: await readError(res, "Erro ao atualizar status do cupom") });
      }
    } catch {
      setCouponFeedback({ type: "err", text: "Erro de comunicação ao atualizar cupom." });
    } finally {
      setPendingCouponId(null);
    }
  };

  const handleConfirmDeleteCoupon = async () => {
    if (!confirmDeleteCoupon || pendingCouponId) return;
    const coupon = confirmDeleteCoupon;
    setPendingCouponId(coupon.id);
    setCouponFeedback(null);
    try {
      const res = await fetch(`/api/admin/store/coupons?id=${encodeURIComponent(coupon.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConfirmDeleteCoupon(null);
        setCouponFeedback({ type: "ok", text: `Cupom ${coupon.code} removido.` });
        await reloadCoupons();
      } else {
        setCouponFeedback({ type: "err", text: await readError(res, "Erro ao remover cupom") });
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

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;
    setProductModalError(null);

    const priceCents = parseBrlToCents(productForm.price_brl);
    if (!productForm.name.trim()) {
      setProductModalError("Informe o nome do produto.");
      return;
    }
    if (priceCents === null || priceCents <= 0) {
      setProductModalError("Informe um preço de venda válido em reais (ex.: 149,90).");
      return;
    }

    const compareAtCents = productForm.compare_at_price_brl.trim()
      ? parseBrlToCents(productForm.compare_at_price_brl)
      : null;
    if (productForm.compare_at_price_brl.trim() && (compareAtCents === null || compareAtCents <= 0)) {
      setProductModalError('Preço "de" inválido. Use o formato 199,90 ou deixe em branco.');
      return;
    }
    if (compareAtCents !== null && compareAtCents <= priceCents) {
      setProductModalError('Preço "de" precisa ser maior que o preço de venda.');
      return;
    }

    const isPhysical = productForm.fulfillment_mode === "internal_physical";
    const isDigital = productForm.fulfillment_mode === "internal_digital";
    const isAffiliate = productForm.fulfillment_mode === "external_affiliate";
    const hasVariants = (editingProduct?.variant_option_names?.length ?? 0) > 0;

    if (isAffiliate && !productForm.affiliate_url.trim()) {
      setProductModalError("Informe o link oficial https:// da Shopee para produtos de afiliado.");
      return;
    }

    const parsedStock = parseOptionalInt(productForm.stock_quantity);
    if (isPhysical && !hasVariants && (parsedStock === null || parsedStock < 0)) {
      setProductModalError("Informe um estoque inteiro igual ou maior que zero.");
      return;
    }

    const imageUrls = productForm.image_urls_text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const digitalBenefits = productForm.digital_benefits_text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const commonPayload: Record<string, unknown> = {
      name: productForm.name.trim(),
      short_description: productForm.short_description.trim() || null,
      description: productForm.description.trim() || null,
      category: productForm.category.trim() || "Geral",
      subcategory: productForm.subcategory.trim() || null,
      sku: productForm.sku.trim() || null,
      price_cents: priceCents,
      compare_at_price_cents: compareAtCents,
      image_urls: imageUrls,
      is_published_in_store: productForm.is_published_in_store,
      is_featured: productForm.is_featured,
      is_bestseller: productForm.is_bestseller,
      is_new_arrival: productForm.is_new_arrival,
      track_inventory: isPhysical ? productForm.track_inventory : false,
      weight_grams: isPhysical ? parseOptionalInt(productForm.weight_grams) : null,
      height_cm: isPhysical ? parseOptionalDecimal(productForm.height_cm) : null,
      width_cm: isPhysical ? parseOptionalDecimal(productForm.width_cm) : null,
      length_cm: isPhysical ? parseOptionalDecimal(productForm.length_cm) : null,
      affiliate_url: isAffiliate ? productForm.affiliate_url.trim() || null : null,
      digital_delivery_type: isDigital ? productForm.digital_delivery_type || null : null,
      digital_asset_path: isDigital ? productForm.digital_asset_path.trim() || null : null,
      digital_external_url: isDigital ? productForm.digital_external_url.trim() || null : null,
      digital_instructions: isDigital ? productForm.digital_instructions.trim() || null : null,
      digital_benefits: isDigital ? digitalBenefits : [],
      ...(productForm.brand.trim() ? { brand: productForm.brand.trim() } : { brand: null }),
      ...(productForm.gtin_ean.trim() ? { gtin_ean: productForm.gtin_ean.replace(/\D/g, "") } : { gtin_ean: null }),
      ...(productForm.ncm.trim() ? { ncm: productForm.ncm.replace(/\D/g, "") } : { ncm: null }),
      ...(productForm.cost_brl.trim() ? { cost_cents: parseBrlToCents(productForm.cost_brl) } : { cost_cents: null }),
      ...(productForm.video_url.trim() ? { video_url: productForm.video_url.trim() } : { video_url: null }),
    };

    if (!hasVariants) {
      commonPayload.stock_quantity = isPhysical ? (parsedStock ?? 0) : 0;
    }

    setSavingProduct(true);
    setProductNotice(null);
    try {
      const isEdit = editingProduct !== null;
      const res = await fetch("/api/admin/store/products", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEdit
            ? { id: editingProduct.id, ...commonPayload }
            : { fulfillment_mode: productForm.fulfillment_mode, ...commonPayload },
        ),
      });

      if (!res.ok) {
        setProductModalError(await readError(res, isEdit ? "Erro ao atualizar produto" : "Erro ao cadastrar produto"));
        return;
      }

      const savedName = productForm.name.trim();
      setProductModalOpen(false);
      setEditingProduct(null);
      setProductNotice({
        type: "ok",
        text: isEdit ? `Produto "${savedName}" atualizado e vitrine revalidada.` : `Produto "${savedName}" cadastrado com sucesso.`,
      });
      await fetchProducts();
    } catch {
      setProductModalError(NETWORK_ERROR);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsNotice(null);

    const freeShippingCents = freeShippingMinBrl.trim() ? parseBrlToCents(freeShippingMinBrl) : null;
    if (freeShippingMinBrl.trim() && (freeShippingCents === null || freeShippingCents <= 0)) {
      setSettingsNotice({ type: "err", text: "Frete grátis mínimo inválido. Informe um valor em reais (ex.: 299,00) ou deixe vazio." });
      setSavingSettings(false);
      return;
    }

    const minInstallmentCents = parseBrlToCents(minInstallmentBrl || "5,00");
    if (minInstallmentCents === null || minInstallmentCents < 100) {
      setSettingsNotice({ type: "err", text: "Parcela mínima deve ser de pelo menos R$ 1,00." });
      setSavingSettings(false);
      return;
    }

    const maxInstallments = maxInstallmentsInput.trim() ? Number(maxInstallmentsInput.trim()) : null;
    if (
      maxInstallments !== null &&
      (!Number.isInteger(maxInstallments) || maxInstallments < 2 || maxInstallments > 24)
    ) {
      setSettingsNotice({ type: "err", text: "Parcelas sem juros deve ficar entre 2 e 24, ou vazio para não anunciar." });
      setSavingSettings(false);
      return;
    }

    const pixDiscountPercent = pixDiscountInput.trim() ? Number(pixDiscountInput.trim().replace(",", ".")) : null;
    if (
      pixDiscountPercent !== null &&
      (!Number.isFinite(pixDiscountPercent) || pixDiscountPercent <= 0 || pixDiscountPercent > 30)
    ) {
      setSettingsNotice({ type: "err", text: "Desconto PIX deve ficar entre 0,5% e 30%, ou vazio para desativar." });
      setSavingSettings(false);
      return;
    }

    const cleanSocialLinks: StoreSocialLinks = {};
    for (const key of ["instagram", "tiktok", "youtube", "whatsapp", "shopee"] as const) {
      const value = settings.social_links?.[key]?.trim();
      if (value) cleanSocialLinks[key] = value;
    }

    const cleanCategories: StoreCategoryNav[] = (settings.categories_nav ?? [])
      .map((cat, index) => ({
        id: cat.id?.trim() || `cat-${index + 1}`,
        name: cat.name.trim(),
        slug: toSlug(cat.slug.trim() || cat.name.trim()),
        ...(cat.description?.trim() ? { description: cat.description.trim() } : {}),
      }))
      .filter((cat) => cat.name.length > 0 && cat.slug.length > 0);

    const cleanBanners: StoreBanner[] = (settings.hero_banners ?? [])
      .map((banner, index) => ({
        id: banner.id?.trim() || `banner-${index + 1}`,
        title: banner.title.trim(),
        ...(banner.subtitle?.trim() ? { subtitle: banner.subtitle.trim() } : {}),
        ...(banner.badge_text?.trim() ? { badge_text: banner.badge_text.trim() } : {}),
        cta_text: banner.cta_text.trim(),
        cta_href: banner.cta_href.trim(),
        image_url: banner.image_url.trim(),
        ...(banner.mobile_image_url?.trim() ? { mobile_image_url: banner.mobile_image_url.trim() } : {}),
        active: banner.active !== false,
      }))
      .filter((banner) => banner.title.length > 0);

    // Envia SOMENTE campos da allowlist de `parseStoreSettingsPatch` (nunca id/organization_id/updated_at/payment_terms).
    const patch: StoreSettingsPatch = {
      store_name: settings.store_name.trim(),
      store_tagline: settings.store_tagline.trim(),
      logo_url: settings.logo_url?.trim() || null,
      is_store_active: Boolean(settings.is_store_active),
      announcement_bar: {
        enabled: Boolean(settings.announcement_bar?.enabled),
        text: settings.announcement_bar?.text?.trim() ?? "",
        ...(settings.announcement_bar?.link?.trim() ? { link: settings.announcement_bar.link.trim() } : {}),
      },
      legal_business_name: settings.legal_business_name?.trim() || null,
      legal_document: settings.legal_document?.trim() || null,
      legal_address: settings.legal_address?.trim() || null,
      support_email: settings.support_email?.trim() || null,
      support_whatsapp: settings.support_whatsapp?.trim() || null,
      support_hours_label: settings.support_hours_label?.trim() || null,
      shipping_origin_cep: settings.shipping_origin_cep.replace(/\D/g, ""),
      free_shipping_min_cents: freeShippingCents,
      max_interest_free_installments: maxInstallments,
      min_installment_cents: minInstallmentCents,
      pix_discount_percent: pixDiscountPercent,
      store_alert_email: settings.store_alert_email?.trim() || null,
      meta_pixel_id: settings.meta_pixel_id?.trim() || null,
      ga4_measurement_id: settings.ga4_measurement_id?.trim() || null,
      google_ads_id: settings.google_ads_id?.trim() || null,
      tiktok_pixel_id: settings.tiktok_pixel_id?.trim() || null,
      social_links: cleanSocialLinks,
      categories_nav: cleanCategories,
      hero_banners: cleanBanners,
    };

    try {
      const res = await fetch("/api/admin/store/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string; settings?: StoreSettings };
      if (!res.ok) {
        setSettingsNotice({ type: "err", text: data.error || `Falha ao salvar configurações (erro ${res.status}).` });
        return;
      }

      if (data.settings) {
        setSettings(data.settings);
        setFreeShippingMinBrl(centsToBrlInput(data.settings.free_shipping_min_cents));
        setMaxInstallmentsInput(
          data.settings.payment_terms?.maxInterestFreeInstallments
            ? String(data.settings.payment_terms.maxInterestFreeInstallments)
            : "",
        );
        setMinInstallmentBrl(centsToBrlInput(data.settings.payment_terms?.minInstallmentCents ?? 500));
        setPixDiscountInput(
          data.settings.payment_terms?.pixDiscountPercent ? String(data.settings.payment_terms.pixDiscountPercent) : "",
        );
      }
      setSettingsNotice({ type: "ok", text: "Configurações salvas e vitrine revalidada com sucesso." });
    } catch {
      setSettingsNotice({ type: "err", text: NETWORK_ERROR });
    } finally {
      setSavingSettings(false);
    }
  };

  const updateCategory = (index: number, patch: Partial<StoreCategoryNav>) => {
    setSettings((prev) => ({
      ...prev,
      categories_nav: (prev.categories_nav ?? []).map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    }));
  };

  const addCategory = () => {
    setSettings((prev) => {
      const current = prev.categories_nav ?? [];
      if (current.length >= 12) return prev;
      return {
        ...prev,
        categories_nav: [...current, { id: `cat-${Date.now()}`, name: "", slug: "" }],
      };
    });
  };

  const removeCategory = (index: number) => {
    setSettings((prev) => ({
      ...prev,
      categories_nav: (prev.categories_nav ?? []).filter((_, idx) => idx !== index),
    }));
  };

  const updateBanner = (index: number, patch: Partial<StoreBanner>) => {
    setSettings((prev) => ({
      ...prev,
      hero_banners: (prev.hero_banners ?? []).map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    }));
  };

  const addBanner = () => {
    setSettings((prev) => {
      const current = prev.hero_banners ?? [];
      if (current.length >= 6) return prev;
      return {
        ...prev,
        hero_banners: [
          ...current,
          {
            id: `banner-${Date.now()}`,
            badge_text: "Curadoria SMKON",
            title: "",
            subtitle: "",
            cta_text: "Explorar catálogo",
            cta_href: "/loja/produtos",
            image_url: "/brand/hero-luxury-gold.jpg",
            active: true,
          },
        ],
      };
    });
  };

  const removeBanner = (index: number) => {
    setSettings((prev) => ({
      ...prev,
      hero_banners: (prev.hero_banners ?? []).filter((_, idx) => idx !== index),
    }));
  };

  const tabCount = (tab: TabType): number | null => {
    if (tab === "produtos") return productsLoading || productsError ? null : products.length;
    if (tab === "pedidos") return summaryLoaded ? summary.totalOrders : null;
    if (tab === "cupons") return couponsLoading || couponsError ? null : coupons.length;
    return null;
  };

  const isPhysicalForm = productForm.fulfillment_mode === "internal_physical";
  const isDigitalForm = productForm.fulfillment_mode === "internal_digital";
  const isAffiliateForm = productForm.fulfillment_mode === "external_affiliate";
  const editingHasVariants = (editingProduct?.variant_option_names?.length ?? 0) > 0;
  const assetPrefixHint = workspaceId && workspaceId !== "default" ? `${workspaceId}/arquivo.zip` : "<org-id>/arquivo.zip";
  const currentImageUrls = productForm.image_urls_text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const updateImageUrlList = (nextUrls: string[]) => {
    setProductForm((prev) => ({ ...prev, image_urls_text: nextUrls.join("\n") }));
  };

  const handleUploadProductImages = async (files: FileList | null, options?: { asCover?: boolean }) => {
    if (!files || files.length === 0 || uploadingImages) return;
    setProductModalError(null);

    const allowedMimes = new Set(["image/jpeg", "image/png", "image/webp"]);
    const maxBytes = 5 * 1024 * 1024;
    const rawList = Array.from(files);
    for (const f of rawList) {
      if (!allowedMimes.has((f.type || "").toLowerCase())) {
        setProductModalError(`Formato não suportado em "${f.name}". Use JPG, PNG ou WebP.`);
        return;
      }
      if (f.size <= 0 || f.size > maxBytes) {
        setProductModalError(`A imagem "${f.name}" excede o limite de 5 MB.`);
        return;
      }
    }

    const existing = currentImageUrls;
    const remainingSlots = options?.asCover ? Math.max(1, 12 - existing.length) : Math.max(0, 12 - existing.length);
    if (!options?.asCover && remainingSlots === 0) {
      setProductModalError("Limite de 12 fotos por produto atingido.");
      return;
    }

    const toProcess = options?.asCover ? rawList.slice(0, 1) : rawList.slice(0, remainingSlots);
    setUploadingImages(true);
    const uploaded: string[] = [];
    try {
      for (const rawFile of toProcess) {
        const compressed = await compressProductImage(rawFile);
        const body = new FormData();
        body.append("file", compressed);

        const res = await fetch("/api/admin/store/products/upload", {
          method: "POST",
          body,
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          setProductModalError(data.error || `Falha ao enviar ${rawFile.name}.`);
          break;
        }
        uploaded.push(data.url);
      }

      if (uploaded.length > 0) {
        if (options?.asCover) {
          const rest = existing.filter((u) => u !== uploaded[0]).slice(0, 11);
          updateImageUrlList([uploaded[0], ...rest]);
        } else {
          updateImageUrlList([...existing, ...uploaded].slice(0, 12));
        }
      }
    } catch {
      setProductModalError("Erro ao comprimir ou enviar as fotos selecionadas.");
    } finally {
      setUploadingImages(false);
    }
  };

  const handleUploadDigitalFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || uploadingDigital) return;
    setProductModalError(null);
    setUploadingDigital(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/admin/store/products/upload-digital", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { path?: string; error?: string };
      if (!res.ok || !data.path) {
        setProductModalError(data.error || "Falha ao enviar arquivo digital.");
        return;
      }
      setProductForm((prev) => ({ ...prev, digital_delivery_type: "file", digital_asset_path: data.path! }));
    } catch {
      setProductModalError("Sem conexão ao enviar arquivo digital.");
    } finally {
      setUploadingDigital(false);
    }
  };

  const handleArchiveProduct = async (product: StoreProduct) => {
    setPendingProductId(product.id);
    setProductNotice(null);
    try {
      const res = await fetch(`/api/admin/store/products?id=${encodeURIComponent(product.id)}`, { method: "DELETE" });
      if (!res.ok) {
        setProductNotice({ type: "err", text: await readError(res, "Não foi possível arquivar o produto") });
        return;
      }
      setConfirmArchiveProduct(null);
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      setProductNotice({ type: "ok", text: `Produto "${product.name}" arquivado e removido da vitrine.` });
      await fetchProducts();
    } catch {
      setProductNotice({ type: "err", text: NETWORK_ERROR });
    } finally {
      setPendingProductId(null);
    }
  };

  const handleDeleteProductPermanently = async (product: StoreProduct) => {
    setPendingProductId(product.id);
    setProductNotice(null);
    try {
      const res = await fetch(`/api/admin/store/products?id=${encodeURIComponent(product.id)}&permanent=1`, { method: "DELETE" });
      if (!res.ok) {
        setConfirmDeleteProduct(null);
        setProductNotice({ type: "err", text: await readError(res, "Não foi possível excluir o produto") });
        return;
      }
      setConfirmDeleteProduct(null);
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      setProductNotice({ type: "ok", text: `Produto "${product.name}" excluído permanentemente.` });
      await fetchProducts();
    } catch {
      setProductNotice({ type: "err", text: NETWORK_ERROR });
    } finally {
      setPendingProductId(null);
    }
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
            aria-controls={`store-panel-${tab}`}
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
        <p className="feedback feedback-error" role="alert">
          Seu papel não tem acesso à Gestão da Loja. Peça ao dono do workspace para ajustar seu papel.
        </p>
      )}

      {/* ABA 1: PRODUTOS & AVALIAÇÕES */}
      {activeTab === "produtos" && showTab("produtos") && (
        <section id="store-panel-produtos" className="panel" role="tabpanel" aria-labelledby="store-tab-produtos">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap", marginBottom: "16px" }}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <h2 style={{ fontSize: "18px", fontWeight: "700", color: "var(--text)" }}>
                {productsView === "catalog" ? "Produtos cadastrados na loja" : "Moderação de avaliações"}
              </h2>
              <p className="muted">
                {productsView === "catalog"
                  ? "Produtos físicos próprios (com dimensões Melhor Envio e variações), infoprodutos digitais e achados da Shopee."
                  : "Aprove ou rejeite avaliações enviadas por compradores verificados antes de publicá-las na página do produto."}
              </p>
            </div>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <div className="store-subtabs" role="group" aria-label="Visão da aba Produtos">
                <button
                  type="button"
                  className={`button button-small ${productsView === "catalog" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setProductsView("catalog")}
                >
                  Catálogo
                </button>
                <button
                  type="button"
                  className={`button button-small ${productsView === "reviews" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setProductsView("reviews")}
                >
                  Avaliações{pendingReviewsCount !== null ? ` (${pendingReviewsCount})` : ""}
                </button>
              </div>
              {productsView === "catalog" ? (
                <button type="button" onClick={openCreateProduct} className="button button-primary">
                  Novo produto
                </button>
              ) : null}
            </div>
          </div>

          {productsView === "catalog" ? (
            <>
              {productNotice ? (
                <p className={`feedback ${productNotice.type === "ok" ? "feedback-ok" : "feedback-error"} dt-notice`} role={productNotice.type === "ok" ? "status" : "alert"}>
                  {productNotice.text}
                </p>
              ) : null}

              {confirmArchiveProduct ? (
                <div className="feedback feedback-error dt-notice" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <span>Arquivar &ldquo;{confirmArchiveProduct.name}&rdquo;? O produto sairá da vitrine (pedidos antigos são preservados).</span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" className="button button-secondary button-small" onClick={() => setConfirmArchiveProduct(null)}>
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="button button-danger button-small"
                      disabled={pendingProductId === confirmArchiveProduct.id}
                      onClick={() => void handleArchiveProduct(confirmArchiveProduct)}
                    >
                      Confirmar arquivamento
                    </button>
                  </div>
                </div>
              ) : null}

              <ProductsTable
                products={products}
                status={productsLoading ? "loading" : productsError ? "error" : "ready"}
                errorMessage={productsError}
                onRetry={() => void fetchProducts()}
                onCreate={openCreateProduct}
                onEdit={openEditProduct}
                onVariants={(product) => setVariantsProduct(product)}
                onArchive={(product) => {
                  setConfirmDeleteProduct(null);
                  setConfirmArchiveProduct(product);
                }}
                onPermanentDelete={(product) => {
                  setConfirmArchiveProduct(null);
                  setConfirmDeleteProduct(product);
                }}
                onTogglePublish={(product) => void handleTogglePublish(product)}
                pendingId={pendingProductId}
              />

              {confirmDeleteProduct ? (
                <div
                  className="modal-backdrop"
                  role="presentation"
                  onClick={() => {
                    if (!pendingProductId) setConfirmDeleteProduct(null);
                  }}
                >
                  <div
                    ref={deleteModalRef}
                    className="modal-card"
                    style={{ maxWidth: 460 }}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-product-modal-title"
                    tabIndex={-1}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <header className="modal-head">
                      <div>
                        <p className="kicker">Exclusão permanente</p>
                        <h3 id="delete-product-modal-title">Excluir &ldquo;{confirmDeleteProduct.name}&rdquo;?</h3>
                      </div>
                      <button
                        type="button"
                        className="button button-ghost button-small"
                        onClick={() => setConfirmDeleteProduct(null)}
                        disabled={pendingProductId === confirmDeleteProduct.id}
                      >
                        Fechar
                      </button>
                    </header>
                    <p className="muted" style={{ margin: "12px 0 20px" }}>
                      Esta ação remove o produto, suas variações e imagens do Storage permanentemente. Se houver vendas ou entregas vinculadas, use Arquivar.
                    </p>
                    <footer className="modal-foot" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => setConfirmDeleteProduct(null)}
                        disabled={pendingProductId === confirmDeleteProduct.id}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="button button-danger"
                        disabled={pendingProductId === confirmDeleteProduct.id}
                        aria-busy={pendingProductId === confirmDeleteProduct.id || undefined}
                        onClick={() => void handleDeleteProductPermanently(confirmDeleteProduct)}
                      >
                        {pendingProductId === confirmDeleteProduct.id ? "Excluindo…" : "Excluir permanentemente"}
                      </button>
                    </footer>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <ReviewsModerationPanel onPendingCount={setPendingReviewsCount} />
          )}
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
            onInspect={inspectOrder}
            reloadKey={ordersReloadKey}
            onQueryChange={setOrdersQuery}
            onSummary={handleSummary}
          />
        </section>
      )}

      {/* ABA 3: VENDAS & MÉTRICAS */}
      {activeTab === "metricas" && showTab("metricas") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-metricas">
          <div style={{ marginBottom: "20px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "var(--text)" }}>
              Desempenho Comercial da Loja
            </h2>
            <p className="muted">
              Receita aprovada = soma dos pedidos com pagamento aprovado pelo provedor, sobre todos os pedidos da loja.
              Cancelados e estornados ficam fora. Valores ainda não liquidados pelo provedor.
            </p>
          </div>

          <div className="store-admin-metrics">
            <div className="store-admin-kpi">
              <span className="store-admin-kpi-label">Receita aprovada</span>
              <strong className="store-admin-kpi-value">{summaryLoaded ? formatBRL(summary.approvedRevenueCents) : "Carregando…"}</strong>
            </div>

            <div className="store-admin-kpi">
              <span className="store-admin-kpi-label">Pedidos aprovados</span>
              <strong className="store-admin-kpi-value is-ok">{summaryLoaded ? formatInteger(summary.approvedOrders) : "—"}</strong>
            </div>

            <div className="store-admin-kpi">
              <span className="store-admin-kpi-label">Ticket médio (aprovados)</span>
              <strong className="store-admin-kpi-value">{summaryLoaded ? formatBRL(summary.approvedAverageTicketCents) : "—"}</strong>
            </div>

            <div className="store-admin-kpi">
              <span className="store-admin-kpi-label">Aguardando pagamento</span>
              <strong className="store-admin-kpi-value is-warn">{summaryLoaded ? formatInteger(summary.pendingPaymentOrders) : "—"}</strong>
            </div>
          </div>

          <StoreAnalyticsPanel />
        </section>
      )}

      {/* ABA 4: APARÊNCIA & INTEGRAÇÕES */}
      {activeTab === "aparencia" && showTab("aparencia") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-aparencia">
          <div style={{ marginBottom: "20px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "700", color: "var(--text)" }}>
              Aparência, Dados Legais & Integrações
            </h2>
            <p className="muted">
              Tudo que você salvar aqui atualiza imediatamente o cabeçalho, rodapé legal (Decreto 7.962/2013), frete Melhor Envio, banners e categorias da vitrine.
            </p>
          </div>

          <form onSubmit={handleSaveSettings} style={{ display: "grid", gap: "24px", maxWidth: "880px" }}>
            {/* 1. Identidade & Operação */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Identidade e operação</h3>
                  <p>Nome oficial, status de funcionamento e barra de aviso no topo da loja.</p>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Nome da loja *</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={settings.store_name}
                    onChange={(e) => setSettings({ ...settings, store_name: e.target.value })}
                  />
                </label>

                <label className="field">
                  <span>Logo customizado (opcional)</span>
                  <input
                    type="text"
                    maxLength={2048}
                    value={settings.logo_url ?? ""}
                    onChange={(e) => setSettings({ ...settings, logo_url: e.target.value })}
                    placeholder="https://… ou /brand/… (vazio = marca padrão SMKON)"
                  />
                </label>

                <label className="field field-wide">
                  <span>Slogan / Tagline</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={settings.store_tagline}
                    onChange={(e) => setSettings({ ...settings, store_tagline: e.target.value })}
                  />
                </label>

                <div className="field field-wide">
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.is_store_active)}
                      onChange={(e) => setSettings({ ...settings, is_store_active: e.target.checked })}
                    />
                    <span>
                      <strong>Loja ativa para novos pedidos</strong> — desmarcar pausa o checkout e exibe um aviso no topo da loja.
                    </span>
                  </label>
                </div>

                <div className="field field-wide">
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.announcement_bar?.enabled)}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          announcement_bar: {
                            enabled: e.target.checked,
                            text: settings.announcement_bar?.text ?? "",
                            link: settings.announcement_bar?.link ?? "",
                          },
                        })
                      }
                    />
                    <span>Ativar barra de anúncio no topo da vitrine</span>
                  </label>
                </div>

                <label className="field">
                  <span>Texto da barra de anúncio</span>
                  <input
                    type="text"
                    maxLength={220}
                    value={settings.announcement_bar?.text ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        announcement_bar: {
                          enabled: Boolean(settings.announcement_bar?.enabled),
                          text: e.target.value,
                          link: settings.announcement_bar?.link ?? "",
                        },
                      })
                    }
                    placeholder="Ex.: Frete grátis acima de R$ 299 para todo o Brasil"
                  />
                </label>

                <label className="field">
                  <span>Link da barra de anúncio (opcional)</span>
                  <input
                    type="text"
                    maxLength={2048}
                    value={settings.announcement_bar?.link ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        announcement_bar: {
                          enabled: Boolean(settings.announcement_bar?.enabled),
                          text: settings.announcement_bar?.text ?? "",
                          link: e.target.value,
                        },
                      })
                    }
                    placeholder="/loja/produtos ou https://…"
                  />
                </label>
              </div>
            </div>

            {/* 2. Dados legais & atendimento */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Dados legais e atendimento (Decreto 7.962/2013)</h3>
                  <p>Exibidos automaticamente no rodapé, Política de Privacidade, Termos e Trocas.</p>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Razão social / Nome empresarial</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={settings.legal_business_name ?? ""}
                    onChange={(e) => setSettings({ ...settings, legal_business_name: e.target.value })}
                    placeholder="Ex.: SMKON Comércio Digital Ltda."
                  />
                </label>

                <label className="field">
                  <span>CNPJ ou CPF</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={settings.legal_document ?? ""}
                    onChange={(e) => setSettings({ ...settings, legal_document: e.target.value })}
                    placeholder="00.000.000/0001-00"
                  />
                </label>

                <label className="field field-wide">
                  <span>Endereço físico da empresa</span>
                  <input
                    type="text"
                    maxLength={300}
                    value={settings.legal_address ?? ""}
                    onChange={(e) => setSettings({ ...settings, legal_address: e.target.value })}
                    placeholder="Rua, número, bairro, cidade - UF, CEP"
                  />
                </label>

                <label className="field">
                  <span>E-mail de suporte / LGPD</span>
                  <input
                    type="email"
                    maxLength={200}
                    value={settings.support_email ?? ""}
                    onChange={(e) => setSettings({ ...settings, support_email: e.target.value })}
                    placeholder="suporte@seudominio.com.br"
                  />
                </label>

                <label className="field">
                  <span>WhatsApp de suporte (DDI + DDD + número)</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={settings.support_whatsapp ?? ""}
                    onChange={(e) => setSettings({ ...settings, support_whatsapp: e.target.value })}
                    placeholder="5511999999999"
                  />
                  <small>Apenas números com 55 + DDD (10 a 15 dígitos).</small>
                </label>

                <label className="field field-wide">
                  <span>Horário de atendimento</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={settings.support_hours_label ?? ""}
                    onChange={(e) => setSettings({ ...settings, support_hours_label: e.target.value })}
                    placeholder="Segunda a sexta, 9h às 18h (horário de Brasília)"
                  />
                </label>
              </div>
            </div>

            {/* 3. Frete & Pagamento */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Frete (Melhor Envio) e condições de parcelamento</h3>
                  <p>O parcelamento anunciado na vitrine deve bater com a regra ativa na sua conta do Mercado Pago.</p>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>CEP de origem do envio (8 dígitos) *</span>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={settings.shipping_origin_cep}
                    onChange={(e) => setSettings({ ...settings, shipping_origin_cep: e.target.value })}
                    placeholder="01001000"
                  />
                  <small>CEP do seu estoque/CD usado para cotar fretes no Melhor Envio.</small>
                </label>

                <label className="field">
                  <span>Frete grátis a partir de (R$)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={freeShippingMinBrl}
                    onChange={(e) => setFreeShippingMinBrl(e.target.value)}
                    placeholder="Ex.: 299,00 (vazio = desativado)"
                  />
                </label>

                <label className="field">
                  <span>Máx. parcelas sem juros (2 a 24)</span>
                  <input
                    type="number"
                    min={2}
                    max={24}
                    value={maxInstallmentsInput}
                    onChange={(e) => setMaxInstallmentsInput(e.target.value)}
                    placeholder="Vazio = não anunciar sem juros"
                  />
                  <small>Deixe vazio se o parcelamento no Mercado Pago tiver juros ao cliente.</small>
                </label>

                <label className="field">
                  <span>Parcela mínima (R$)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={minInstallmentBrl}
                    onChange={(e) => setMinInstallmentBrl(e.target.value)}
                    placeholder="5,00"
                  />
                </label>

                <label className="field">
                  <span>Desconto no PIX (%)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={pixDiscountInput}
                    onChange={(e) => setPixDiscountInput(e.target.value)}
                    placeholder="Ex.: 5 (vazio = desativado)"
                  />
                  <small>Aplicado automaticamente no checkout e anunciado na vitrine/PDP.</small>
                </label>

                <label className="field">
                  <span>E-mail de alertas operacionais</span>
                  <input
                    type="email"
                    maxLength={200}
                    value={settings.store_alert_email ?? ""}
                    onChange={(e) => setSettings({ ...settings, store_alert_email: e.target.value })}
                    placeholder="alertas@seudominio.com.br"
                  />
                  <small>Recebe aviso imediato de novas vendas pagas e alertas de estorno.</small>
                </label>
              </div>
            </div>

            {/* 3B. Pixels de Marketing & Anúncios (LGPD opt-in) */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Pixels de anúncios e mensuração (LGPD)</h3>
                  <p>Só carregam no navegador quando o visitante ativa “Marketing de terceiros” no banner de cookies.</p>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Meta Pixel ID (Facebook/Instagram)</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={settings.meta_pixel_id ?? ""}
                    onChange={(e) => setSettings({ ...settings, meta_pixel_id: e.target.value })}
                    placeholder="Ex.: 123456789012345"
                  />
                </label>
                <label className="field">
                  <span>Google Analytics 4 (GA4 ID)</span>
                  <input
                    type="text"
                    maxLength={24}
                    value={settings.ga4_measurement_id ?? ""}
                    onChange={(e) => setSettings({ ...settings, ga4_measurement_id: e.target.value })}
                    placeholder="Ex.: G-XXXXXXXXXX"
                  />
                </label>
                <label className="field">
                  <span>Google Ads Tag ID</span>
                  <input
                    type="text"
                    maxLength={24}
                    value={settings.google_ads_id ?? ""}
                    onChange={(e) => setSettings({ ...settings, google_ads_id: e.target.value })}
                    placeholder="Ex.: AW-123456789"
                  />
                </label>
                <label className="field">
                  <span>TikTok Pixel ID</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={settings.tiktok_pixel_id ?? ""}
                    onChange={(e) => setSettings({ ...settings, tiktok_pixel_id: e.target.value })}
                    placeholder="Ex.: CXXXXXXXXXXXX"
                  />
                </label>
              </div>
            </div>

            {/* 4. Redes sociais */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Redes sociais oficiais</h3>
                  <p>Informe links completos iniciando com https:// (deixe em branco para ocultar).</p>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Instagram</span>
                  <input
                    type="url"
                    value={settings.social_links?.instagram ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, instagram: e.target.value },
                      })
                    }
                    placeholder="https://instagram.com/..."
                  />
                </label>

                <label className="field">
                  <span>TikTok</span>
                  <input
                    type="url"
                    value={settings.social_links?.tiktok ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, tiktok: e.target.value },
                      })
                    }
                    placeholder="https://tiktok.com/@..."
                  />
                </label>

                <label className="field field-wide">
                  <span>YouTube</span>
                  <input
                    type="url"
                    value={settings.social_links?.youtube ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, youtube: e.target.value },
                      })
                    }
                    placeholder="https://youtube.com/@..."
                  />
                </label>
              </div>
            </div>

            {/* 5. Categorias do menu */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Categorias da navegação ({(settings.categories_nav ?? []).length}/12)</h3>
                  <p>Usadas no menu lateral e filtros rápidos da loja.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={addCategory}
                  disabled={(settings.categories_nav ?? []).length >= 12}
                >
                  + Adicionar categoria
                </button>
              </div>

              <div className="store-admin-list">
                {(settings.categories_nav ?? []).map((cat, idx) => (
                  <div key={cat.id || idx} className="store-admin-card">
                    <div className="store-admin-card-head">
                      <strong>Categoria #{idx + 1}</strong>
                      <button
                        type="button"
                        className="button button-ghost button-small dt-danger"
                        onClick={() => removeCategory(idx)}
                      >
                        Remover
                      </button>
                    </div>
                    <div className="form-grid">
                      <label className="field">
                        <span>Nome *</span>
                        <input
                          type="text"
                          maxLength={60}
                          value={cat.name}
                          onChange={(e) => {
                            const name = e.target.value;
                            const autoMatched = !cat.slug || cat.slug === toSlug(cat.name);
                            updateCategory(idx, {
                              name,
                              slug: autoMatched ? toSlug(name) : cat.slug,
                            });
                          }}
                          placeholder="Ex.: Periféricos"
                        />
                      </label>
                      <label className="field">
                        <span>Slug (a-z, 0-9, -) *</span>
                        <input
                          type="text"
                          maxLength={60}
                          value={cat.slug}
                          onChange={(e) => updateCategory(idx, { slug: toSlug(e.target.value) })}
                          placeholder="perifericos"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 6. Hero banners */}
            <div className="store-admin-section">
              <div className="store-admin-section-head">
                <div>
                  <h3>Banners da vitrine ({(settings.hero_banners ?? []).length}/6)</h3>
                  <p>O primeiro banner ativo é exibido em destaque no topo da loja.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={addBanner}
                  disabled={(settings.hero_banners ?? []).length >= 6}
                >
                  + Adicionar banner
                </button>
              </div>

              <div className="store-admin-list">
                {(settings.hero_banners ?? []).map((banner, idx) => (
                  <div key={banner.id || idx} className="store-admin-card">
                    <div className="store-admin-card-head">
                      <strong>Banner #{idx + 1}</strong>
                      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                        <label className="store-admin-check" style={{ minHeight: "auto" }}>
                          <input
                            type="checkbox"
                            checked={banner.active !== false}
                            onChange={(e) => updateBanner(idx, { active: e.target.checked })}
                          />
                          <span>Ativo</span>
                        </label>
                        <button
                          type="button"
                          className="button button-ghost button-small dt-danger"
                          onClick={() => removeBanner(idx)}
                        >
                          Remover
                        </button>
                      </div>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span>Etiqueta (badge)</span>
                        <input
                          type="text"
                          maxLength={50}
                          value={banner.badge_text ?? ""}
                          onChange={(e) => updateBanner(idx, { badge_text: e.target.value })}
                          placeholder="Curadoria SMKON"
                        />
                      </label>
                      <label className="field">
                        <span>Título principal *</span>
                        <input
                          type="text"
                          maxLength={140}
                          value={banner.title}
                          onChange={(e) => updateBanner(idx, { title: e.target.value })}
                          placeholder="Tecnologia e utilidades com curadoria"
                        />
                      </label>
                      <label className="field field-wide">
                        <span>Subtítulo</span>
                        <input
                          type="text"
                          maxLength={220}
                          value={banner.subtitle ?? ""}
                          onChange={(e) => updateBanner(idx, { subtitle: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>Texto do botão (CTA) *</span>
                        <input
                          type="text"
                          maxLength={60}
                          value={banner.cta_text}
                          onChange={(e) => updateBanner(idx, { cta_text: e.target.value })}
                          placeholder="Ver catálogo"
                        />
                      </label>
                      <label className="field">
                        <span>Link do botão *</span>
                        <input
                          type="text"
                          maxLength={2048}
                          value={banner.cta_href}
                          onChange={(e) => updateBanner(idx, { cta_href: e.target.value })}
                          placeholder="/loja/produtos"
                        />
                      </label>
                      <label className="field field-wide">
                        <span>Imagem de fundo Desktop (URL https:// ou /brand/…) *</span>
                        <input
                          type="text"
                          maxLength={2048}
                          value={banner.image_url}
                          onChange={(e) => updateBanner(idx, { image_url: e.target.value })}
                          placeholder="/brand/hero-luxury-gold.jpg"
                        />
                      </label>
                      <label className="field field-wide">
                        <span>Imagem de fundo Mobile (opcional, formato vertical)</span>
                        <input
                          type="text"
                          maxLength={2048}
                          value={banner.mobile_image_url ?? ""}
                          onChange={(e) => updateBanner(idx, { mobile_image_url: e.target.value })}
                          placeholder="Vazio = usa a imagem desktop"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <StoreProviderStatus items={providerStatus} restricted={!can(userRole, "integrations.manage")} />

            {settingsNotice ? (
              <p
                className={`feedback ${settingsNotice.type === "ok" ? "feedback-ok" : "feedback-error"}`}
                role={settingsNotice.type === "ok" ? "status" : "alert"}
              >
                {settingsNotice.text}
              </p>
            ) : null}

            <div className="form-actions">
              <button type="submit" disabled={savingSettings} className="button button-primary" aria-busy={savingSettings}>
                {savingSettings ? "Salvando…" : "Salvar configurações"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ABA 5: CUPONS */}
      {activeTab === "cupons" && showTab("cupons") && (
        <section role="tabpanel" aria-labelledby="store-tab-cupons" style={{ display: "grid", gap: "18px" }}>
          <div className="panel">
            <h2 style={{ fontSize: "16px", fontWeight: "700", color: "var(--text)", marginBottom: "6px" }}>
              Criar Cupom Promocional
            </h2>
            <p className="muted" style={{ marginBottom: "16px" }}>
              Cupons ativos são validados automaticamente no carrinho e no checkout da loja.
            </p>

            <form onSubmit={handleCreateCoupon} className="form-grid">
              <label className="field">
                <span>Código *</span>
                <input
                  id="coupon-code"
                  type="text"
                  required
                  value={newCoupon.code}
                  onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
                  style={{ textTransform: "uppercase" }}
                  placeholder="SMKON10"
                />
              </label>

              <label className="field">
                <span>Tipo</span>
                <select
                  value={newCoupon.discount_type}
                  onChange={(e) =>
                    setNewCoupon({
                      ...newCoupon,
                      discount_type: e.target.value === "fixed" ? "fixed" : "percent",
                    })
                  }
                >
                  <option value="percent">Percentual (%)</option>
                  <option value="fixed">Valor Fixo (R$)</option>
                </select>
              </label>

              <label className="field">
                <span>{newCoupon.discount_type === "percent" ? "Desconto (% até 90) *" : "Desconto (R$) *"}</span>
                <input
                  type="number"
                  required
                  min="1"
                  max={newCoupon.discount_type === "percent" ? "90" : undefined}
                  step={newCoupon.discount_type === "percent" ? "1" : "0.01"}
                  value={newCoupon.discount_value}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discount_value: e.target.value })}
                />
              </label>

              <label className="field">
                <span>Pedido mínimo (R$)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newCoupon.min_order_brl}
                  onChange={(e) => setNewCoupon({ ...newCoupon, min_order_brl: e.target.value })}
                />
              </label>

              <label className="field">
                <span>Limite de usos</span>
                <input
                  type="number"
                  min="1"
                  value={newCoupon.max_uses}
                  onChange={(e) => setNewCoupon({ ...newCoupon, max_uses: e.target.value })}
                  placeholder="Ilimitado"
                />
              </label>

              <label className="field">
                <span>Validade</span>
                <input
                  type="date"
                  value={newCoupon.expires_at}
                  onChange={(e) => setNewCoupon({ ...newCoupon, expires_at: e.target.value })}
                />
              </label>

              <label className="field field-wide">
                <span>Descrição opcional</span>
                <input
                  type="text"
                  value={newCoupon.description}
                  onChange={(e) => setNewCoupon({ ...newCoupon, description: e.target.value })}
                  placeholder="Ex.: Boas-vindas primeira compra"
                />
              </label>

              <div className="form-actions">
                <button type="submit" disabled={savingCoupon} className="button button-primary" aria-busy={savingCoupon}>
                  {savingCoupon ? "Criando…" : "Criar cupom"}
                </button>
              </div>
            </form>

            {couponFeedback ? (
              <p
                className={`feedback ${couponFeedback.type === "ok" ? "feedback-ok" : "feedback-error"}`}
                style={{ marginTop: "12px" }}
                role={couponFeedback.type === "ok" ? "status" : "alert"}
              >
                {couponFeedback.text}
              </p>
            ) : null}
          </div>

          <div className="panel" id="cupons-cadastrados">
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text)", marginBottom: "14px" }}>Cupons cadastrados</h3>

            {confirmDeleteCoupon ? (
              <div className="feedback feedback-error store-admin-inline-confirm" role="alert">
                <span>
                  Confirmar exclusão definitiva do cupom <strong>{confirmDeleteCoupon.code}</strong>? Esta ação não pode ser desfeita.
                </span>
                <div className="store-admin-inline-confirm-actions">
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => setConfirmDeleteCoupon(null)}
                    disabled={pendingCouponId === confirmDeleteCoupon.id}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="button button-danger button-small"
                    onClick={() => void handleConfirmDeleteCoupon()}
                    disabled={pendingCouponId === confirmDeleteCoupon.id}
                    aria-busy={pendingCouponId === confirmDeleteCoupon.id || undefined}
                  >
                    {pendingCouponId === confirmDeleteCoupon.id ? "Excluindo…" : "Confirmar exclusão"}
                  </button>
                </div>
              </div>
            ) : null}

            <CouponsTable
              coupons={coupons}
              checkedAt={couponsCheckedAt}
              status={couponsLoading ? "loading" : couponsError ? "error" : "ready"}
              errorMessage={couponsError}
              onRetry={() => void reloadCoupons()}
              onToggle={(coupon) => void handleToggleCoupon(coupon)}
              onDelete={(coupon) => {
                setCouponFeedback(null);
                setConfirmDeleteCoupon(coupon);
              }}
              pendingId={pendingCouponId}
              onCreate={() => document.getElementById("coupon-code")?.focus()}
            />
          </div>
        </section>
      )}

      {/* Orçamentos & Preços (Simulador V2) */}
      {activeTab === "orcamentos" && showTab("orcamentos") && (
        <section className="panel" role="tabpanel" aria-labelledby="store-tab-orcamentos">
          <QuotesAdminPanel />
        </section>
      )}

      {/* Modal unificado de Cadastro / Edição de Produto */}
      {productModalOpen && (
        <div
          className="admin-modal-backdrop"
          onPointerDown={(event) => event.target === event.currentTarget && closeProductModal()}
        >
          <div
            ref={productModalRef}
            className="admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={productModalTitleId}
          >
            <div className="admin-modal-head">
              <div>
                <h3 id={productModalTitleId}>
                  {editingProduct ? `Editar produto: ${editingProduct.name}` : "Cadastrar novo produto na loja"}
                </h3>
                <p>
                  {editingProduct
                    ? "Altere preço, fotos, dimensões de envio, entrega digital ou destaque. O tipo de operação não muda após o cadastro."
                    : "Informe preço em reais (ex.: 149,90). Fotos reais em WebP/HTTPS deixam a vitrine profissional."}
                </p>
              </div>
              <button
                type="button"
                className="admin-modal-close"
                onClick={closeProductModal}
                aria-label="Fechar janela"
                disabled={savingProduct}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="form-grid" noValidate>
              <label className="field field-wide">
                <span>Tipo de produto *</span>
                <select
                  value={productForm.fulfillment_mode}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      fulfillment_mode: e.target.value as StoreFulfillmentMode,
                    })
                  }
                  disabled={editingProduct !== null || savingProduct}
                >
                  <option value="internal_physical">Físico próprio (frete Melhor Envio e estoque)</option>
                  <option value="internal_digital">Infoproduto digital (download, link ou acesso)</option>
                  <option value="external_affiliate">Achado da Shopee (link de afiliado oficial)</option>
                </select>
              </label>

              <label className="field field-wide">
                <span>Nome do produto *</span>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="Ex.: Teclado Mecânico Compacto 75%"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Preço de venda (R$) *</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={productForm.price_brl}
                  onChange={(e) => setProductForm({ ...productForm, price_brl: e.target.value })}
                  placeholder="149,90"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Preço &ldquo;de&rdquo; / comparativo (R$, opcional)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={productForm.compare_at_price_brl}
                  onChange={(e) => setProductForm({ ...productForm, compare_at_price_brl: e.target.value })}
                  placeholder="199,90 (precisa ser maior que o preço)"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Categoria</span>
                <input
                  type="text"
                  maxLength={80}
                  value={productForm.category}
                  onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                  placeholder="Tecnologia, Periféricos, Sistemas…"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Subcategoria (opcional)</span>
                <input
                  type="text"
                  maxLength={80}
                  value={productForm.subcategory}
                  onChange={(e) => setProductForm({ ...productForm, subcategory: e.target.value })}
                  placeholder="Teclados, Automação…"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>SKU (opcional)</span>
                <input
                  type="text"
                  maxLength={80}
                  value={productForm.sku}
                  onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                  placeholder="SMK-TEC-001"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Resumo curto (card e SEO)</span>
                <input
                  type="text"
                  maxLength={320}
                  value={productForm.short_description}
                  onChange={(e) => setProductForm({ ...productForm, short_description: e.target.value })}
                  placeholder="Uma frase objetiva sobre o benefício principal"
                  disabled={savingProduct}
                />
              </label>

              {isAffiliateForm && (
                <label className="field field-wide">
                  <span>Link do produto ou loja na Shopee (afiliado, https://) *</span>
                  <input
                    type="url"
                    required
                    maxLength={2048}
                    value={productForm.affiliate_url}
                    onChange={(e) => setProductForm({ ...productForm, affiliate_url: e.target.value })}
                    placeholder="https://shopee.com.br/... ou https://s.shopee.com.br/..."
                    disabled={savingProduct}
                  />
                </label>
              )}

              {isPhysicalForm && (
                <>
                  <label className="field">
                    <span>Estoque</span>
                    <input
                      type="number"
                      min={0}
                      value={productForm.stock_quantity}
                      onChange={(e) => setProductForm({ ...productForm, stock_quantity: e.target.value })}
                      disabled={savingProduct || editingHasVariants}
                    />
                    {editingHasVariants ? (
                      <small>Este produto possui variações: o estoque é gerenciado por variação.</small>
                    ) : null}
                  </label>

                  <div className="field" style={{ alignContent: "end" }}>
                    <label className="store-admin-check">
                      <input
                        type="checkbox"
                        checked={productForm.track_inventory}
                        onChange={(e) => setProductForm({ ...productForm, track_inventory: e.target.checked })}
                        disabled={savingProduct}
                      />
                      <span>Controlar estoque automaticamente</span>
                    </label>
                  </div>

                  <label className="field">
                    <span>Peso embalado (gramas)</span>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={productForm.weight_grams}
                      onChange={(e) => setProductForm({ ...productForm, weight_grams: e.target.value })}
                      placeholder="300"
                      disabled={savingProduct}
                    />
                    <small>Usado pelo Melhor Envio para cotar frete real.</small>
                  </label>

                  <label className="field">
                    <span>Altura da embalagem (cm)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={productForm.height_cm}
                      onChange={(e) => setProductForm({ ...productForm, height_cm: e.target.value })}
                      placeholder="10"
                      disabled={savingProduct}
                    />
                  </label>

                  <label className="field">
                    <span>Largura da embalagem (cm)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={productForm.width_cm}
                      onChange={(e) => setProductForm({ ...productForm, width_cm: e.target.value })}
                      placeholder="15"
                      disabled={savingProduct}
                    />
                  </label>

                  <label className="field">
                    <span>Comprimento da embalagem (cm)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={productForm.length_cm}
                      onChange={(e) => setProductForm({ ...productForm, length_cm: e.target.value })}
                      placeholder="20"
                      disabled={savingProduct}
                    />
                  </label>
                </>
              )}

              {isDigitalForm && (
                <>
                  <label className="field">
                    <span>Tipo de entrega digital</span>
                    <select
                      value={productForm.digital_delivery_type}
                      onChange={(e) =>
                        setProductForm({
                          ...productForm,
                          digital_delivery_type: e.target.value as DigitalDeliveryOption,
                        })
                      }
                      disabled={savingProduct}
                    >
                      <option value="">Selecione…</option>
                      <option value="file">Arquivo no Storage (download assinado)</option>
                      <option value="link">Link externo (https://)</option>
                      <option value="license_key">Chave de licença / instruções</option>
                      <option value="course_access">Acesso a curso / área de membros</option>
                    </select>
                  </label>

                  <div className="field">
                    <span>Arquivo digital no bucket privado</span>
                    <div className="store-upload-bar" style={{ marginBottom: 6 }}>
                      <label className="button button-secondary button-small" style={{ cursor: uploadingDigital || savingProduct ? "not-allowed" : "pointer" }}>
                        <input
                          type="file"
                          className="store-upload-input"
                          disabled={uploadingDigital || savingProduct}
                          onChange={(e) => {
                            void handleUploadDigitalFile(e.target.files);
                            e.target.value = "";
                          }}
                        />
                        {uploadingDigital ? "Enviando arquivo…" : "Enviar arquivo digital do PC"}
                      </label>
                      <small>PDF, ZIP, XLSX, MP4, EXE (até 50 MB)</small>
                    </div>
                    <input
                      type="text"
                      maxLength={500}
                      value={productForm.digital_asset_path}
                      onChange={(e) => setProductForm({ ...productForm, digital_asset_path: e.target.value })}
                      placeholder={assetPrefixHint}
                      disabled={savingProduct || uploadingDigital}
                    />
                    <small>Caminho preenchido automaticamente ao enviar ou informe {assetPrefixHint}</small>
                  </div>

                  <label className="field field-wide">
                    <span>Link externo de entrega (opcional, https://)</span>
                    <input
                      type="url"
                      maxLength={2048}
                      value={productForm.digital_external_url}
                      onChange={(e) => setProductForm({ ...productForm, digital_external_url: e.target.value })}
                      placeholder="https://…"
                      disabled={savingProduct}
                    />
                  </label>

                  <label className="field field-wide">
                    <span>Benefícios / conteúdos inclusos (um por linha)</span>
                    <textarea
                      rows={3}
                      value={productForm.digital_benefits_text}
                      onChange={(e) => setProductForm({ ...productForm, digital_benefits_text: e.target.value })}
                      placeholder={"Acesso vitalício ao instalador\nGuia passo a passo de configuração\nSuporte por e-mail"}
                      disabled={savingProduct}
                    />
                  </label>

                  <label className="field field-wide">
                    <span>Instruções de acesso após a compra</span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={productForm.digital_instructions}
                      onChange={(e) => setProductForm({ ...productForm, digital_instructions: e.target.value })}
                      placeholder="Explique como o cliente instala, ativa ou acessa o produto após o pagamento."
                      disabled={savingProduct}
                    />
                  </label>
                </>
              )}

              <div className="field field-wide">
                <span>Fotos do produto (até 12 · upload WebP automático ou links)</span>
                <div className="store-upload-bar">
                  <label className="button button-primary button-small" style={{ cursor: uploadingImages || savingProduct ? "not-allowed" : "pointer" }}>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="store-upload-input"
                      disabled={uploadingImages || savingProduct}
                      onChange={(e) => {
                        void handleUploadProductImages(e.target.files, { asCover: true });
                        e.target.value = "";
                      }}
                    />
                    {uploadingImages ? "Enviando…" : "Enviar foto principal (Capa)"}
                  </label>
                  <label className="button button-secondary button-small" style={{ cursor: uploadingImages || savingProduct || currentImageUrls.length >= 12 ? "not-allowed" : "pointer" }}>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="store-upload-input"
                      disabled={uploadingImages || savingProduct || currentImageUrls.length >= 12}
                      onChange={(e) => {
                        void handleUploadProductImages(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    {uploadingImages ? "Enviando…" : "Adicionar à galeria (até 12)"}
                  </label>
                  <small>JPG, PNG ou WebP até 5 MB · otimizado automaticamente para WebP no Storage.</small>
                </div>

                {currentImageUrls.length > 0 && (
                  <div className="store-upload-grid">
                    {currentImageUrls.map((url, idx) => {
                      const canPreview = /^(\/(?!\/)|https:\/\/)/i.test(url);
                      return (
                        <div key={`${url}-${idx}`} className="store-upload-thumb">
                          {idx === 0 ? <span className="store-upload-cover">Capa</span> : null}
                          {canPreview ? (
                            <Image src={url} alt={`Foto ${idx + 1}`} width={140} height={90} unoptimized />
                          ) : (
                            <div style={{ height: 76, display: "grid", placeItems: "center", fontSize: 11, color: "var(--muted)" }}>
                              URL pendente
                            </div>
                          )}
                          <div className="store-upload-thumb-actions">
                            {idx > 0 ? (
                              <button
                                type="button"
                                className="button button-ghost"
                                onClick={() => {
                                  const next = [url, ...currentImageUrls.filter((_, i) => i !== idx)];
                                  updateImageUrlList(next);
                                }}
                                disabled={savingProduct || uploadingImages}
                              >
                                Capa
                              </button>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              className="button button-ghost dt-danger"
                              aria-label={`Remover foto ${idx + 1}`}
                              onClick={() => updateImageUrlList(currentImageUrls.filter((_, i) => i !== idx))}
                              disabled={savingProduct || uploadingImages}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <textarea
                  rows={3}
                  value={productForm.image_urls_text}
                  onChange={(e) => setProductForm({ ...productForm, image_urls_text: e.target.value })}
                  placeholder={"https://…/foto-principal.webp\nhttps://…/foto-detalhe.webp"}
                  disabled={savingProduct || uploadingImages}
                />
                <small>Aceita fotos enviadas acima, links https:// ou caminhos internos (exceto /brand/*). A primeira foto é a capa na vitrine.</small>
              </div>

              <label className="field">
                <span>Marca (opcional · Google Shopping / SEO)</span>
                <input
                  type="text"
                  maxLength={100}
                  value={productForm.brand}
                  onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })}
                  placeholder="Ex.: Logitech, SMKON"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>EAN / GTIN (código de barras)</span>
                <input
                  type="text"
                  maxLength={14}
                  value={productForm.gtin_ean}
                  onChange={(e) => setProductForm({ ...productForm, gtin_ean: e.target.value.replace(/\D/g, "") })}
                  placeholder="8 a 14 dígitos"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>NCM Fiscal (8 dígitos)</span>
                <input
                  type="text"
                  maxLength={8}
                  value={productForm.ncm}
                  onChange={(e) => setProductForm({ ...productForm, ncm: e.target.value.replace(/\D/g, "") })}
                  placeholder="Ex.: 84716052"
                  disabled={savingProduct}
                />
              </label>

              <label className="field">
                <span>Preço de custo (R$ · interno)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={productForm.cost_brl}
                  onChange={(e) => setProductForm({ ...productForm, cost_brl: e.target.value })}
                  placeholder="Ex.: 85,00"
                  disabled={savingProduct}
                />
              </label>

              <label className="field field-wide">
                <span>Vídeo demonstrativo do produto (URL https:// MP4 ou YouTube)</span>
                <input
                  type="url"
                  maxLength={2048}
                  value={productForm.video_url}
                  onChange={(e) => setProductForm({ ...productForm, video_url: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=... ou https://.../video.mp4"
                  disabled={savingProduct}
                />
              </label>

              <label className="field field-wide">
                <span>Descrição completa</span>
                <textarea
                  rows={4}
                  maxLength={12000}
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  placeholder="Detalhes técnicos, o que acompanha na embalagem, garantia e diferenciais."
                  disabled={savingProduct}
                />
              </label>

              <div className="field field-wide">
                <span>Exibição na vitrine</span>
                <div className="store-admin-checks">
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={productForm.is_published_in_store}
                      onChange={(e) => setProductForm({ ...productForm, is_published_in_store: e.target.checked })}
                      disabled={savingProduct}
                    />
                    <span>Publicado na loja</span>
                  </label>
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={productForm.is_featured}
                      onChange={(e) => setProductForm({ ...productForm, is_featured: e.target.checked })}
                      disabled={savingProduct}
                    />
                    <span>Destaque</span>
                  </label>
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={productForm.is_bestseller}
                      onChange={(e) => setProductForm({ ...productForm, is_bestseller: e.target.checked })}
                      disabled={savingProduct}
                    />
                    <span>Mais vendido</span>
                  </label>
                  <label className="store-admin-check">
                    <input
                      type="checkbox"
                      checked={productForm.is_new_arrival}
                      onChange={(e) => setProductForm({ ...productForm, is_new_arrival: e.target.checked })}
                      disabled={savingProduct}
                    />
                    <span>Novidade</span>
                  </label>
                </div>
              </div>

              {productModalError ? (
                <p className="feedback feedback-error field-wide" role="alert">
                  {productModalError}
                </p>
              ) : null}

              <div className="form-actions" style={{ justifyContent: "flex-end", marginTop: "6px" }}>
                <button type="button" className="button button-secondary" onClick={closeProductModal} disabled={savingProduct}>
                  Cancelar
                </button>
                <button type="submit" className="button button-primary" disabled={savingProduct} aria-busy={savingProduct}>
                  {savingProduct ? "Salvando…" : editingProduct ? "Salvar alterações" : "Cadastrar produto"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Gestão de variações do produto */}
      {variantsProduct && (
        <ProductVariantsDialog
          product={variantsProduct}
          onClose={() => setVariantsProduct(null)}
          onChanged={() => void fetchProducts()}
        />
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

      {/* Detalhe operacional completo do pedido (itens, endereço, NF-e, etiqueta, estorno) */}
      {inspectOrderId && (
        <OrderDetailDialog
          orderId={inspectOrderId}
          onClose={() => setInspectOrderId(null)}
          onUpdated={(message) => {
            setOrdersNotice(message);
            setOrdersReloadKey((key) => key + 1);
          }}
        />
      )}
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge, SectionHeading } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toaster";
import { formatBRL } from "@/lib/commerce/pricing";
import { AdminModal } from "./AdminModal";
import { centsToBRLInput, parseBRLToCents } from "./money";

export type AdminProductRow = {
  id: string;
  name: string;
  slug: string | null;
  sku: string | null;
  category: string | null;
  short_description: string | null;
  description: string | null;
  price_cents: number | null;
  compare_at_price_cents: number | null;
  stock_quantity: number | null;
  track_inventory: boolean | null;
  fulfillment_mode: string | null;
  is_published_in_store: boolean | null;
  is_featured: boolean | null;
  is_new_arrival: boolean | null;
  is_bestseller: boolean | null;
  image_urls: string[] | null;
  affiliate_url: string | null;
  digital_delivery_type: string | null;
  digital_instructions: string | null;
  variant_option_names: string[] | null;
  weight_grams: number | null;
};

type VariantRow = {
  id: string;
  option_values: string[];
  sku: string | null;
  price_cents: number | null;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  is_active: boolean;
};

type ProductFormState = {
  id?: string;
  name: string;
  fulfillment_mode: "internal_physical" | "internal_digital" | "external_affiliate";
  priceBrl: string;
  compareAtBrl: string;
  stock_quantity: string;
  sku: string;
  category: string;
  short_description: string;
  description: string;
  imageUrlsText: string;
  affiliate_url: string;
  weight_grams: string;
  is_published_in_store: boolean;
  is_featured: boolean;
  is_new_arrival: boolean;
};

const EMPTY_FORM: ProductFormState = {
  name: "",
  fulfillment_mode: "internal_physical",
  priceBrl: "",
  compareAtBrl: "",
  stock_quantity: "10",
  sku: "",
  category: "Geral",
  short_description: "",
  description: "",
  imageUrlsText: "",
  affiliate_url: "",
  weight_grams: "300",
  is_published_in_store: true,
  is_featured: false,
  is_new_arrival: false,
};

function modeLabel(mode: string | null): string {
  if (mode === "internal_digital") return "Digital";
  if (mode === "external_affiliate") return "Shopee (Afiliado)";
  return "Físico";
}

export function ProductsManager({ canWrite }: { canWrite: boolean }) {
  const [products, setProducts] = useState<AdminProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Gestão de variações (product_variants)
  const [variantProduct, setVariantProduct] = useState<AdminProductRow | null>(null);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [variantAxes, setVariantAxes] = useState<string[]>([]);
  const [axesInput, setAxesInput] = useState("Cor, Tamanho");
  const [newOptionValues, setNewOptionValues] = useState("");
  const [newVarSku, setNewVarSku] = useState("");
  const [newVarPriceBrl, setNewVarPriceBrl] = useState("");
  const [newVarStock, setNewVarStock] = useState("5");
  const [variantLoading, setVariantLoading] = useState(false);
  const [variantError, setVariantError] = useState<string | null>(null);

  const pageSize = 20;

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search.trim()) params.set("q", search.trim());
      if (modeFilter) params.set("mode", modeFilter);

      const res = await fetch(`/api/admin/store/products?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Falha ao carregar produtos da loja.");
        return;
      }
      setProducts(Array.isArray(data.products) ? data.products : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setError("Erro de rede ao consultar produtos. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }, [page, search, modeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProducts();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: AdminProductRow) => {
    const mode =
      p.fulfillment_mode === "internal_digital" || p.fulfillment_mode === "external_affiliate"
        ? p.fulfillment_mode
        : "internal_physical";
    setForm({
      id: p.id,
      name: p.name,
      fulfillment_mode: mode,
      priceBrl: centsToBRLInput(p.price_cents),
      compareAtBrl: centsToBRLInput(p.compare_at_price_cents),
      stock_quantity: String(p.stock_quantity ?? 0),
      sku: p.sku ?? "",
      category: p.category ?? "Geral",
      short_description: p.short_description ?? "",
      description: p.description ?? "",
      imageUrlsText: Array.isArray(p.image_urls) ? p.image_urls.join("\n") : "",
      affiliate_url: p.affiliate_url ?? "",
      weight_grams: p.weight_grams ? String(p.weight_grams) : "",
      is_published_in_store: Boolean(p.is_published_in_store),
      is_featured: Boolean(p.is_featured),
      is_new_arrival: Boolean(p.is_new_arrival),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const priceCents = parseBRLToCents(form.priceBrl);
    if (!priceCents || priceCents <= 0) {
      setFormError("Informe um preço válido em reais (ex.: 149,90).");
      return;
    }

    const compareAtCents = form.compareAtBrl.trim() ? parseBRLToCents(form.compareAtBrl) : 0;
    if (form.compareAtBrl.trim() && !compareAtCents) {
      setFormError("Preço 'de' inválido. Use formato como 199,90 ou deixe em branco.");
      return;
    }

    const images = form.imageUrlsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const isEditing = Boolean(form.id);
    const hasVariants = isEditing && (products.find((x) => x.id === form.id)?.variant_option_names?.length ?? 0) > 0;

    const payload: Record<string, unknown> = {
      ...(isEditing ? { id: form.id } : { fulfillment_mode: form.fulfillment_mode }),
      name: form.name.trim(),
      price_cents: priceCents,
      compare_at_price_cents: compareAtCents || 0,
      sku: form.sku.trim() || null,
      category: form.category.trim() || "Geral",
      short_description: form.short_description.trim() || null,
      description: form.description.trim() || null,
      image_urls: images,
      is_published_in_store: form.is_published_in_store,
      is_featured: form.is_featured,
      is_new_arrival: form.is_new_arrival,
    };

    if (form.fulfillment_mode === "internal_physical") {
      if (!hasVariants) {
        payload.stock_quantity = Math.max(0, Number.parseInt(form.stock_quantity, 10) || 0);
      }
      if (form.weight_grams.trim()) {
        payload.weight_grams = Math.max(1, Number.parseInt(form.weight_grams, 10) || 300);
      }
    }
    if (form.fulfillment_mode === "external_affiliate") {
      payload.affiliate_url = form.affiliate_url.trim() || null;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/store/products", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || "Não foi possível salvar o produto.");
        return;
      }
      toast(isEditing ? "Produto atualizado e vitrine sincronizada." : "Produto cadastrado com sucesso.", "ok");
      setModalOpen(false);
      await loadProducts();
    } catch {
      setFormError("Erro de rede ao salvar produto.");
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (p: AdminProductRow) => {
    const next = !p.is_published_in_store;
    try {
      const res = await fetch("/api/admin/store/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, is_published_in_store: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao alterar publicação.", "error");
        return;
      }
      toast(next ? `"${p.name}" publicado na loja.` : `"${p.name}" ocultado da vitrine.`, "ok");
      await loadProducts();
    } catch {
      toast("Erro de rede ao alterar visibilidade.", "error");
    }
  };

  const openVariants = async (p: AdminProductRow) => {
    setVariantProduct(p);
    setVariantLoading(true);
    setVariantError(null);
    setNewOptionValues("");
    setNewVarSku("");
    setNewVarPriceBrl("");
    setNewVarStock("5");
    try {
      const res = await fetch(`/api/admin/store/variants?productId=${encodeURIComponent(p.id)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setVariantError(data?.error || "Falha ao carregar variações.");
        return;
      }
      const axes = Array.isArray(data.product?.variant_option_names) ? data.product.variant_option_names : [];
      setVariantAxes(axes);
      setAxesInput(axes.length > 0 ? axes.join(", ") : "Cor, Tamanho");
      setVariants(Array.isArray(data.variants) ? data.variants : []);
    } catch {
      setVariantError("Erro de rede ao carregar variações.");
    } finally {
      setVariantLoading(false);
    }
  };

  const handleAddVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantProduct) return;
    setVariantError(null);

    const axes = variantAxes.length > 0
      ? variantAxes
      : axesInput.split(",").map((s) => s.trim()).filter(Boolean);
    const values = newOptionValues.split(",").map((s) => s.trim()).filter(Boolean);
    if (axes.length === 0 || values.length !== axes.length) {
      setVariantError(`Informe ${axes.length || 1} valor(es) separados por vírgula correspondentes a: ${axes.join(", ")}.`);
      return;
    }

    const priceCents = newVarPriceBrl.trim() ? parseBRLToCents(newVarPriceBrl) : null;
    if (newVarPriceBrl.trim() && !priceCents) {
      setVariantError("Preço da variação inválido.");
      return;
    }

    setVariantLoading(true);
    try {
      const res = await fetch("/api/admin/store/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: variantProduct.id,
          ...(variantAxes.length === 0 ? { optionNames: axes } : {}),
          option_values: values,
          sku: newVarSku.trim() || null,
          price_cents: priceCents,
          stock_quantity: Math.max(0, Number.parseInt(newVarStock, 10) || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVariantError(data?.error || "Falha ao adicionar variação.");
        return;
      }
      toast("Variação criada e estoque sincronizado.", "ok");
      await openVariants(variantProduct);
      await loadProducts();
    } catch {
      setVariantError("Erro de rede ao criar variação.");
    } finally {
      setVariantLoading(false);
    }
  };

  const handleUpdateVariantStock = async (v: VariantRow, nextStock: number) => {
    if (!variantProduct) return;
    try {
      const res = await fetch("/api/admin/store/variants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: v.id, stock_quantity: Math.max(0, nextStock) }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao atualizar estoque.", "error");
        return;
      }
      toast("Estoque da variação atualizado.", "ok");
      await openVariants(variantProduct);
      await loadProducts();
    } catch {
      toast("Erro de rede ao atualizar variação.", "error");
    }
  };

  const handleDeleteVariant = async (v: VariantRow) => {
    if (!variantProduct) return;
    try {
      const res = await fetch(`/api/admin/store/variants?id=${encodeURIComponent(v.id)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao remover variação.", "error");
        return;
      }
      toast("Variação removida.", "ok");
      await openVariants(variantProduct);
      await loadProducts();
    } catch {
      toast("Erro de rede ao remover variação.", "error");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="panel" aria-labelledby="produtos-loja-titulo">
      <SectionHeading
        id="produtos-loja-titulo"
        title="Catálogo da Loja Virtual"
        aside={
          canWrite ? (
            <button type="button" className="button button-primary button-small" onClick={openCreate}>
              + Novo produto
            </button>
          ) : null
        }
      />

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" }}>
        <input
          type="search"
          placeholder="Buscar por nome, SKU ou categoria..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          style={{ flex: "1 1 240px" }}
        />
        <select
          aria-label="Filtrar por tipo de produto"
          value={modeFilter}
          onChange={(e) => {
            setPage(1);
            setModeFilter(e.target.value);
          }}
        >
          <option value="">Todos os tipos</option>
          <option value="internal_physical">Físico</option>
          <option value="internal_digital">Digital</option>
          <option value="external_affiliate">Shopee (Afiliado)</option>
        </select>
        <button type="button" className="button button-secondary button-small" onClick={() => void loadProducts()}>
          Atualizar
        </button>
      </div>

      {error ? (
        <div className="feedback feedback-error" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <span>{error}</span>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadProducts()}>
            Tentar novamente
          </button>
        </div>
      ) : null}

      {loading ? (
        <p className="row-meta">Carregando produtos...</p>
      ) : products.length === 0 ? (
        <div className="empty">
          <p className="empty-title">Nenhum produto encontrado</p>
          <p>Cadastre produtos próprios, digitais ou achados da Shopee para sincronizar com a vitrine.</p>
        </div>
      ) : (
        <ul className="rows">
          {products.map((p) => (
            <li key={p.id} className="row">
              <div className="row-main">
                <p className="row-title">
                  {p.name}{" "}
                  <Badge tone={p.is_published_in_store ? "ok" : "neutral"}>
                    {p.is_published_in_store ? "Publicado" : "Oculto"}
                  </Badge>
                </p>
                <p className="row-meta">
                  {modeLabel(p.fulfillment_mode)} · {p.category || "Geral"} ·{" "}
                  <strong>{formatBRL(p.price_cents ?? 0)}</strong>
                  {p.compare_at_price_cents ? ` (de ${formatBRL(p.compare_at_price_cents)})` : ""}
                  {p.fulfillment_mode === "internal_physical" ? ` · Estoque: ${p.stock_quantity ?? 0}` : ""}
                  {p.variant_option_names && p.variant_option_names.length > 0
                    ? ` · Variações: ${p.variant_option_names.join(" / ")}`
                    : ""}
                  {p.sku ? ` · SKU: ${p.sku}` : ""}
                </p>
              </div>
              {canWrite ? (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button type="button" className="button button-secondary button-small" onClick={() => openEdit(p)}>
                    Editar
                  </button>
                  {p.fulfillment_mode !== "external_affiliate" ? (
                    <button type="button" className="button button-secondary button-small" onClick={() => void openVariants(p)}>
                      Variações
                    </button>
                  ) : null}
                  <button type="button" className="button button-secondary button-small" onClick={() => void togglePublish(p)}>
                    {p.is_published_in_store ? "Ocultar" : "Publicar"}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {total > pageSize ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "14px" }}>
          <span className="row-meta">
            Página {page} de {totalPages} ({total} produtos)
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </button>
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Próxima
            </button>
          </div>
        </div>
      ) : null}

      <AdminModal
        open={modalOpen}
        title={form.id ? "Editar produto" : "Novo produto da loja"}
        description="Alterações validadas no servidor com auditoria e revalidação imediata da vitrine."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveProduct} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {formError ? <p className="feedback feedback-error" role="alert">{formError}</p> : null}

          <label className="field">
            <span>Nome do produto *</span>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>

          {!form.id ? (
            <label className="field">
              <span>Tipo de operação</span>
              <select
                value={form.fulfillment_mode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    fulfillment_mode: e.target.value as ProductFormState["fulfillment_mode"],
                  })
                }
              >
                <option value="internal_physical">Produto físico (estoque + envio)</option>
                <option value="internal_digital">Infoproduto / Digital (entrega automática)</option>
                <option value="external_affiliate">Achado Shopee (link de afiliado)</option>
              </select>
            </label>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <label className="field">
              <span>Preço (R$) *</span>
              <input
                required
                placeholder="Ex.: 149,90"
                value={form.priceBrl}
                onChange={(e) => setForm({ ...form, priceBrl: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Preço &ldquo;de&rdquo; (opcional, R$)</span>
              <input
                placeholder="Ex.: 199,90"
                value={form.compareAtBrl}
                onChange={(e) => setForm({ ...form, compareAtBrl: e.target.value })}
              />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <label className="field">
              <span>Categoria</span>
              <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </label>
            <label className="field">
              <span>SKU</span>
              <input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            </label>
          </div>

          {form.fulfillment_mode === "internal_physical" ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label className="field">
                <span>Estoque (unidades)</span>
                <input
                  type="number"
                  min={0}
                  value={form.stock_quantity}
                  onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Peso (gramas)</span>
                <input
                  type="number"
                  min={1}
                  value={form.weight_grams}
                  onChange={(e) => setForm({ ...form, weight_grams: e.target.value })}
                />
              </label>
            </div>
          ) : null}

          {form.fulfillment_mode === "external_affiliate" ? (
            <label className="field">
              <span>Link de afiliado (https://) *</span>
              <input
                required
                type="url"
                value={form.affiliate_url}
                onChange={(e) => setForm({ ...form, affiliate_url: e.target.value })}
              />
            </label>
          ) : null}

          <label className="field">
            <span>Resumo curto (até 320 caracteres)</span>
            <input
              maxLength={320}
              value={form.short_description}
              onChange={(e) => setForm({ ...form, short_description: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Descrição completa</span>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>

          <label className="field">
            <span>URLs das fotos (uma por linha, https:// ou /caminho)</span>
            <textarea
              rows={2}
              placeholder="https://cdn.exemplo.com/foto-1.webp"
              value={form.imageUrlsText}
              onChange={(e) => setForm({ ...form, imageUrlsText: e.target.value })}
            />
          </label>

          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={form.is_published_in_store}
                onChange={(e) => setForm({ ...form, is_published_in_store: e.target.checked })}
              />
              Publicado na loja
            </label>
            <label style={{ display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={form.is_featured}
                onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
              />
              Destaque
            </label>
            <label style={{ display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={form.is_new_arrival}
                onChange={(e) => setForm({ ...form, is_new_arrival: e.target.checked })}
              />
              Novidade
            </label>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "8px" }}>
            <button type="button" className="button button-secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? "Salvando..." : form.id ? "Salvar alterações" : "Cadastrar produto"}
            </button>
          </div>
        </form>
      </AdminModal>

      <AdminModal
        open={Boolean(variantProduct)}
        title={variantProduct ? `Variações · ${variantProduct.name}` : "Variações"}
        description="Cada variação possui estoque, SKU e preço próprio. O estoque total do produto é somado automaticamente."
        onClose={() => setVariantProduct(null)}
        maxWidth={700}
      >
        {variantError ? <p className="feedback feedback-error" role="alert">{variantError}</p> : null}

        <form onSubmit={handleAddVariant} style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "18px" }}>
          {variantAxes.length === 0 ? (
            <label className="field">
              <span>Eixos de variação (separados por vírgula, até 3 — ex.: Cor, Tamanho)</span>
              <input value={axesInput} onChange={(e) => setAxesInput(e.target.value)} />
            </label>
          ) : (
            <p className="row-meta">Eixos ativos: <strong>{variantAxes.join(" · ")}</strong></p>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr", gap: "8px" }}>
            <label className="field">
              <span>Valores (separados por vírgula)</span>
              <input
                required
                placeholder={variantAxes.length > 0 ? variantAxes.map((a) => `Ex. ${a}`).join(", ") : "Preto, G"}
                value={newOptionValues}
                onChange={(e) => setNewOptionValues(e.target.value)}
              />
            </label>
            <label className="field">
              <span>SKU</span>
              <input value={newVarSku} onChange={(e) => setNewVarSku(e.target.value)} />
            </label>
            <label className="field">
              <span>Preço R$ (opc.)</span>
              <input placeholder="Padrão" value={newVarPriceBrl} onChange={(e) => setNewVarPriceBrl(e.target.value)} />
            </label>
            <label className="field">
              <span>Estoque</span>
              <input type="number" min={0} value={newVarStock} onChange={(e) => setNewVarStock(e.target.value)} />
            </label>
          </div>

          <div>
            <button type="submit" className="button button-primary button-small" disabled={variantLoading}>
              {variantLoading ? "Processando..." : "+ Adicionar variação"}
            </button>
          </div>
        </form>

        {variants.length === 0 ? (
          <p className="row-meta">Nenhuma variação cadastrada ainda para este produto.</p>
        ) : (
          <ul className="rows">
            {variants.map((v) => (
              <li key={v.id} className="row">
                <div className="row-main">
                  <p className="row-title">{v.option_values.join(" · ")}</p>
                  <p className="row-meta">
                    {v.price_cents ? formatBRL(v.price_cents) : "Preço base"}
                    {v.sku ? ` · SKU: ${v.sku}` : ""} · Estoque: <strong>{v.stock_quantity}</strong>
                  </p>
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => void handleUpdateVariantStock(v, v.stock_quantity + 1)}
                  >
                    +1 est.
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={v.stock_quantity <= 0}
                    onClick={() => void handleUpdateVariantStock(v, v.stock_quantity - 1)}
                  >
                    -1 est.
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => void handleDeleteVariant(v)}
                  >
                    Remover
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminModal>
    </section>
  );
}

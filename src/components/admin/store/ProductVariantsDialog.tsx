"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import type { StoreProduct } from "@/lib/store/types";
import { formatCents } from "@/lib/admin/table";

type VariantRow = {
  id: string;
  product_id: string;
  option_values: string[];
  sku: string | null;
  price_cents: number | null;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  image_url: string | null;
  position: number;
  is_active: boolean;
};

function centsToBrlInput(cents: number | null | undefined): string {
  if (typeof cents !== "number" || !Number.isFinite(cents) || cents <= 0) return "";
  return (cents / 100).toFixed(2).replace(".", ",");
}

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
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

type VariantsFetchResult =
  | { axes: string[]; variants: VariantRow[] }
  | { error: string };

async function fetchProductVariants(productId: string): Promise<VariantsFetchResult> {
  try {
    const res = await fetch(`/api/admin/store/variants?productId=${encodeURIComponent(productId)}`, {
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      product?: { variant_option_names?: string[] };
      variants?: VariantRow[];
    };
    if (!res.ok) {
      return { error: data.error || "Não foi possível carregar as variações." };
    }
    return {
      axes: data.product?.variant_option_names ?? [],
      variants: Array.isArray(data.variants) ? data.variants : [],
    };
  } catch {
    return { error: "Sem conexão com o servidor ao carregar variações." };
  }
}

/**
 * Gestão de variações de produto (`product_variants` + `products.variant_option_names`).
 * O gatilho do banco mantém `products.stock_quantity` igual à soma das variações ativas.
 */
export function ProductVariantsDialog({
  product,
  onClose,
  onChanged,
}: {
  product: StoreProduct;
  onClose: () => void;
  onChanged: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(true);
  const [axes, setAxes] = useState<string[]>(product.variant_option_names ?? []);
  const [axesInput, setAxesInput] = useState((product.variant_option_names ?? []).join(", "));
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Novo item
  const [newValues, setNewValues] = useState<string[]>([]);
  const [newPriceBrl, setNewPriceBrl] = useState("");
  const [newStock, setNewStock] = useState("5");
  const [newSku, setNewSku] = useState("");
  const [newImageUrl, setNewImageUrl] = useState("");

  // Edição inline rápida de estoque/preço por linha
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  const applyVariantsResult = useCallback((result: VariantsFetchResult) => {
    if ("error" in result) {
      setNotice({ type: "err", text: result.error });
    } else {
      setAxes(result.axes);
      setAxesInput(result.axes.join(", "));
      setNewValues(result.axes.map(() => ""));
      setVariants(result.variants);
      setStockDrafts(Object.fromEntries(result.variants.map((v) => [v.id, String(v.stock_quantity)])));
      setPriceDrafts(Object.fromEntries(result.variants.map((v) => [v.id, centsToBrlInput(v.price_cents)])));
    }
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const result = await fetchProductVariants(product.id);
    applyVariantsResult(result);
  }, [applyVariantsResult, product.id]);

  useEffect(() => {
    let active = true;
    void fetchProductVariants(product.id).then((result) => {
      if (active) applyVariantsResult(result);
    });
    return () => {
      active = false;
    };
  }, [applyVariantsResult, product.id]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("input, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [busy, onClose]);

  const handleSaveAxes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsedAxes = axesInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (parsedAxes.length > 3) {
        setNotice({ type: "err", text: "Informe no máximo 3 opções (ex.: Cor, Tamanho, Voltagem)." });
        return;
      }
      const res = await fetch("/api/admin/store/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, action: "set_axes", axes: parsedAxes }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; axes?: string[] };
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Não foi possível salvar os eixos." });
        return;
      }
      const saved = data.axes ?? parsedAxes;
      setAxes(saved);
      setAxesInput(saved.join(", "));
      setNewValues(saved.map(() => ""));
      setNotice({ type: "ok", text: saved.length > 0 ? `Opções salvas: ${saved.join(" / ")}.` : "Variações desativadas para este produto." });
      onChanged();
    } catch {
      setNotice({ type: "err", text: "Erro de comunicação ao salvar opções." });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setNotice(null);

    if (newValues.length !== axes.length || newValues.some((v) => !v.trim())) {
      setNotice({ type: "err", text: `Preencha todos os valores: ${axes.join(", ")}.` });
      return;
    }

    const priceCents = newPriceBrl.trim() ? parseBrlToCents(newPriceBrl) : null;
    if (newPriceBrl.trim() && priceCents === null) {
      setNotice({ type: "err", text: "Preço específico inválido. Use o formato 149,90 ou deixe vazio para usar o preço do produto." });
      return;
    }

    const stockQty = Number(newStock);
    if (!Number.isInteger(stockQty) || stockQty < 0) {
      setNotice({ type: "err", text: "Informe um estoque inteiro igual ou maior que zero." });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/admin/store/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          option_values: newValues.map((v) => v.trim()),
          price_cents: priceCents,
          stock_quantity: stockQty,
          sku: newSku.trim() || null,
          image_url: newImageUrl.trim() || null,
          position: variants.length,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Falha ao adicionar variação." });
        return;
      }
      setNewValues(axes.map(() => ""));
      setNewPriceBrl("");
      setNewStock("5");
      setNewSku("");
      setNewImageUrl("");
      setNotice({ type: "ok", text: "Variação adicionada e estoque sincronizado." });
      await load();
      onChanged();
    } catch {
      setNotice({ type: "err", text: "Erro de comunicação ao criar variação." });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateVariant = async (variant: VariantRow, override?: { is_active?: boolean }) => {
    if (busy) return;
    setNotice(null);

    const payload: Record<string, unknown> = { id: variant.id };
    if (override && typeof override.is_active === "boolean") {
      payload.is_active = override.is_active;
    } else {
      const parsedStock = Number(stockDrafts[variant.id] ?? variant.stock_quantity);
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        setNotice({ type: "err", text: "Estoque deve ser um número inteiro >= 0." });
        return;
      }
      const rawPrice = (priceDrafts[variant.id] ?? "").trim();
      const parsedPrice = rawPrice ? parseBrlToCents(rawPrice) : null;
      if (rawPrice && parsedPrice === null) {
        setNotice({ type: "err", text: "Preço específico inválido (ex.: 149,90 ou vazio)." });
        return;
      }
      payload.stock_quantity = parsedStock;
      payload.price_cents = parsedPrice;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/admin/store/variants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Não foi possível atualizar a variação." });
        return;
      }
      setNotice({ type: "ok", text: `Variação "${variant.option_values.join(" · ")}" atualizada.` });
      await load();
      onChanged();
    } catch {
      setNotice({ type: "err", text: "Erro de comunicação ao atualizar variação." });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteVariant = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/store/variants?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Não foi possível excluir a variação." });
        return;
      }
      setConfirmDeleteId(null);
      setNotice({ type: "ok", text: "Variação excluída." });
      await load();
      onChanged();
    } catch {
      setNotice({ type: "err", text: "Erro de comunicação ao excluir variação." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="admin-modal-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <div ref={dialogRef} className="admin-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="admin-modal-head">
          <div>
            <h3 id={titleId}>Variações: {product.name}</h3>
            <p>
              Preço base do produto: {formatCents(product.price_cents)}. O estoque total do produto é recalculado automaticamente pela soma das variações ativas.
            </p>
          </div>
          <button type="button" className="admin-modal-close" onClick={onClose} aria-label="Fechar janela" disabled={busy}>
            ✕
          </button>
        </div>

        {notice ? (
          <p className={`feedback ${notice.type === "ok" ? "feedback-ok" : "feedback-error"}`} role={notice.type === "ok" ? "status" : "alert"} style={{ marginBottom: "14px" }}>
            {notice.text}
          </p>
        ) : null}

        {loading ? (
          <p className="muted">Carregando variações…</p>
        ) : (
          <div style={{ display: "grid", gap: "20px" }}>
            {/* 1. Eixos */}
            <form onSubmit={handleSaveAxes} className="store-admin-card">
              <div className="store-admin-card-head">
                <strong>1. Opções de variação (até 3, separadas por vírgula)</strong>
              </div>
              <div className="inline-form">
                <input
                  type="text"
                  value={axesInput}
                  onChange={(e) => setAxesInput(e.target.value)}
                  placeholder="Ex.: Cor, Tamanho (ou Versão)"
                  disabled={busy}
                  aria-label="Opções de variação separadas por vírgula"
                />
                <button type="submit" className="button button-secondary button-small" disabled={busy}>
                  Salvar opções
                </button>
              </div>
              <small className="muted">
                Para alterar a quantidade de opções depois de criar variações, remova primeiro as combinações abaixo.
              </small>
            </form>

            {/* 2. Cadastrar nova combinação */}
            {axes.length > 0 && (
              <form onSubmit={handleCreateVariant} className="store-admin-card">
                <div className="store-admin-card-head">
                  <strong>2. Adicionar combinação ({axes.join(" · ")})</strong>
                </div>
                <div className="form-grid">
                  {axes.map((axis, idx) => (
                    <label key={axis} className="field">
                      <span>{axis} *</span>
                      <input
                        type="text"
                        required
                        maxLength={60}
                        value={newValues[idx] ?? ""}
                        onChange={(e) => {
                          const next = [...newValues];
                          next[idx] = e.target.value;
                          setNewValues(next);
                        }}
                        placeholder={idx === 0 ? "Ex.: Preto Fosco" : "Ex.: G"}
                        disabled={busy}
                      />
                    </label>
                  ))}
                  <label className="field">
                    <span>Estoque *</span>
                    <input
                      type="number"
                      min={0}
                      required
                      value={newStock}
                      onChange={(e) => setNewStock(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label className="field">
                    <span>Preço próprio (R$, opcional)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newPriceBrl}
                      onChange={(e) => setNewPriceBrl(e.target.value)}
                      placeholder="Vazio = preço base"
                      disabled={busy}
                    />
                  </label>
                  <label className="field">
                    <span>SKU (opcional)</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={newSku}
                      onChange={(e) => setNewSku(e.target.value)}
                      placeholder="SMK-VAR-01"
                      disabled={busy}
                    />
                  </label>
                  <label className="field">
                    <span>Foto específica (opcional)</span>
                    <input
                      type="text"
                      maxLength={2048}
                      value={newImageUrl}
                      onChange={(e) => setNewImageUrl(e.target.value)}
                      placeholder="https://… ou /api/store/media/…"
                      disabled={busy}
                    />
                  </label>
                  <div className="form-actions">
                    <button type="submit" className="button button-primary button-small" disabled={busy}>
                      + Adicionar variação
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* 3. Lista de combinações cadastradas */}
            <div className="store-admin-list">
              <strong style={{ fontSize: "13px", color: "var(--text)" }}>
                Variações cadastradas ({variants.length})
              </strong>
              {variants.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {axes.length === 0
                    ? "Defina as opções acima (ex.: Cor, Tamanho) para ativar variações neste produto."
                    : "Nenhuma combinação cadastrada ainda."}
                </p>
              ) : (
                variants.map((v) => (
                  <div key={v.id} className="store-admin-card">
                    <div className="store-admin-card-head">
                      <div>
                        <strong>{v.option_values.join(" · ")}</strong>
                        {v.sku ? <span className="muted" style={{ marginLeft: "8px", fontSize: "12px" }}>SKU {v.sku}</span> : null}
                      </div>
                      <span className={`badge ${v.is_active ? "badge-ok" : ""}`}>
                        {v.is_active ? "Ativa" : "Inativa"}
                      </span>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span>Estoque</span>
                        <input
                          type="number"
                          min={0}
                          value={stockDrafts[v.id] ?? String(v.stock_quantity)}
                          onChange={(e) => setStockDrafts((prev) => ({ ...prev, [v.id]: e.target.value }))}
                          disabled={busy}
                        />
                      </label>
                      <label className="field">
                        <span>Preço (R$, vazio = base)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={priceDrafts[v.id] ?? ""}
                          onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [v.id]: e.target.value }))}
                          placeholder={centsToBrlInput(product.price_cents)}
                          disabled={busy}
                        />
                      </label>
                    </div>

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="button button-primary button-small"
                        onClick={() => void handleUpdateVariant(v)}
                        disabled={busy}
                      >
                        Salvar
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => void handleUpdateVariant(v, { is_active: !v.is_active })}
                        disabled={busy}
                      >
                        {v.is_active ? "Desativar" : "Ativar"}
                      </button>
                      {confirmDeleteId === v.id ? (
                        <>
                          <button
                            type="button"
                            className="button button-danger button-small"
                            onClick={() => void handleDeleteVariant(v.id)}
                            disabled={busy}
                          >
                            Confirmar exclusão
                          </button>
                          <button
                            type="button"
                            className="button button-ghost button-small"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={busy}
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="button button-ghost button-small dt-danger"
                          onClick={() => setConfirmDeleteId(v.id)}
                          disabled={busy}
                        >
                          Excluir
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

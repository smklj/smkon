"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  EMPTY_FILTERS,
  KIND_LABELS,
  PRICE_PRESETS,
  catalogHref,
  countActiveFilters,
  parsePriceParam,
  resultCountLabel,
  serializeCatalogFilters,
  withFilters,
  type CatalogFilters,
  type CatalogKind,
  type CategoryRef,
} from "@/lib/commerce/catalog-filters";
import { IconClose, IconSliders } from "./StoreIcons";

type Props = {
  filters: CatalogFilters;
  categories: CategoryRef[];
  total: number;
};

type CountState = { status: "loading" | "ready" | "error"; total: number | null };
type Fetched = { key: string; status: "ready" | "error"; total: number | null };

function centsToInput(cents: number | null): string {
  return cents === null ? "" : String(Math.round(cents / 100));
}

/**
 * Filtros combináveis em drawer (lateral no desktop, folha inteira no celular), com contagem ao
 * vivo: "Ver N produtos" consulta a mesma API da página, então o número bate com o resultado.
 */
export function CatalogFiltersDrawer({ filters, categories, total }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CatalogFilters>(filters);
  const [minText, setMinText] = useState(centsToInput(filters.minPriceCents));
  const [maxText, setMaxText] = useState(centsToInput(filters.maxPriceCents));
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const activeCount = countActiveFilters(filters);

  const openDrawer = () => {
    setDraft(filters);
    setMinText(centsToInput(filters.minPriceCents));
    setMaxText(centsToInput(filters.maxPriceCents));
    setOpen(true);
  };

  const close = useCallback(() => {
    setOpen(false);
    openerRef.current?.focus();
  }, []);

  // Esc fecha, Tab circula dentro do painel e o fundo não rola.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // Contagem ao vivo, com espera curta e cancelamento da consulta anterior. O estado guarda o
  // resultado por combinação de filtros; "carregando" é só a falta dele para a combinação atual.
  const draftKey = serializeCatalogFilters({ ...draft, page: 1, sort: "newest" });
  const appliedKey = serializeCatalogFilters({ ...filters, page: 1, sort: "newest" });
  const count: CountState =
    draftKey === appliedKey
      ? { status: "ready", total }
      : fetched?.key === draftKey
        ? { status: fetched.status, total: fetched.total }
        : { status: "loading", total: null };

  useEffect(() => {
    if (!open || draftKey === appliedKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/store/products?${draftKey}${draftKey ? "&" : ""}limite=1`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { total?: number; source?: string };
        const ok = typeof data.total === "number" && (data.source === "live" || data.source === "demo" || data.source === "empty");
        setFetched({ key: draftKey, status: ok ? "ready" : "error", total: ok ? data.total! : null });
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setFetched({ key: draftKey, status: "error", total: null });
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, draftKey, appliedKey]);

  const setPriceText = (which: "min" | "max", text: string) => {
    const clean = text.replace(/[^\d]/g, "").slice(0, 7);
    if (which === "min") setMinText(clean);
    else setMaxText(clean);
    const cents = clean ? parsePriceParam(clean) : null;
    setDraft((d) => withFilters(d, which === "min" ? { minPriceCents: cents || null } : { maxPriceCents: cents }));
  };

  const applyPreset = (min: number | null, max: number | null) => {
    setMinText(min === null ? "" : String(min));
    setMaxText(max === null ? "" : String(max));
    setDraft((d) => withFilters(d, { minPriceCents: min === null ? null : min * 100, maxPriceCents: max === null ? null : max * 100 }));
  };

  const apply = () => {
    // Mínimo maior que o máximo: troca (a URL faz o mesmo ao ler).
    let next = draft;
    if (next.minPriceCents !== null && next.maxPriceCents !== null && next.minPriceCents > next.maxPriceCents) {
      next = { ...next, minPriceCents: next.maxPriceCents, maxPriceCents: next.minPriceCents };
    }
    setOpen(false);
    openerRef.current?.focus();
    router.push(catalogHref({ ...next, page: 1 }));
  };

  const clearAll = () => {
    setMinText("");
    setMaxText("");
    setDraft({ ...EMPTY_FILTERS, query: draft.query, sort: draft.sort });
  };

  const applyLabel =
    count.status === "loading"
      ? "Contando…"
      : count.status === "ready" && count.total !== null
        ? count.total === 0
          ? "Nenhum produto com esses filtros"
          : `Ver ${resultCountLabel(count.total)}`
        : "Ver resultados";

  const kinds: Array<{ value: CatalogKind | null; label: string }> = [
    { value: null, label: "Todos" },
    ...(Object.keys(KIND_LABELS) as CatalogKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] })),
  ];
  const presetActive = (min: number | null, max: number | null) =>
    draft.minPriceCents === (min === null ? null : min * 100) && draft.maxPriceCents === (max === null ? null : max * 100);

  return (
    <>
      <button
        ref={openerRef}
        type="button"
        className="catalog-filter-open"
        onClick={openDrawer}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <IconSliders size={15} />
        <span>Filtros</span>
        {activeCount > 0 && <span className="catalog-filter-count" aria-label={`${activeCount} aplicados`}>{activeCount}</span>}
      </button>

      {open && (
        <div className="cdrawer-root">
          <div className="cdrawer-scrim" onClick={close} aria-hidden="true" />
          <div ref={panelRef} className="cdrawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <header className="cdrawer-head">
              <h2 id={titleId}>Filtros</h2>
              <button type="button" className="cdrawer-close" onClick={close} aria-label="Fechar filtros" data-autofocus>
                <IconClose size={18} />
              </button>
            </header>

            <div className="cdrawer-body">
              <fieldset className="cdrawer-group">
                <legend>Tipo</legend>
                <div className="cdrawer-options">
                  {kinds.map((k) => (
                    <label key={k.label} className="cdrawer-option">
                      <input
                        type="radio"
                        name="catalog-kind"
                        checked={draft.kind === k.value}
                        onChange={() => setDraft((d) => withFilters(d, { kind: k.value }))}
                      />
                      <span>{k.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {categories.length > 0 && (
                <fieldset className="cdrawer-group">
                  <legend>Categoria</legend>
                  <div className="cdrawer-options">
                    <label className="cdrawer-option">
                      <input
                        type="radio"
                        name="catalog-category"
                        checked={draft.category === null}
                        onChange={() => setDraft((d) => withFilters(d, { category: null }))}
                      />
                      <span>Todas</span>
                    </label>
                    {categories.map((c) => (
                      <label key={c.slug} className="cdrawer-option">
                        <input
                          type="radio"
                          name="catalog-category"
                          checked={draft.category === c.slug}
                          onChange={() => setDraft((d) => withFilters(d, { category: c.slug }))}
                        />
                        <span>{c.name}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              <fieldset className="cdrawer-group">
                <legend>Preço</legend>
                <div className="cdrawer-presets">
                  {PRICE_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className={presetActive(p.min, p.max) ? "cdrawer-preset is-active" : "cdrawer-preset"}
                      aria-pressed={presetActive(p.min, p.max)}
                      onClick={() => (presetActive(p.min, p.max) ? applyPreset(null, null) : applyPreset(p.min, p.max))}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="cdrawer-range">
                  <label>
                    <span>Mínimo (R$)</span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      value={minText}
                      onChange={(e) => setPriceText("min", e.target.value)}
                    />
                  </label>
                  <span aria-hidden="true" className="cdrawer-range-sep">até</span>
                  <label>
                    <span>Máximo (R$)</span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Sem limite"
                      value={maxText}
                      onChange={(e) => setPriceText("max", e.target.value)}
                    />
                  </label>
                </div>
              </fieldset>

              <fieldset className="cdrawer-group">
                <legend>Disponibilidade</legend>
                <label className="cdrawer-option">
                  <input
                    type="checkbox"
                    checked={draft.inStockOnly}
                    onChange={(e) => setDraft((d) => withFilters(d, { inStockOnly: e.target.checked }))}
                  />
                  <span>Só produtos com estoque</span>
                </label>
              </fieldset>
            </div>

            <footer className="cdrawer-foot">
              <button type="button" className="cdrawer-clear" onClick={clearAll} disabled={countActiveFilters(draft) === 0}>
                Limpar filtros
              </button>
              <button
                type="button"
                className="cdrawer-apply"
                onClick={apply}
                disabled={count.status === "ready" && count.total === 0}
              >
                {applyLabel}
              </button>
              {/* Anuncia só o resultado final, não cada "Contando…" enquanto se digita o preço. */}
              <span className="sr-only" aria-live="polite">
                {count.status === "ready" && count.total !== null && draftKey !== appliedKey
                  ? `${resultCountLabel(count.total)} com esses filtros`
                  : ""}
              </span>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

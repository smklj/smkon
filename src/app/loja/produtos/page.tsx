import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listStoreProducts, getStoreSettings } from "@/lib/store/repository";
import { ProductCard } from "@/components/store/ProductCard";
import { CatalogSortSelect } from "@/components/store/CatalogSortSelect";
import { CatalogFiltersDrawer } from "@/components/store/CatalogFiltersDrawer";
import { CatalogStatusNotice } from "@/components/store/CatalogStatusNotice";
import { StoreBreadcrumbs } from "@/components/store/StoreBreadcrumbs";
import { JsonLd } from "@/components/store/JsonLd";
import { breadcrumbItemsFromCrumbs, breadcrumbJsonLd, catalogIndexing, storeSiteUrl } from "@/lib/store/seo";
import { storeOpenGraph, storeRobots } from "@/lib/store/seo-metadata";
import {
  KIND_LABELS,
  CATALOG_PAGE_SIZE,
  MAX_CATALOG_PAGE,
  activeFilterChips,
  catalogBreadcrumbs,
  catalogHeading,
  catalogHref,
  clearFiltersHref,
  hasAnyFilter,
  isRejectedQuery,
  paginate,
  parseCatalogFilters,
  resultCountLabel,
  toListOptions,
  withFilters,
  type CatalogFilters,
  type CatalogKind,
  type CategoryRef,
  type FilterChip,
} from "@/lib/commerce/catalog-filters";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filters = parseCatalogFilters(await searchParams);
  const settings = await getStoreSettings();
  const heading = catalogHeading(filters, settings.categories_nav);
  const title = filters.page > 1 ? `${heading} — página ${filters.page}` : heading;
  const description =
    filters.category || filters.kind
      ? `${heading} na ${settings.store_name}: preço, prazo de entrega e condições de pagamento à vista em cada produto.`
      : "Produtos Físicos, infoprodutos e achados da Shopee com preço, prazo e condições à vista.";
  // Facetas e busca fora do índice; base, tipo, categoria e paginação deles com canonical próprio (L6).
  const { index, canonicalPath } = catalogIndexing(filters, settings.categories_nav.map((c) => c.slug));
  const url = canonicalPath ? `${storeSiteUrl()}${canonicalPath}` : null;
  return {
    title,
    description,
    robots: storeRobots(index),
    ...(url
      ? {
          alternates: { canonical: url },
          openGraph: storeOpenGraph(settings.store_name, { title, description, url }),
        }
      : {}),
  };
}

/**
 * Sem resultado: para cada filtro aplicado, quantos produtos aparecem sem ele. Só mostra o que
 * de fato traz resultado (consultas com limite 1, em paralelo, no máximo 3).
 */
async function relaxations(filters: CatalogFilters, chips: FilterChip[]) {
  const candidates = chips.slice(0, 3);
  const results = await Promise.all(
    candidates.map(async (chip) => {
      const relaxed = parseCatalogFilters(new URL(chip.removeHref, "https://loja.local").searchParams);
      const { total, source } = await listStoreProducts({ ...toListOptions(relaxed, 1) });
      return source === "live" || source === "demo" ? { chip, total } : null;
    }),
  );
  return results.filter((r): r is { chip: FilterChip; total: number } => r !== null && r.total > 0);
}

export default async function StoreProductsPage({ searchParams }: Props) {
  const params = await searchParams;
  const filters = parseCatalogFilters(params);
  const settings = await getStoreSettings();
  const categories: CategoryRef[] = settings.categories_nav.map((c) => ({ name: c.name, slug: c.slug }));
  // "((" ou "%%" não viram "sem busca" (que mostraria tudo): é uma busca sem resultado.
  const rejectedQuery = isRejectedQuery(Array.isArray(params.q) ? params.q[0] : params.q);

  const { products, total, source } = rejectedQuery
    ? { products: [], total: 0, source: "live" as const }
    : await listStoreProducts(toListOptions(filters));

  // Página além do fim (link antigo, produto despublicado): leva para a última página que existe,
  // em vez de "Catálogo em preparação" ou "Nenhum produto".
  if (!rejectedQuery && filters.page > 1 && products.length === 0 && source !== "unavailable") {
    const probe = await listStoreProducts(toListOptions({ ...filters, page: 1 }, 1));
    const lastPage = Math.max(1, Math.min(MAX_CATALOG_PAGE, Math.ceil(probe.total / CATALOG_PAGE_SIZE)));
    redirect(catalogHref({ ...filters, page: probe.total > 0 ? lastPage : 1 }));
  }

  const pagination = paginate(filters, total);
  const chips = activeFilterChips(filters, categories);
  const filtered = hasAnyFilter(filters) || rejectedQuery;
  const noResults = products.length === 0 && (source === "live" || source === "demo" || (source === "empty" && filtered));
  const suggestions = noResults && chips.length > 0 ? await relaxations(filters, chips) : [];
  const pageHref = catalogHref(filters);

  const kindTabs: Array<{ value: CatalogKind | null; label: string }> = [
    { value: null, label: "Todos" },
    ...(Object.keys(KIND_LABELS) as CatalogKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] })),
  ];

  const crumbs = catalogBreadcrumbs(filters, categories);
  const indexing = catalogIndexing(filters, categories.map((c) => c.slug));

  return (
    <div className="catalog">
      <StoreBreadcrumbs crumbs={crumbs} />
      {indexing.index && indexing.canonicalPath && source !== "demo" && (
        <JsonLd data={breadcrumbJsonLd(storeSiteUrl(), breadcrumbItemsFromCrumbs(crumbs, indexing.canonicalPath))} />
      )}

      <header className="catalog-head">
        <h1>{rejectedQuery ? "Busca sem resultado" : catalogHeading(filters, categories)}</h1>
        {(source === "live" || source === "demo") && (
          <p className="catalog-count" aria-live="polite">
            {resultCountLabel(total)}
          </p>
        )}
      </header>

      <div className="catalog-toolbar">
        <nav aria-label="Tipo de produto" className="catalog-kinds">
          {kindTabs.map((tab) => {
            const active = filters.kind === tab.value;
            return (
              <Link
                key={tab.label}
                href={catalogHref(withFilters(filters, { kind: tab.value }))}
                className={active ? "catalog-kind is-active" : "catalog-kind"}
                aria-current={active ? "page" : undefined}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
        <div className="catalog-toolbar-actions">
          <CatalogFiltersDrawer filters={filters} categories={categories} total={total} />
          <CatalogSortSelect filters={filters} />
        </div>
      </div>

      {chips.length > 0 && (
        <ul className="catalog-chips" aria-label="Filtros aplicados">
          {chips.map((chip) => (
            <li key={chip.key}>
              <Link href={chip.removeHref} className="catalog-chip" aria-label={`Remover filtro ${chip.label}`}>
                <span>{chip.label}</span>
                <span aria-hidden="true" className="catalog-chip-x">×</span>
              </Link>
            </li>
          ))}
          {chips.length > 1 && (
            <li>
              <Link href={clearFiltersHref(filters)} className="catalog-chip-clear">
                Limpar tudo
              </Link>
            </li>
          )}
        </ul>
      )}

      {source === "demo" && !noResults && <CatalogStatusNotice source="demo" retryHref="/loja/produtos" />}

      {source === "unavailable" || (source === "empty" && !filtered) ? (
        <CatalogStatusNotice source={source} retryHref={pageHref} />
      ) : noResults ? (
        <section className="catalog-empty" aria-labelledby="catalog-empty-title">
          <h2 id="catalog-empty-title">
            {rejectedQuery
              ? "Nada encontrado para essa busca"
              : filters.query
                ? `Nada encontrado para “${filters.query}”`
                : "Nenhum produto com esses filtros"}
          </h2>
          {(filters.query || rejectedQuery) && (
            <p>Confira a grafia ou tente um termo mais curto, como o tipo do produto (“teclado”, “planilha”).</p>
          )}
          {suggestions.length > 0 && (
            <ul className="catalog-empty-suggestions">
              {suggestions.map(({ chip, total: n }) => (
                <li key={chip.key}>
                  <Link href={chip.removeHref}>
                    Sem “{chip.label}”: {resultCountLabel(n).toLowerCase()}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="catalog-empty-actions">
            {filtered && (
              <Link href={clearFiltersHref(filters)} className="catalog-btn catalog-btn-solid">
                Limpar filtros
              </Link>
            )}
            <Link href="/loja/produtos" className="catalog-btn catalog-btn-outline">
              Ver todos os produtos
            </Link>
          </div>
          {categories.length > 0 && (
            <nav aria-label="Categorias" className="catalog-empty-cats">
              <p>Categorias</p>
              <ul>
                {categories.map((c) => (
                  <li key={c.slug}>
                    <Link href={catalogHref({ ...filters, query: null, category: c.slug, page: 1, minPriceCents: null, maxPriceCents: null, inStockOnly: false })}>
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </section>
      ) : (
        <>
          <div className="store-grid catalog-grid">
            {products.map((product, i) => (
              <ProductCard key={product.id} product={product} priority={i < 2} />
            ))}
          </div>

          {pagination.totalPages > 1 && (
            <nav className="catalog-pages" aria-label="Paginação">
              {pagination.prevHref ? (
                <Link href={pagination.prevHref} className="catalog-btn catalog-btn-outline" rel="prev">
                  Anterior
                </Link>
              ) : (
                <span className="catalog-btn catalog-btn-outline is-disabled" aria-disabled="true">Anterior</span>
              )}
              <p>
                {pagination.rangeLabel} · página {pagination.page} de {pagination.totalPages}
              </p>
              {pagination.nextHref ? (
                <Link href={pagination.nextHref} className="catalog-btn catalog-btn-outline" rel="next">
                  Próxima
                </Link>
              ) : (
                <span className="catalog-btn catalog-btn-outline is-disabled" aria-disabled="true">Próxima</span>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

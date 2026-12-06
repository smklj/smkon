"use client";

import React from "react";
import { useRouter } from "next/navigation";
import {
  SORT_LABELS,
  catalogHref,
  withFilters,
  type CatalogFilters,
  type CatalogSort,
} from "@/lib/commerce/catalog-filters";

/** Ordenação que preserva os filtros aplicados (antes, trocar a ordem apagava a categoria). */
export function CatalogSortSelect({ filters }: { filters: CatalogFilters }) {
  const router = useRouter();

  return (
    <label className="catalog-sort">
      <span>Ordenar</span>
      <select
        value={filters.sort}
        onChange={(e) => router.push(catalogHref(withFilters(filters, { sort: e.target.value as CatalogSort })))}
      >
        {(Object.keys(SORT_LABELS) as CatalogSort[]).map((key) => (
          <option key={key} value={key}>
            {SORT_LABELS[key]}
          </option>
        ))}
      </select>
    </label>
  );
}

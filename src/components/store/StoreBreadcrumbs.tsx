import React from "react";
import Link from "next/link";
import type { Crumb } from "@/lib/commerce/catalog-filters";

/** Trilha de navegação da loja. O último item é a página atual (sem link). */
export function StoreBreadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Trilha de navegação" className="store-crumbs">
      <ol>
        {crumbs.map((c, i) => (
          <li key={`${c.label}-${i}`}>
            {c.href ? <Link href={c.href}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

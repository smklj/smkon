import React from "react";
import Link from "next/link";
import type { CatalogSource } from "@/lib/store/catalog-source";

/**
 * Estados honestos do catálogo (L0, P0-1): vazio, indisponível e demonstração.
 * Nunca preenche a vitrine com produto inventado.
 */
export function CatalogStatusNotice({
  source,
  retryHref,
}: {
  source: Exclude<CatalogSource, "live">;
  retryHref: string;
}) {
  if (source === "demo") {
    return (
      <p className="catalog-notice is-demo" role="note">
        <strong>Demonstração.</strong> Os produtos abaixo são fictícios e aparecem só fora de produção. Não podem ser comprados.
      </p>
    );
  }

  if (source === "unavailable") {
    return (
      <section className="catalog-notice is-block" aria-labelledby="catalog-notice-title">
        <h2 id="catalog-notice-title">Não conseguimos carregar o catálogo agora</h2>
        <p>O problema é do nosso lado. Seu carrinho continua salvo neste aparelho.</p>
        <Link href={retryHref} className="pdp-btn pdp-btn-buy" prefetch={false}>
          Tentar de novo
        </Link>
      </section>
    );
  }

  return (
    <section className="catalog-notice is-block" aria-labelledby="catalog-notice-title">
      <h2 id="catalog-notice-title">Catálogo em preparação</h2>
      <p>Ainda não há produtos publicados nesta loja. Se procura um projeto sob medida, peça um orçamento.</p>
      <Link href="/loja/orcamentos" className="pdp-btn pdp-btn-ghost">
        Pedir orçamento
      </Link>
    </section>
  );
}

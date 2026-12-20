import React from "react";
import Link from "next/link";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { HeroBanner } from "@/components/store/HeroBanner";
import { ProductCard } from "@/components/store/ProductCard";
import { SmartDiscoveryShelf } from "@/components/store/SmartDiscoveryShelf";
import { CatalogStatusNotice } from "@/components/store/CatalogStatusNotice";
import { IconArrowUpRight, IconPackage, IconShield, IconTruck } from "@/components/store/StoreIcons";
import { formatBRL } from "@/lib/commerce/pricing";
import { JsonLd } from "@/components/store/JsonLd";
import { organizationJsonLd, storeHomeTitle, storeSiteUrl, websiteJsonLd } from "@/lib/store/seo";
import type { Metadata } from "next";

export const revalidate = 60;

// "/loja" mostra a mesma home de "/": um endereço só no índice.
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getStoreSettings();
  return { title: { absolute: storeHomeTitle(settings.store_name) }, alternates: { canonical: "/" } };
}

export default async function LojaHomePage() {
  const settings = await getStoreSettings();

  // Cada seção busca sua categoria real para evitar cards repetidos na vitrine
  const [physicalRes, digitalRes, shopeeRes] = await Promise.all([
    listStoreProducts({ fulfillmentMode: "internal_physical", limit: 8 }),
    listStoreProducts({ fulfillmentMode: "internal_digital", limit: 4 }),
    listStoreProducts({ fulfillmentMode: "external_affiliate", limit: 4 }),
  ]);

  const sources = [physicalRes.source, digitalRes.source, shopeeRes.source];
  const catalogSource = sources.includes("live")
    ? "live"
    : sources.includes("demo")
      ? "demo"
      : sources.includes("unavailable")
        ? "unavailable"
        : "empty";

  // Com catálogo real, uma seção sem produto fica vazia: nunca mistura demo com produto real.
  const visible = (res: typeof physicalRes) =>
    catalogSource === "live" && res.source !== "live" ? [] : res.products;
  const physicalProducts = visible(physicalRes);
  const digitalProducts = visible(digitalRes);
  const shopeeProducts = visible(shopeeRes);

  const allProducts = Array.from(
    new Map([...physicalProducts, ...digitalProducts, ...shopeeProducts].map((p) => [p.id, p])).values(),
  );

  const freeShipping =
    settings.free_shipping_min_cents && settings.free_shipping_min_cents > 0
      ? formatBRL(settings.free_shipping_min_cents).replace(/,00$/, "")
      : null;

  const base = storeSiteUrl();

  return (
    <>
      <JsonLd data={[organizationJsonLd(base, settings), websiteJsonLd(base, settings.store_name)]} />
      {/* 1. Hero Principal */}
      <HeroBanner banners={settings.hero_banners} />

      {/* 2. Fatos da loja: só o que existe e pode ser conferido (L2, P1-9/P2-4). */}
      <ul className="home-facts" aria-label="Como a loja funciona">
        {freeShipping && (
          <li className="home-fact-item">
            <span className="home-fact-icon" aria-hidden="true">
              <IconTruck size={18} />
            </span>
            <span className="home-fact-text">
              <strong>Frete grátis acima de {freeShipping}</strong>
              <span>Envio rastreado para todo o Brasil</span>
            </span>
          </li>
        )}
        <li className="home-fact-item">
          <Link href="/loja/trocas" className="home-fact-link">
            <span className="home-fact-icon" aria-hidden="true">
              <IconShield size={18} />
            </span>
            <span className="home-fact-text">
              <strong>Devolução em até 7 dias após o recebimento</strong>
              <span>Consulte nossa política de trocas</span>
            </span>
          </Link>
        </li>
        <li className="home-fact-item">
          <Link href="/loja/rastrear" className="home-fact-link">
            <span className="home-fact-icon" aria-hidden="true">
              <IconPackage size={18} />
            </span>
            <span className="home-fact-text">
              <strong>Acompanhe o pedido pelo código</strong>
              <span>Status atualizado em tempo real</span>
            </span>
          </Link>
        </li>
      </ul>

      {/* 3. Vitrine: estados honestos quando não há catálogo publicado (L1, P0-1) */}
      {catalogSource === "demo" && <CatalogStatusNotice source="demo" retryHref="/loja" />}
      {allProducts.length === 0 && catalogSource !== "live" && catalogSource !== "demo" ? (
        <CatalogStatusNotice source={catalogSource} retryHref="/loja" />
      ) : (
      <SmartDiscoveryShelf products={allProducts}>
        {/* Ofertas do Dia + Produtos Físicos / Hardware */}
        <section className="store-section">
          <div className="store-section-header">
            <div>
              <span className="store-section-kicker">Vendido e entregue pela SMKON</span>
              <h2 className="store-section-title">Setup e periféricos</h2>
            </div>
            <Link href="/loja/produtos?tipo=fisico" className="store-section-link">
              <span>Ver todos</span>
              <IconArrowUpRight size={14} />
            </Link>
          </div>

          {physicalProducts.length > 0 ? (
            <div className="store-grid">
              {physicalProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <p className="home-section-empty">Nenhum produto físico publicado no momento.</p>
          )}
        </section>

        {/* Infoprodutos, Sistemas PDV & Soluções Digitais */}
        {digitalProducts.length > 0 && (
          <section className="store-section store-section-panel">
            <div className="store-section-header">
              <div>
                <span className="store-section-kicker">Acesso liberado após o pagamento</span>
                <h2 className="store-section-title">Produtos digitais</h2>
              </div>
              <Link href="/loja/produtos?tipo=digital" className="store-section-link">
                <span>Ver todos</span>
                <IconArrowUpRight size={14} />
              </Link>
            </div>

            <div className="store-grid store-grid-scroll-mobile">
              {digitalProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}

        {/* Afiliados Shopee: comissão declarada antes do clique (L0 P0-6, CONAR; regra 7) */}
        {shopeeProducts.length > 0 && (
          <section className="store-section store-section-shopee" aria-describedby="home-affiliate-note">
            <div className="store-section-header">
              <div>
                <span className="store-section-kicker">Compra feita no site da Shopee</span>
                <h2 className="store-section-title">Achados da Shopee</h2>
              </div>
              <Link href="/loja/produtos?tipo=afiliado" className="store-section-link">
                <span>Ver todos</span>
                <IconArrowUpRight size={14} />
              </Link>
            </div>
            <p id="home-affiliate-note" className="home-affiliate-note">
              Links de afiliado: a SMKON pode receber comissão pelas compras feitas por eles. Preço, estoque,
              entrega e troca são da Shopee.
            </p>

            <div className="store-grid store-grid-scroll-mobile">
              {shopeeProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}
      </SmartDiscoveryShelf>
      )}

    </>
  );
}

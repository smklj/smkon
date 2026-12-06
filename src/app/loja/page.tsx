import React from "react";
import Link from "next/link";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { HeroBanner } from "@/components/store/HeroBanner";
import { FlashDealsBar } from "@/components/store/FlashDealsBar";
import { ProductCard } from "@/components/store/ProductCard";
import { SmartDiscoveryShelf } from "@/components/store/SmartDiscoveryShelf";
import { CatalogStatusNotice } from "@/components/store/CatalogStatusNotice";
import {
  IconArrowUpRight,
  IconCheck,
  IconCode,
  IconShield,
  IconTruck,
  IconZap,
} from "@/components/store/StoreIcons";

export const revalidate = 60;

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

  return (
    <>
      {/* 1. Hero Principal */}
      <HeroBanner banners={settings.hero_banners} />

      {/* 2. Faixa de Confiança Compacta (1 linha limpa, sem caixas gigantes) */}
      <section className="store-benefits-strip" aria-label="Garantias da loja">
        <div className="store-benefit-item">
          <IconZap size={15} />
          <span>PIX com aprovação instantânea</span>
        </div>
        <div className="store-benefit-item">
          <IconTruck size={15} />
          <span>Envio rastreado para todo o Brasil</span>
        </div>
        <div className="store-benefit-item">
          <IconCheck size={15} />
          <span>Entrega digital imediata</span>
        </div>
        <div className="store-benefit-item">
          <IconShield size={15} />
          <span>Compra segura e curadoria verificada</span>
        </div>
      </section>

      {/* 3. Vitrine: estados honestos quando não há catálogo publicado (L1, P0-1) */}
      {catalogSource === "demo" && <CatalogStatusNotice source="demo" retryHref="/loja" />}
      {allProducts.length === 0 && catalogSource !== "live" && catalogSource !== "demo" ? (
        <CatalogStatusNotice source={catalogSource} retryHref="/loja" />
      ) : (
      <SmartDiscoveryShelf products={allProducts}>
        {/* Ofertas do Dia + Produtos Físicos / Hardware */}
        <section className="store-section">
          <FlashDealsBar />

          <div className="store-section-header">
            <div>
              <span className="store-section-kicker">Loja Própria · Envio Rastrado</span>
              <h2 className="store-section-title">Hardware, Setup & Periféricos</h2>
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
            <p style={{ color: "var(--store-muted)", fontSize: "13px" }}>
              Nenhum produto físico publicado no momento.
            </p>
          )}
        </section>

        {/* Infoprodutos, Sistemas PDV & Soluções Digitais */}
        {digitalProducts.length > 0 && (
          <section className="store-section store-section-panel">
            <div className="store-section-header">
              <div>
                <span className="store-section-kicker">Liberação Automática Pós-Pagamento</span>
                <h2 className="store-section-title">Infoprodutos, Sistemas PDV & Planilhas</h2>
              </div>
              <Link href="/loja/produtos?tipo=digital" className="store-section-link">
                <span>Ver soluções digitais</span>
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

        {/* Curadoria Oficial Shopee */}
        {shopeeProducts.length > 0 && (
          <section className="store-section store-section-shopee">
            <div className="store-section-header" style={{ borderColor: "rgba(238, 77, 45, 0.22)" }}>
              <div>
                <span className="store-section-kicker" style={{ color: "var(--store-shopee)" }}>
                  Compra Externa no Site Oficial Shopee
                </span>
                <h2 className="store-section-title">Achados Verificados</h2>
              </div>
              <Link href="/loja/produtos?tipo=shopee" className="store-section-link" style={{ color: "var(--store-shopee)" }}>
                <span>Ver todos na Shopee</span>
                <IconArrowUpRight size={14} />
              </Link>
            </div>

            <div className="store-grid store-grid-scroll-mobile">
              {shopeeProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}
      </SmartDiscoveryShelf>
      )}

      {/* 6. Bloco Único de Engenharia de Software (Sites, APIs, Sistemas) */}
      <section className="store-engineering-cta">
        <div style={{ maxWidth: "620px" }}>
          <span className="store-section-kicker">SMKON Engineering Studio</span>
          <h2 style={{ fontSize: "22px", fontWeight: 800, color: "var(--store-text)", margin: "6px 0 8px" }}>
            Precisa de um site, loja virtual, API ou automação sob medida?
          </h2>
          <p style={{ fontSize: "13px", color: "var(--store-muted)", margin: 0, lineHeight: "1.6" }}>
            Use nosso simulador automático para calcular faixa de investimento, prazo em dias úteis e gerar uma proposta técnica na hora.
          </p>
        </div>

        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <Link href="/loja/orcamentos" className="store-btn store-btn-primary">
            <IconCode size={15} />
            <span>Simular Orçamento Agora</span>
          </Link>
          <Link href="/loja/rastrear" className="store-btn store-btn-secondary">
            Rastrear Pedido
          </Link>
        </div>
      </section>
    </>
  );
}

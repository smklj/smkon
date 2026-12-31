import React, { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductReviews, getStoreProductBySlug, getStoreSettings } from "@/lib/store/repository";
import { categoryHrefFor } from "@/lib/commerce/catalog-filters";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { getMercadoPagoAccessToken } from "@/lib/integrations/mercado-pago/client";
import { ProductCard } from "@/components/store/ProductCard";
import {
  ProductVariantProvider,
  VariantGallery,
  VariantPrice,
  VariantSelector,
  VariantStock,
} from "@/components/store/ProductVariants";
import { ProductReviews, ReviewSummaryLink } from "@/components/store/ProductReviews";
import { ProductQuestions } from "@/components/store/ProductQuestions";
import { formatBRL } from "@/lib/commerce/pricing";
import { hasVariants } from "@/lib/commerce/variants";
import { affiliatePlatformMeta, isAffiliateProduct } from "@/lib/commerce/affiliate";
import { IconArrowUpRight } from "@/components/store/StoreIcons";
import type { StoreProduct } from "@/lib/store/types";
import { ProductDetailActions } from "./ProductDetailActions";
import { TrackViewItem } from "@/components/store/FunnelTracking";
import { JsonLd } from "@/components/store/JsonLd";
import { breadcrumbJsonLd, metaDescription, productImageUrls, productJsonLd, storeSiteUrl } from "@/lib/store/seo";
import { storeOpenGraph, storeRobots } from "@/lib/store/seo-metadata";

// generateMetadata e a página pedem o mesmo produto: uma consulta por request.
const getProduct = cache(getStoreProductBySlug);

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [{ product, source }, settings] = await Promise.all([getProduct(slug), getStoreSettings()]);

  if (!product) {
    return {
      title: source === "unavailable" ? "Produto indisponível no momento" : "Produto não encontrado",
      robots: storeRobots(false),
    };
  }

  const seoTitle = product.seo_title?.trim() || product.name;
  const description =
    metaDescription(product.seo_description || product.short_description || product.description) ??
    `${product.name} por ${formatBRL(product.price_cents)} na ${settings.store_name}.`;
  const base = storeSiteUrl();
  // Canonical sem `?variante=`: uma página por produto, variações no JSON-LD (ProductGroup).
  const url = `${base}/loja/produtos/${encodeURIComponent(product.slug)}`;
  const ogImage = productImageUrls(base, product.image_urls)[0];

  return {
    title: seoTitle,
    description,
    alternates: { canonical: url },
    // Demo nunca entra no índice.
    robots: storeRobots(source !== "demo"),
    openGraph: storeOpenGraph(settings.store_name, {
      title: product.name,
      description,
      url,
      ...(ogImage ? { images: [{ url: ogImage, alt: product.name }] } : {}),
    }),
    twitter: {
      card: ogImage ? "summary_large_image" : "summary",
      title: product.name,
      description,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

function formatWeight(grams: number): string {
  return grams >= 1000
    ? `${(grams / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`
    : `${Math.round(grams)} g`;
}

function specRows(product: StoreProduct): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const affiliate = isAffiliateProduct(product);
  if (product.brand) rows.push(["Marca", product.brand]);
  if (product.sku) rows.push(["Código (SKU)", product.sku]);
  if (product.gtin_ean) rows.push(["Código de barras (EAN)", product.gtin_ean]);
  if (!affiliate && hasVariants(product.variant_option_names) && (product.variants ?? []).length > 0) {
    rows.push(["Opções", product.variant_option_names.join(", ")]);
  }
  if (!affiliate && product.fulfillment_mode === "internal_physical") {
    if (product.weight_grams) rows.push(["Peso com embalagem", formatWeight(product.weight_grams)]);
    if (product.height_cm && product.width_cm && product.length_cm) {
      rows.push(["Embalagem (A × L × C)", `${product.height_cm} × ${product.width_cm} × ${product.length_cm} cm`]);
    }
  }
  rows.push([
    "Entrega",
    affiliate
      ? affiliatePlatformMeta(product).deliverySpec
      : product.fulfillment_mode === "internal_digital"
        ? "Digital, liberada depois da confirmação do pagamento"
        : "Envio pela SMKON com código de rastreio",
  ]);
  rows.push(["Categoria", product.subcategory ? `${product.category} › ${product.subcategory}` : product.category]);
  return rows;
}

function ProductUnavailable({ slug }: { slug: string }) {
  return (
    <section className="pdp-state" aria-labelledby="pdp-state-title">
      <h1 id="pdp-state-title">Não conseguimos carregar este produto agora</h1>
      <p>O catálogo não respondeu. Seu carrinho continua salvo neste aparelho.</p>
      <div className="pdp-state-actions">
        <Link href={`/loja/produtos/${encodeURIComponent(slug)}`} className="pdp-btn pdp-btn-buy" prefetch={false}>
          Tentar de novo
        </Link>
        <Link href="/loja" className="pdp-btn pdp-btn-ghost">
          Voltar para a loja
        </Link>
      </div>
    </section>
  );
}

export default async function ProductDetailPage({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const [{ product, related, source }, settings] = await Promise.all([getProduct(slug), getStoreSettings()]);

  if (!product) {
    if (source === "unavailable") return <ProductUnavailable slug={slug} />;
    notFound();
  }

  const isDemo = source === "demo";
  const isAffiliate = isAffiliateProduct(product);
  const affiliateMeta = isAffiliate ? affiliatePlatformMeta(product) : null;
  const isDigital = !isAffiliate && product.fulfillment_mode === "internal_digital";
  const requestedVariant = typeof query.variante === "string" ? query.variante : null;
  // Só avaliações aprovadas de compra verificada; afiliado não tem avaliação nossa.
  const reviews = isAffiliate || isDemo ? { summary: null, reviews: [] } : await getProductReviews(product.id);
  const affiliateUrl = safeHttpUrl(product.affiliate_url);
  const categoryHref = categoryHrefFor(product.category, settings.categories_nav);
  const description = product.description || product.short_description;
  // Só cita o meio de pagamento quando ele está de fato configurado neste ambiente.
  const paymentsConfigured = Boolean(getMercadoPagoAccessToken());

  const base = storeSiteUrl();
  // Demo não vira dado estruturado. Avaliação só a aprovada de compra verificada (L1b).
  const structuredData = isDemo
    ? []
    : [
        productJsonLd(base, product, { storeName: settings.store_name, reviews: reviews.summary }),
        breadcrumbJsonLd(base, [
          { name: "Início", path: "/" },
          { name: "Produtos", path: "/loja/produtos" },
          // Categoria fora do menu vira link de busca (noindex): fica fora da trilha estruturada.
          ...(categoryHref.includes("categoria=") ? [{ name: product.category, path: categoryHref }] : []),
          { name: product.name, path: `/loja/produtos/${encodeURIComponent(product.slug)}` },
        ]),
      ];

  return (
    <div className="pdp">
      <JsonLd data={structuredData} />
      <TrackViewItem productId={product.id} enabled={!isDemo} />
      <nav aria-label="Trilha de navegação" className="pdp-breadcrumb">
        <ol>
          <li>
            <Link href="/loja">Início</Link>
          </li>
          <li>
            <Link href="/loja/produtos">Produtos</Link>
          </li>
          <li>
            <Link href={categoryHref}>{product.category}</Link>
          </li>
          <li aria-current="page">{product.name}</li>
        </ol>
      </nav>

      {isDemo && (
        <p className="pdp-demo-banner" role="note">
          <strong>Demonstração.</strong> Produto fictício, exibido só fora de produção. Não pode ser comprado.
        </p>
      )}

      <ProductVariantProvider product={product} initialVariantId={requestedVariant}>
        <div className="pdp-main">
          <VariantGallery />

          <div className="pdp-buybox">
            <p className="pdp-kicker">
              <span>{product.category}</span>
              {isDigital && <span className="pdp-tag">Produto digital</span>}
              {isAffiliate && <span className="pdp-tag is-affiliate">Link de afiliado</span>}
            </p>

            <h1 className="pdp-title">{product.name}</h1>
            {reviews.summary && <ReviewSummaryLink summary={reviews.summary} />}
            {product.short_description && product.description && <p className="pdp-lead">{product.short_description}</p>}

            <VariantPrice terms={settings.payment_terms} isAffiliate={isAffiliate} />

            {!isAffiliate && <VariantSelector />}

            {!isAffiliate && <VariantStock />}

            {isAffiliate && affiliateMeta ? (
              <div className="pdp-affiliate">
                <p>{affiliateMeta.pdpNotice}</p>
                {affiliateUrl ? (
                  <a href={affiliateUrl} target="_blank" rel="noopener noreferrer sponsored" className="pdp-btn pdp-btn-affiliate">
                    <span>{affiliateMeta.ctaLabel}</span>
                    <IconArrowUpRight size={16} />
                    <span className="sr-only"> {affiliateMeta.srNewTabHint}</span>
                  </a>
                ) : (
                  <p className="pdp-muted">O link desta oferta está indisponível no momento.</p>
                )}
              </div>
            ) : (
              <ProductDetailActions product={product} isDemo={isDemo} />
            )}

            {!isAffiliate && (
              <ul className="pdp-assurances">
                {isDigital ? (
                  <li>
                    Acesso enviado por e-mail e na página do pedido depois da confirmação do pagamento.
                  </li>
                ) : (
                  <li>
                    Devolução em até 7 dias após o recebimento.{" "}
                    <Link href="/loja/trocas">Política de trocas</Link>
                  </li>
                )}
                {paymentsConfigured && (
                  <li>
                    Pagamento processado pelo Mercado Pago. <Link href="/loja/privacidade">Privacidade</Link>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </ProductVariantProvider>

      <div className="pdp-details">
        {description && (
          <section className="pdp-section" aria-labelledby="pdp-desc">
            <h2 id="pdp-desc">Descrição</h2>
            <div className="pdp-description">{description}</div>
          </section>
        )}

        {product.video_url && safeHttpUrl(product.video_url) && (
          <section className="pdp-section" aria-labelledby="pdp-video">
            <h2 id="pdp-video">Vídeo demonstrativo</h2>
            {/\.(mp4|webm)(\?|$)/i.test(product.video_url) ? (
              <video controls preload="metadata" className="pdp-video-player" src={safeHttpUrl(product.video_url)!} />
            ) : (
              <p>
                <a href={safeHttpUrl(product.video_url)!} target="_blank" rel="noopener noreferrer" className="pdp-video-link">
                  Assistir demonstração do produto ↗
                </a>
              </p>
            )}
          </section>
        )}

        {isDigital && product.digital_benefits.length > 0 && (
          <section className="pdp-section" aria-labelledby="pdp-included">
            <h2 id="pdp-included">O que está incluído</h2>
            <ul className="pdp-included">
              {product.digital_benefits.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </section>
        )}

        {reviews.summary && <ProductReviews summary={reviews.summary} reviews={reviews.reviews} />}

        {!isAffiliate && !isDemo && <ProductQuestions productId={product.id} productName={product.name} />}

        <section className="pdp-section" aria-labelledby="pdp-specs">
          <h2 id="pdp-specs">Especificações</h2>
          <dl className="pdp-specs">
            {specRows(product).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {related.length > 0 && (
        <section className="pdp-related" aria-labelledby="pdp-related-title">
          <div className="pdp-related-head">
            <h2 id="pdp-related-title">Da mesma categoria</h2>
            <Link href={categoryHref}>Ver todos</Link>
          </div>
          <div className="store-grid">
            {related.map((rel) => (
              <ProductCard key={rel.id} product={rel} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

import React, { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStoreProductBySlug, getStoreSettings } from "@/lib/store/repository";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { getMercadoPagoAccessToken } from "@/lib/integrations/mercado-pago/client";
import { ProductCard } from "@/components/store/ProductCard";
import { ProductGallery } from "@/components/store/ProductGallery";
import { compareAtDiscountPercent, describePaymentOffer, formatBRL, splitBRL } from "@/lib/commerce/pricing";
import { describeStock } from "@/lib/commerce/stock";
import type { StoreProduct } from "@/lib/store/types";
import { ProductDetailActions } from "./ProductDetailActions";

// generateMetadata e a página pedem o mesmo produto: uma consulta por request.
const getProduct = cache(getStoreProductBySlug);

type Props = {
  params: Promise<{ slug: string }>;
};

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev").replace(/\/+$/, "");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { product, source } = await getProduct(slug);

  if (!product) {
    return {
      title: source === "unavailable" ? "Produto indisponível no momento | SMKON" : "Produto não encontrado | SMKON",
      robots: { index: false },
    };
  }

  const title = `${product.name} | SMKON Loja Oficial`;
  const description =
    product.short_description || product.description?.slice(0, 160) || `${product.name} por ${formatBRL(product.price_cents)} na SMKON.`;
  const base = siteUrl();
  const url = `${base}/loja/produtos/${product.slug}`;
  const primary = product.image_urls[0];
  const ogImage = primary ? (primary.startsWith("http") ? primary : `${base}${primary}`) : undefined;

  return {
    title,
    description,
    alternates: { canonical: url },
    ...(source === "demo" ? { robots: { index: false, follow: false } } : {}),
    openGraph: {
      title,
      description,
      type: "website",
      locale: "pt_BR",
      url,
      ...(ogImage ? { images: [{ url: ogImage, alt: product.name }] } : {}),
    },
    twitter: {
      card: ogImage ? "summary_large_image" : "summary",
      title,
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
  if (product.sku) rows.push(["Código (SKU)", product.sku]);
  if (product.fulfillment_mode === "internal_physical") {
    if (product.weight_grams) rows.push(["Peso com embalagem", formatWeight(product.weight_grams)]);
    if (product.height_cm && product.width_cm && product.length_cm) {
      rows.push(["Embalagem (A × L × C)", `${product.height_cm} × ${product.width_cm} × ${product.length_cm} cm`]);
    }
  }
  rows.push([
    "Entrega",
    product.fulfillment_mode === "internal_digital"
      ? "Digital, liberada depois da confirmação do pagamento"
      : product.fulfillment_mode === "external_affiliate"
        ? "Pela Shopee, pelo vendedor do anúncio"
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

export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;
  const [{ product, related, source }, settings] = await Promise.all([getProduct(slug), getStoreSettings()]);

  if (!product) {
    if (source === "unavailable") return <ProductUnavailable slug={slug} />;
    notFound();
  }

  const isDemo = source === "demo";
  const isAffiliate = product.fulfillment_mode === "external_affiliate";
  const isDigital = product.fulfillment_mode === "internal_digital";
  const stock = describeStock(product);
  const discountPct = compareAtDiscountPercent(product.compare_at_price_cents, product.price_cents);
  const offer = describePaymentOffer(product.price_cents, settings.payment_terms);
  const price = splitBRL(product.price_cents);
  const affiliateUrl = safeHttpUrl(product.affiliate_url);
  const categoryHref = `/loja/produtos?categoria=${encodeURIComponent(product.category)}`;
  const description = product.description || product.short_description;
  // Só cita o meio de pagamento quando ele está de fato configurado neste ambiente.
  const paymentsConfigured = Boolean(getMercadoPagoAccessToken());

  return (
    <div className="pdp">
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

      <div className="pdp-main">
        <ProductGallery images={product.image_urls} productName={product.name} />

        <div className="pdp-buybox">
          <p className="pdp-kicker">
            <span>{product.category}</span>
            {isDigital && <span className="pdp-tag">Produto digital</span>}
            {isAffiliate && <span className="pdp-tag is-affiliate">Link de afiliado</span>}
          </p>

          <h1 className="pdp-title">{product.name}</h1>
          {product.short_description && product.description && <p className="pdp-lead">{product.short_description}</p>}

          <div className="pdp-price">
            {discountPct !== null && (
              <p className="pdp-price-before">
                <span className="pdp-strike">{formatBRL(product.compare_at_price_cents!)}</span>
                <span className="pdp-discount">−{discountPct}%</span>
              </p>
            )}
            <p className="pdp-price-now">
              <span aria-hidden="true">
                {price.main}
                <span className="pdp-price-frac">{price.frac}</span>
              </span>
              <span className="pdp-sr-only">Preço: {formatBRL(product.price_cents)}</span>
            </p>
            {!isAffiliate && (
              <>
                {offer.pix && (
                  <p className="pdp-price-line">
                    <strong>{formatBRL(offer.pix.priceCents)}</strong> no Pix ({offer.pix.discountPercent}% de desconto)
                  </p>
                )}
                <p className="pdp-price-line">{offer.cardLine}</p>
              </>
            )}
          </div>

          {!isAffiliate && (
            <p className={`pdp-stock is-${stock.state}`}>
              <span className="pdp-stock-dot" aria-hidden="true" />
              {stock.label}
            </p>
          )}

          {isAffiliate ? (
            <div className="pdp-affiliate">
              <p>
                Este produto é vendido e entregue pela Shopee. A SMKON pode receber comissão se você comprar por este link.
                Preço, estoque, frete e garantia são do anúncio na Shopee.
              </p>
              {affiliateUrl ? (
                <a href={affiliateUrl} target="_blank" rel="noopener noreferrer sponsored" className="pdp-btn pdp-btn-affiliate">
                  Ver anúncio na Shopee
                </a>
              ) : (
                <p className="pdp-muted">O link deste anúncio está indisponível.</p>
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

      <div className="pdp-details">
        {description && (
          <section className="pdp-section" aria-labelledby="pdp-desc">
            <h2 id="pdp-desc">Descrição</h2>
            <div className="pdp-description">{description}</div>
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

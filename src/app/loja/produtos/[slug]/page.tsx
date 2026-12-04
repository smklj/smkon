import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStoreProductBySlug } from "@/lib/store/repository";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { ProductCard } from "@/components/store/ProductCard";
import { ProductDetailActions } from "./ProductDetailActions";
import { ProductGallery } from "@/components/store/ProductGallery";

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const { product } = await getStoreProductBySlug(slug);

  if (!product) return { title: "Produto não encontrado | SMKON" };

  const title = `${product.name} | SMKON Loja Oficial`;
  const description =
    product.short_description ||
    product.description?.slice(0, 160) ||
    `${product.name} por ${formatBRL(product.price_cents)} na SMKON.`;
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev").replace(/\/+$/, "");
  const primaryImg = product.image_urls[0] || "/brand/demo-keyboard.jpg";
  const resolvedOgImage = primaryImg.startsWith("http") ? primaryImg : `${baseUrl}${primaryImg}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      locale: "pt_BR",
      url: `${baseUrl}/loja/produtos/${product.slug}`,
      images: [{ url: resolvedOgImage, alt: product.name }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [resolvedOgImage],
    },
  };
}

export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;
  const { product, related } = await getStoreProductBySlug(slug);

  if (!product) {
    notFound();
  }

  const isShopee = product.fulfillment_mode === "external_affiliate";
  const isDigital = product.fulfillment_mode === "internal_digital";

  return (
    <div>
      {/* Breadcrumbs */}
      <nav style={{ marginBottom: "20px", fontSize: "12px", color: "var(--store-muted)" }}>
        <Link href="/loja" style={{ color: "var(--store-muted)" }}>Início</Link>
        <span style={{ margin: "0 8px" }}>/</span>
        <Link href="/loja/produtos" style={{ color: "var(--store-muted)" }}>Produtos</Link>
        <span style={{ margin: "0 8px" }}>/</span>
        <Link href={`/loja/produtos?categoria=${encodeURIComponent(product.category)}`} style={{ color: "var(--store-muted)" }}>
          {product.category}
        </Link>
        <span style={{ margin: "0 8px" }}>/</span>
        <span style={{ color: "var(--store-text)" }}>{product.name}</span>
      </nav>

      {/* Main product presentation */}
      <div className="store-pdp-card">
        {/* Gallery */}
        <ProductGallery images={product.image_urls} productName={product.name} />

        {/* Product Details */}
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", color: "var(--store-muted)", textTransform: "uppercase" }}>
                {product.category}
              </span>
              {isShopee && (
                <span className="store-badge-shopee" style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "4px" }}>
                  Shopee Oficial
                </span>
              )}
              {isDigital && (
                <span className="store-badge-digital" style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "4px" }}>
                  Infoproduto Digital
                </span>
              )}
              {product.score !== null && (
                <span className="store-badge-score" style={{ position: "static" }}>
                  ★ Score SMKON: {product.score.toFixed(1)}
                </span>
              )}
            </div>

            <h1 className="store-pdp-title" style={{ fontSize: "26px", fontWeight: "800", color: "var(--store-text)", lineHeight: "1.3" }}>
              {product.name}
            </h1>

            {product.sku && (
              <span style={{ fontSize: "12px", color: "var(--store-muted)" }}>
                SKU: {product.sku}
              </span>
            )}
          </div>

          {/* Preço */}
          <div
            style={{
              padding: "16px 20px",
              background: "#f8f8fa",
              borderRadius: "10px",
              border: "1px solid var(--store-border)",
            }}
          >
            {product.compare_at_price_cents && product.compare_at_price_cents > product.price_cents && (
              <div style={{ fontSize: "13px", color: "var(--store-muted)", textDecoration: "line-through" }}>
                De {formatBRL(product.compare_at_price_cents)}
              </div>
            )}
            <div style={{ fontSize: "30px", fontWeight: "800", color: "var(--store-accent)" }}>
              {formatBRL(product.price_cents)}
            </div>
            <div style={{ fontSize: "12px", color: "var(--store-muted)", marginTop: "4px" }}>
              Em até 12x no cartão ou com desconto no PIX instantâneo
            </div>
          </div>

          {/* Indicador de Estoque */}
          {!isShopee && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
              <span style={{ color: product.stock_quantity > 0 || !product.track_inventory ? "var(--store-success)" : "#ef4444" }}>
                ●
              </span>
              <span>
                {product.track_inventory
                  ? product.stock_quantity > 0
                    ? `Disponível em estoque (${product.stock_quantity} unidades)`
                    : "Produto temporariamente esgotado"
                  : "Disponível para envio imediato"}
              </span>
            </div>
          )}

          {/* Shopee Notice or Action */}
          {isShopee ? (
            <div
              style={{
                background: "rgba(238, 77, 45, 0.08)",
                border: "1px solid rgba(238, 77, 45, 0.3)",
                borderRadius: "12px",
                padding: "18px",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
              }}
            >
              <div style={{ fontSize: "13px", color: "#9a3412", lineHeight: "1.5" }}>
                <strong>Produto parceiro verificado:</strong> Este item é vendido e enviado diretamente por vendedores oficiais na Shopee com garantia e proteção ao consumidor.
              </div>
              <a
                href={safeHttpUrl(product.affiliate_url) || "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="store-btn store-btn-shopee"
                style={{ padding: "14px", fontSize: "15px" }}
              >
                Comprar com Desconto na Shopee ↗
              </a>
            </div>
          ) : (
            <ProductDetailActions product={product} />
          )}

          {/* Benefícios se for Digital */}
          {isDigital && product.digital_benefits.length > 0 && (
            <div
              style={{
                background: "rgba(37, 99, 235, 0.08)",
                border: "1px solid rgba(59, 130, 246, 0.3)",
                borderRadius: "12px",
                padding: "16px",
              }}
            >
              <h4 style={{ fontSize: "13px", fontWeight: "700", color: "var(--store-accent)", marginBottom: "8px" }}>
                Incluso nesta solução digital:
              </h4>
              <ul style={{ paddingLeft: "20px", margin: 0, fontSize: "13px", color: "var(--store-text)" }}>
                {product.digital_benefits.map((b, idx) => (
                  <li key={idx} style={{ marginBottom: "4px" }}>{b}</li>
                ))}
              </ul>
              <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--store-muted)" }}>
                Acesso liberado automaticamente após confirmação do pagamento.
              </div>
            </div>
          )}

          {/* Especificações Técnicas estilo Marketplace */}
          <div style={{ marginTop: "8px", border: "1px solid var(--store-border)", borderRadius: "10px", overflow: "hidden" }}>
            <div style={{ padding: "10px 14px", background: "#f8f8fa", fontSize: "12px", fontWeight: 700, color: "var(--store-text)" }}>
              Especificações Técnicas
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", fontSize: "12px" }}>
              <div style={{ padding: "9px 14px", color: "var(--store-muted)", borderTop: "1px solid var(--store-border)" }}>Categoria</div>
              <div style={{ padding: "9px 14px", color: "var(--store-text)", borderTop: "1px solid var(--store-border)" }}>{product.category}</div>
              {product.sku && (
                <>
                  <div style={{ padding: "9px 14px", color: "var(--store-muted)", borderTop: "1px solid var(--store-border)" }}>Código / SKU</div>
                  <div style={{ padding: "9px 14px", color: "var(--store-text)", borderTop: "1px solid var(--store-border)" }}>{product.sku}</div>
                </>
              )}
              <div style={{ padding: "9px 14px", color: "var(--store-muted)", borderTop: "1px solid var(--store-border)" }}>Modalidade</div>
              <div style={{ padding: "9px 14px", color: "var(--store-text)", borderTop: "1px solid var(--store-border)" }}>
                {isShopee ? "Compra Externa Shopee" : isDigital ? "Entrega Digital Automática" : "Produto Físico com Rastreio"}
              </div>
            </div>
          </div>

          {/* Descrição */}
          <div style={{ marginTop: "12px" }}>
            <h3 style={{ fontSize: "16px", fontWeight: "700", color: "var(--store-text)", marginBottom: "8px" }}>
              Descrição do Produto
            </h3>
            <div
              style={{
                fontSize: "14px",
                color: "var(--store-muted)",
                lineHeight: "1.7",
                whiteSpace: "pre-line",
              }}
            >
              {product.description || product.short_description || "Sem descrição detalhada cadastrada."}
            </div>
          </div>
        </div>
      </div>

      {/* Produtos Relacionados */}
      {related.length > 0 && (
        <section className="store-section">
          <div className="store-section-header">
            <h2 className="store-section-title">Produtos Relacionados</h2>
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

"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import type { StoreProduct } from "@/lib/store/types";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { QuickViewModal } from "./QuickViewModal";
import { IconArrowUpRight, IconCheck, IconEye, IconHeart } from "./StoreIcons";
import { formatBRL, splitBRL } from "@/lib/commerce/pricing";
import { describeProductCard } from "@/lib/commerce/product-card";
import { usePaymentTerms } from "@/lib/store/pricing-context";
import { isDemoProductId } from "@/lib/store/catalog-source";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";

/** Larguras reais do card na grade (4 → 3 → 2 colunas), para o navegador baixar o tamanho certo. */
const CARD_IMAGE_SIZES = "(max-width: 780px) 50vw, (max-width: 1120px) 33vw, 300px";

export function ProductCard({ product, priority = false }: { product: StoreProduct; priority?: boolean }) {
  const { addItem } = useCart();
  const { isFavorite, toggleFavorite, trackView } = useWishlist();
  const paymentTerms = usePaymentTerms();
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    };
  }, []);

  const isDemo = isDemoProductId(product.id);
  const card = describeProductCard(product, paymentTerms, { isDemo });
  const href = `/loja/produtos/${product.slug}`;
  const imageUrl = product.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER;
  const fav = isFavorite(product.id);
  const price = splitBRL(card.priceCents);
  const titleId = `pcard-title-${product.id}`;

  const handleAdd = () => {
    if (card.cta.kind !== "add") return;
    if (!addItem(product)) return;
    setJustAdded(true);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => setJustAdded(false), 1600);
  };

  return (
    <>
      <article className={card.hoverImage ? "pcard pcard-has-alt" : "pcard"} aria-labelledby={titleId}>
        <div className="pcard-media">
          <Link href={href} tabIndex={-1} aria-hidden="true" onClick={() => trackView(product.id)} className="pcard-media-link">
            <Image
              src={imageUrl}
              alt=""
              fill
              sizes={CARD_IMAGE_SIZES}
              priority={priority}
              className="pcard-img"
            />
            {card.hoverImage && (
              <Image
                src={card.hoverImage}
                alt=""
                fill
                sizes={CARD_IMAGE_SIZES}
                loading="lazy"
                className="pcard-img pcard-img-alt"
              />
            )}
          </Link>

          {card.badges.length > 0 && (
            <ul className="pcard-badges" aria-label="Selos">
              {card.badges.map((b) => (
                <li key={b.label} className={`pcard-badge pcard-badge-${b.tone}`}>
                  {b.label}
                </li>
              ))}
            </ul>
          )}

          <div className="pcard-tools">
            <button
              type="button"
              onClick={() => toggleFavorite(product.id)}
              className={fav ? "pcard-tool is-active" : "pcard-tool"}
              aria-pressed={fav}
              aria-label={fav ? `Remover ${product.name} dos favoritos` : `Salvar ${product.name} nos favoritos`}
            >
              <IconHeart size={15} filled={fav} />
            </button>
            <button
              type="button"
              onClick={() => {
                trackView(product.id);
                setQuickViewOpen(true);
              }}
              className="pcard-tool pcard-tool-quick"
              aria-label={`Ver detalhes rápidos de ${product.name}`}
            >
              <IconEye size={15} />
            </button>
          </div>
        </div>

        <div className="pcard-body">
          <p className="pcard-category">{product.category}</p>
          <h3 className="pcard-title" id={titleId}>
            <Link href={href} onClick={() => trackView(product.id)}>
              {product.name}
            </Link>
          </h3>

          {product.review_summary && product.review_summary.count > 0 && (
            <p className="pcard-rating" aria-label={`Avaliação ${product.review_summary.average.toFixed(1)} de 5 (${product.review_summary.count})`}>
              <span className="pcard-rating-star" aria-hidden="true">★</span>
              <strong>{product.review_summary.average.toFixed(1).replace(".", ",")}</strong>
              <span className="pcard-rating-count">({product.review_summary.count})</span>
            </p>
          )}

          <div className="pcard-price" aria-label={card.accessiblePrice}>
            <div aria-hidden="true">
              {card.compareAtCents !== null && (
                <p className="pcard-compare">
                  <s>{formatBRL(card.compareAtCents)}</s>
                </p>
              )}
              <p className="pcard-now">
                {card.priceFrom && <span className="pcard-from">A partir de</span>}
                <span className="pcard-now-main">{price.main}</span>
                <span className="pcard-now-frac">{price.frac}</span>
              </p>
              {card.pixLine && <p className="pcard-pix">{card.pixLine}</p>}
              {card.installmentsLine && <p className="pcard-installments">{card.installmentsLine}</p>}
            </div>
          </div>

          <p className={`pcard-stock pcard-stock-${card.availability.state}`}>{card.availability.label}</p>

          {card.affiliateDisclosure && <p className="pcard-disclosure">{card.affiliateDisclosure}</p>}

          <div className="pcard-cta">
            {card.cta.kind === "affiliate" ? (
              safeHttpUrl(product.affiliate_url) ? (
                <a
                  href={safeHttpUrl(product.affiliate_url)!}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="pcard-btn pcard-btn-outline"
                >
                  <span>{card.cta.label}</span>
                  <IconArrowUpRight size={13} />
                  <span className="sr-only"> (abre a Shopee em nova aba)</span>
                </a>
              ) : (
                <span className="pcard-btn pcard-btn-disabled" aria-disabled="true">
                  Link indisponível
                </span>
              )
            ) : card.cta.kind === "choose" ? (
              <Link href={href} className="pcard-btn pcard-btn-outline" onClick={() => trackView(product.id)}>
                {card.cta.label}
              </Link>
            ) : card.cta.kind === "add" ? (
              <button
                type="button"
                onClick={handleAdd}
                className={justAdded ? "pcard-btn pcard-btn-solid is-added" : "pcard-btn pcard-btn-solid"}
                aria-live="polite"
              >
                {justAdded ? (
                  <>
                    <IconCheck size={13} />
                    <span>Adicionado</span>
                  </>
                ) : (
                  card.cta.label
                )}
              </button>
            ) : (
              <button type="button" disabled className="pcard-btn pcard-btn-disabled">
                {card.cta.label}
              </button>
            )}
          </div>
        </div>
      </article>

      {quickViewOpen && <QuickViewModal product={product} onClose={() => setQuickViewOpen(false)} />}
    </>
  );
}

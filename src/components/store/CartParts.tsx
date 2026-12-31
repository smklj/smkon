"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/lib/store/cart-context";
import { canQuickAdd, describeCartChange } from "@/lib/commerce/cart";
import { formatBRL, interestFreeOffer } from "@/lib/commerce/pricing";
import { usePaymentTerms } from "@/lib/store/pricing-context";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import { formatDeliveryDays } from "@/lib/commerce/shipping";

/**
 * Peças da sacola compartilhadas entre o drawer e a página `/loja/carrinho` (L3). Todas leem o
 * mesmo contexto, então o que um mostra o outro mostra igual.
 */

/** Barra de frete grátis: só com item físico e com mínimo configurado na loja. */
export function FreeShippingBar() {
  const { freeShipping, freeShippingMinCents } = useCart();
  if (!freeShipping || !freeShippingMinCents) return null;
  return (
    <div className={freeShipping.reached ? "cart-free is-reached" : "cart-free"}>
      <p className="cart-free-text">
        {freeShipping.reached ? (
          <>Frete grátis neste pedido.</>
        ) : (
          <>
            Faltam <strong>{formatBRL(freeShipping.remainingCents)}</strong> para o frete grátis
            <span className="cart-free-rule"> (pedidos a partir de {formatBRL(freeShippingMinCents)})</span>
          </>
        )}
      </p>
      <div
        className="cart-free-track"
        role="progressbar"
        aria-label="Progresso até o frete grátis"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={freeShipping.percent}
      >
        <span className="cart-free-fill" style={{ transform: `scaleX(${freeShipping.percent / 100})` }} />
      </div>
    </div>
  );
}

/**
 * Avisos da conferência com o catálogo e do cupom retirado. Fica numa região `role="status"`
 * para o leitor de tela anunciar sem roubar o foco.
 */
export function CartNotices() {
  const { check, dismissChanges, couponNotice, dismissCouponNotice, refreshCart } = useCart();
  const hasChanges = check.changes.length > 0;
  return (
    <div className="cart-notices" role="status" aria-live="polite">
      {hasChanges && (
        <div className="cart-notice">
          <div>
            <p className="cart-notice-title">Atualizamos sua sacola</p>
            <ul>
              {check.changes.map((c) => (
                <li key={`${c.kind}-${c.lineKey}`}>{describeCartChange(c)}</li>
              ))}
            </ul>
          </div>
          <button type="button" className="cart-link" onClick={dismissChanges}>
            Entendi
          </button>
        </div>
      )}
      {check.status === "unavailable" && (
        <div className="cart-notice is-muted">
          <p>Não conseguimos conferir estoque e preço agora. O checkout confere de novo antes de cobrar.</p>
          <button type="button" className="cart-link" onClick={() => refreshCart(true)}>
            Tentar de novo
          </button>
        </div>
      )}
      {couponNotice && (
        <div className="cart-notice">
          <p>{couponNotice}</p>
          <button type="button" className="cart-link" onClick={dismissCouponNotice}>
            Entendi
          </button>
        </div>
      )}
    </div>
  );
}

/** Totais da sacola. O frete só entra quando foi cotado para este pacote. */
export function CartTotalsList({
  shippingPendingLabel,
  pixSavingsCents = 0,
}: {
  shippingPendingLabel: string;
  /** Desconto adicional de Pix já aplicado no total exibido (quando Pix estiver selecionado no checkout). */
  pixSavingsCents?: number;
}) {
  const {
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents,
    itemCount,
    hasPhysical,
    shippingOption,
    coupon,
  } = useCart();
  const terms = usePaymentTerms();
  const effectivePixDiscount = Math.max(0, Math.round(pixSavingsCents));
  const finalTotalCents = Math.max(0, totalCents - effectivePixDiscount);
  const offer = effectivePixDiscount > 0 ? null : interestFreeOffer(finalTotalCents, terms);

  return (
    <dl className="cart-totals">
      <div>
        <dt>
          Subtotal <span className="cart-muted">({itemCount} {itemCount === 1 ? "item" : "itens"})</span>
        </dt>
        <dd>{formatBRL(subtotalCents)}</dd>
      </div>
      {discountCents > 0 && (
        <div className="is-discount">
          <dt>Cupom {coupon?.code}</dt>
          <dd>−{formatBRL(discountCents)}</dd>
        </div>
      )}
      {effectivePixDiscount > 0 && (
        <div className="is-discount">
          <dt>Desconto Pix ({terms.pixDiscountPercent}%)</dt>
          <dd>−{formatBRL(effectivePixDiscount)}</dd>
        </div>
      )}
      <div>
        <dt>Frete</dt>
        <dd>
          {!hasPhysical ? (
            "Sem frete (digital)"
          ) : shippingOption ? (
            <>
              {shippingCents === 0 ? "Grátis" : formatBRL(shippingCents)}
              <span className="cart-totals-sub">
                {shippingOption.serviceName} · {formatDeliveryDays(shippingOption.deliveryDays)}
              </span>
            </>
          ) : (
            <span className="cart-muted">{shippingPendingLabel}</span>
          )}
        </dd>
      </div>
      <div className="is-total">
        <dt>{hasPhysical && !shippingOption ? "Total sem frete" : "Total"}</dt>
        <dd>
          {formatBRL(finalTotalCents)}
          {offer && (
            <span className="cart-totals-sub">
              ou {offer.count}x de {formatBRL(offer.installmentCents)} sem juros
            </span>
          )}
        </dd>
      </div>
    </dl>
  );
}

/**
 * Sugestões discretas para completar a compra (mesma categoria, com estoque). Produto com
 * variação leva à página dele para escolher a opção; o resto entra na sacola com um toque.
 */
export function CartCrossSell({ onNavigate }: { onNavigate?: () => void }) {
  const { crossSell, addItem } = useCart();
  if (crossSell.length === 0) return null;
  return (
    <section className="cart-xsell" aria-labelledby="cart-xsell-title">
      <h3 id="cart-xsell-title">Para completar</h3>
      <ul>
        {crossSell.map((p) => {
          const href = `/loja/produtos/${p.slug}`;
          const quick = canQuickAdd(p);
          const priceCents = p.variant_summary ? p.variant_summary.minPriceCents : p.price_cents;
          return (
            <li key={p.id} className="cart-xsell-item">
              <Link href={href} onClick={onNavigate} className="cart-xsell-media" tabIndex={-1} aria-hidden="true">
                <Image src={p.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER} alt="" width={48} height={48} sizes="48px" />
              </Link>
              <div className="cart-xsell-body">
                <Link href={href} onClick={onNavigate} className="cart-xsell-name">
                  {p.name}
                </Link>
                <p className="cart-xsell-price">
                  {p.variant_summary && p.variant_summary.minPriceCents !== p.variant_summary.maxPriceCents ? "a partir de " : ""}
                  {formatBRL(priceCents)}
                </p>
              </div>
              {quick ? (
                <button
                  type="button"
                  className="cart-xsell-add"
                  onClick={() => addItem(p, 1, { openDrawer: true })}
                  aria-label={`Adicionar ${p.name} à sacola`}
                >
                  Adicionar
                </button>
              ) : (
                <Link href={href} onClick={onNavigate} className="cart-xsell-add" aria-label={`Escolher opção de ${p.name}`}>
                  Escolher
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

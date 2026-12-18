"use client";

import Image from "next/image";
import Link from "next/link";
import { cartLineKey, useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { lineLimitKind, lineMaxQuantity, MAX_LINE_QUANTITY } from "@/lib/commerce/cart";
import { formatBRL } from "@/lib/commerce/pricing";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import type { CartItem } from "@/lib/store/types";

type Props = {
  item: CartItem;
  /** Drawer usa a versão compacta; a página do carrinho, a larga. */
  variant?: "drawer" | "page";
  onNavigate?: () => void;
  /** Avisa quem desenha a lista que a linha foi para os favoritos (mensagem com desfazer). */
  onSavedForLater?: (item: CartItem) => void;
};

/**
 * Linha da sacola: foto, nome, opção escolhida, preço e quantidade com teto no estoque real
 * (o "+" trava no máximo e diz por quê). "Salvar para depois" leva aos favoritos e tira da
 * sacola — o item não some sem deixar rastro.
 */
export function CartLine({ item, variant = "drawer", onNavigate, onSavedForLater }: Props) {
  const { updateQuantity, removeItem } = useCart();
  const { isFavorite, toggleFavorite } = useWishlist();
  const key = cartLineKey(item);
  const max = lineMaxQuantity(item);
  const isDigital = item.fulfillmentMode === "internal_digital";
  const atMax = !isDigital && item.quantity >= max;
  const href = `/loja/produtos/${item.slug}`;
  const label = item.variantLabel ? `${item.name} (${item.variantLabel})` : item.name;
  const hintId = `cart-line-hint-${key.replace(/[^A-Za-z0-9_-]/g, "")}-${variant}`;

  const saveForLater = () => {
    if (!isFavorite(item.productId)) toggleFavorite(item.productId);
    removeItem(key);
    onSavedForLater?.(item);
  };

  return (
    <li className={`cart-line cart-line-${variant}`}>
      <Link href={href} onClick={onNavigate} className="cart-line-media" tabIndex={-1} aria-hidden="true">
        <Image
          src={item.imageUrl || PRODUCT_IMAGE_PLACEHOLDER}
          alt=""
          width={variant === "page" ? 96 : 72}
          height={variant === "page" ? 96 : 72}
          sizes={variant === "page" ? "96px" : "72px"}
          className="cart-line-img"
        />
      </Link>

      <div className="cart-line-body">
        <div className="cart-line-top">
          <div className="cart-line-name">
            <Link href={href} onClick={onNavigate}>
              {item.name}
            </Link>
            {item.variantLabel && <p className="cart-line-option">{item.variantLabel}</p>}
            <p className="cart-line-meta">
              {isDigital ? "Produto digital · acesso após o pagamento" : `${formatBRL(item.priceCents)} cada`}
            </p>
          </div>
          <p className="cart-line-total" aria-label={`Subtotal de ${label}`}>
            {formatBRL(item.priceCents * item.quantity)}
          </p>
        </div>

        <div className="cart-line-actions">
          {isDigital ? (
            <span className="cart-line-qty-fixed">1 licença</span>
          ) : (
            <div className="cart-qty" role="group" aria-label={`Quantidade de ${label}`}>
              <button
                type="button"
                onClick={() => updateQuantity(key, item.quantity - 1)}
                aria-label={item.quantity === 1 ? `Remover ${label}` : `Diminuir quantidade de ${label}`}
              >
                <span aria-hidden="true">−</span>
              </button>
              <output aria-live="polite" aria-label={`${item.quantity} na sacola`}>{item.quantity}</output>
              <button
                type="button"
                onClick={() => updateQuantity(key, item.quantity + 1)}
                disabled={atMax}
                aria-label={`Aumentar quantidade de ${label}`}
                aria-describedby={atMax ? hintId : undefined}
              >
                <span aria-hidden="true">+</span>
              </button>
            </div>
          )}
          <div className="cart-line-links">
            <button type="button" className="cart-link" onClick={saveForLater}>
              Salvar para depois
            </button>
            <button type="button" className="cart-link" onClick={() => removeItem(key)} aria-label={`Remover ${label}`}>
              Remover
            </button>
          </div>
        </div>
        {atMax && (
          <p id={hintId} className="cart-line-hint">
            {lineLimitKind(item) === "per_order"
              ? `Limite de ${MAX_LINE_QUANTITY} unidades por pedido.`
              : max === 1
                ? "Só 1 unidade disponível."
                : `Máximo disponível: ${max} unidades.`}
          </p>
        )}
      </div>
    </li>
  );
}

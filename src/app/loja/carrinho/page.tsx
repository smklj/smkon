"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cartLineKey, useCart, useCartReady } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import type { CartItem, ShippingOption } from "@/lib/store/types";
import { maskCep } from "@/lib/store/format";
import { physicalSignature } from "@/lib/commerce/cart";
import { formatBRL } from "@/lib/commerce/pricing";
import { formatDeliveryDays } from "@/lib/commerce/shipping";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { CouponBox } from "@/components/store/CouponBox";
import { CartLine } from "@/components/store/CartLine";
import { CartCrossSell, CartNotices, CartTotalsList, FreeShippingBar } from "@/components/store/CartParts";

const LAST_CEP_STORAGE_KEY = "smkon_last_cep";

type Quotes = { signature: string; options: ShippingOption[]; notice: string | null };

/** Espera máxima pela primeira conferência antes de desenhar a sacola (evita pulo de layout). */
const FIRST_CHECK_WAIT_MS = 1500;

export default function LojaCarrinhoPage() {
  const cartReady = useCartReady();
  const {
    items,
    clearCart,
    shippingOption,
    setShippingOption,
    totalCents,
    itemCount,
    hasPhysical,
    hasDigital,
    refreshCart,
    check,
  } = useCart();
  const { openWishlist } = useWishlist();
  const cepId = useId();
  const cepErrorId = useId();

  const [cep, setCep] = useState("");
  const [quotes, setQuotes] = useState<Quotes | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [saved, setSaved] = useState<CartItem | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // A sacola aparece de uma vez, já conferida (com os avisos), em vez de surgir e depois
  // empurrar as linhas para baixo quando a conferência volta. Rede lenta: desenha em 1,5 s.
  const [waitedEnough, setWaitedEnough] = useState(false);
  useEffect(() => {
    if (!cartReady) return;
    const t = window.setTimeout(() => setWaitedEnough(true), FIRST_CHECK_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [cartReady]);
  const firstCheckDone = items.length === 0 || check.status === "ok" || check.status === "unavailable";
  const ready = cartReady && (firstCheckDone || waitedEnough);

  const signature = physicalSignature(items);
  const currentQuotes = quotes && quotes.signature === signature ? quotes : null;

  // A página sempre confere a sacola com o catálogo ao abrir.
  useEffect(() => {
    if (cartReady) refreshCart();
  }, [cartReady, refreshCart]);

  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const runShippingQuote = useCallback(
    async (rawCep: string) => {
      const cleanCep = rawCep.replace(/\D/g, "");
      if (cleanCep.length !== 8) {
        setQuoteError("Digite um CEP com 8 números.");
        return;
      }
      try {
        window.localStorage.setItem(LAST_CEP_STORAGE_KEY, cleanCep);
      } catch {
        // Sem storage o CEP só não fica lembrado.
      }
      const current = itemsRef.current;
      const forSignature = physicalSignature(current);
      setQuoteLoading(true);
      setQuoteError(null);
      try {
        const res = await fetch("/api/store/shipping/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            destinationPostalCode: cleanCep,
            subtotalCents: current.reduce((acc, i) => acc + i.priceCents * i.quantity, 0),
            items: current.map((i) => ({
              productId: i.productId,
              variantId: i.variantId ?? null,
              quantity: i.quantity,
              priceCents: i.priceCents,
              weightGrams: i.weightGrams,
              dimensions: i.dimensions,
              fulfillmentMode: i.fulfillmentMode,
            })),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setQuoteError(data.error || "Não conseguimos calcular o frete para esse CEP.");
          return;
        }
        const options = (Array.isArray(data.options) ? data.options : []) as ShippingOption[];
        setQuotes({ signature: forSignature, options, notice: typeof data.notice === "string" ? data.notice : null });
        if (options.length === 0) {
          setQuoteError("Nenhuma opção de entrega para esse CEP.");
          return;
        }
        // Mantém o serviço escolhido se ele ainda existe para o pacote novo.
        setShippingOption(options.find((o) => o.serviceId === shippingOption?.serviceId) ?? options[0]);
      } catch {
        setQuoteError("Sem conexão com o serviço de frete. Tente de novo.");
      } finally {
        setQuoteLoading(false);
      }
    },
    [setShippingOption, shippingOption?.serviceId],
  );

  // CEP lembrado do aparelho.
  useEffect(() => {
    if (!ready || !hasPhysical) return;
    const t = window.setTimeout(() => {
      try {
        const savedCep = window.localStorage.getItem(LAST_CEP_STORAGE_KEY);
        if (savedCep && savedCep.replace(/\D/g, "").length === 8) setCep((prev) => prev || maskCep(savedCep));
      } catch {
        // Ignora erro de leitura
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [ready, hasPhysical]);

  // Pacote mudou (quantidade, item): a cotação anterior não vale; recalcula com o mesmo CEP.
  const hadQuotes = quotes !== null;
  useEffect(() => {
    if (!hadQuotes || !hasPhysical || quotes?.signature === signature) return;
    if (cep.replace(/\D/g, "").length !== 8) return;
    const t = window.setTimeout(() => void runShippingQuote(cep), 600);
    return () => window.clearTimeout(t);
  }, [signature, hadQuotes, hasPhysical, quotes?.signature, cep, runShippingQuote]);

  if (!ready) {
    return (
      <div className="cart-page">
        <CheckoutStepper currentStep={1} />
        <div className="cart-page-loading" aria-busy="true">
          <span className="sr-only">Carregando sua sacola…</span>
          <div className="cart-skel cart-skel-title" />
          <div className="cart-skel cart-skel-line" />
          <div className="cart-skel cart-skel-line" />
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="cart-page">
        <CheckoutStepper currentStep={1} />
        <CartNotices />
        <section className="cart-page-empty">
          <h1>Sua sacola está vazia</h1>
          <p className="cart-muted">Adicione produtos para ver o frete, o desconto do cupom e o total antes de pagar.</p>
          <div className="cart-empty-actions">
            <Link href="/loja/produtos" className="cart-btn cart-btn-primary">
              Ver produtos
            </Link>
            <button type="button" className="cart-btn" onClick={openWishlist}>
              Ver favoritos
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="cart-page">
      <CheckoutStepper currentStep={1} />

      <header className="cart-page-head">
        <h1>
          Sacola <span className="cart-muted">({itemCount} {itemCount === 1 ? "item" : "itens"})</span>
        </h1>
        <Link href="/loja/produtos" className="cart-link">
          Continuar comprando
        </Link>
      </header>

      <CartNotices />
      {saved && (
        <div className="cart-notice" role="status">
          <p>{saved.name} foi para os favoritos.</p>
          <button type="button" className="cart-link" onClick={openWishlist}>
            Ver favoritos
          </button>
        </div>
      )}

      <div className="cart-page-grid">
        <div className="cart-page-main">
          <section className="cart-panel" aria-labelledby="cart-items-title">
            <div className="cart-panel-head">
              <h2 id="cart-items-title">Itens</h2>
              {confirmClear ? (
                <span className="cart-confirm">
                  Esvaziar a sacola?
                  <button type="button" className="cart-link is-danger" onClick={() => { clearCart(); setConfirmClear(false); }}>
                    Esvaziar
                  </button>
                  <button type="button" className="cart-link" onClick={() => setConfirmClear(false)}>
                    Cancelar
                  </button>
                </span>
              ) : (
                <button type="button" className="cart-link" onClick={() => setConfirmClear(true)}>
                  Esvaziar sacola
                </button>
              )}
            </div>
            <ul className="cart-lines" aria-label="Itens da sacola">
              {items.map((item) => (
                <CartLine key={cartLineKey(item)} item={item} variant="page" onSavedForLater={setSaved} />
              ))}
            </ul>
          </section>

          <section className="cart-panel" aria-labelledby="cart-ship-title">
            <div className="cart-panel-head">
              <h2 id="cart-ship-title">Entrega</h2>
            </div>
            {!hasPhysical ? (
              <p className="cart-muted">
                Todos os itens são digitais: o acesso é liberado depois da confirmação do pagamento, sem frete.
              </p>
            ) : (
              <>
                <FreeShippingBar />
                <form
                  className="cart-cep"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runShippingQuote(cep);
                  }}
                  noValidate
                >
                  <label htmlFor={cepId}>CEP de entrega</label>
                  <div className="cart-cep-row">
                    <input
                      id={cepId}
                      type="text"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      value={cep}
                      maxLength={9}
                      aria-invalid={quoteError ? true : undefined}
                      aria-describedby={quoteError ? cepErrorId : undefined}
                      onChange={(e) => {
                        const masked = maskCep(e.target.value);
                        setCep(masked);
                        if (quoteError) setQuoteError(null);
                        if (masked.replace(/\D/g, "").length === 8) void runShippingQuote(masked);
                      }}
                    />
                    <button type="submit" disabled={quoteLoading}>
                      {quoteLoading ? "Calculando…" : "Calcular"}
                    </button>
                  </div>
                  <a
                    className="cart-cep-help"
                    href="https://buscacepinter.correios.com.br/app/endereco/index.php"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Não sei meu CEP
                  </a>
                  {quoteError && (
                    <p id={cepErrorId} className="cart-coupon-error" role="alert">
                      {quoteError}
                    </p>
                  )}
                </form>

                {currentQuotes && currentQuotes.options.length > 0 && (
                  <fieldset className="cart-quotes">
                    <legend className="sr-only">Opções de entrega</legend>
                    {currentQuotes.notice && <p className="cart-quotes-notice">{currentQuotes.notice}</p>}
                    {currentQuotes.options.map((opt) => {
                      const selected = shippingOption?.serviceId === opt.serviceId;
                      return (
                        <label key={opt.serviceId} className={selected ? "cart-quote is-selected" : "cart-quote"}>
                          <input
                            type="radio"
                            name="cart-shipping"
                            checked={selected}
                            onChange={() => setShippingOption(opt)}
                          />
                          <span className="cart-quote-body">
                            <strong>{opt.serviceName}</strong>
                            <span className="cart-muted">
                              {opt.carrierName} · {formatDeliveryDays(opt.deliveryDays)}
                              {opt.isEstimate ? " · estimativa" : ""}
                            </span>
                          </span>
                          <span className="cart-quote-price">{opt.priceCents === 0 ? "Grátis" : formatBRL(opt.priceCents)}</span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}
                {hasDigital && (
                  <p className="cart-muted cart-note">Os itens digitais não pagam frete e chegam por acesso depois do pagamento.</p>
                )}
              </>
            )}
          </section>

          <CartCrossSell />
        </div>

        <aside className="cart-panel cart-summary" aria-labelledby="cart-summary-title">
          <h2 id="cart-summary-title">Resumo</h2>
          <CouponBox />
          <CartTotalsList shippingPendingLabel="informe o CEP" />
          <Link href="/loja/checkout" className="cart-btn cart-btn-primary cart-btn-block">
            Continuar para pagamento
          </Link>
          <p className="cart-foot-note">
            Pix, cartão ou boleto na próxima etapa. Estoque e preço são conferidos de novo antes de cobrar.
          </p>
        </aside>
      </div>

      <div className="cart-mobile-bar">
        <div>
          <span className="cart-muted">{hasPhysical && !shippingOption ? "Total sem frete" : "Total"}</span>
          <strong>{formatBRL(totalCents)}</strong>
        </div>
        <Link href="/loja/checkout" className="cart-btn cart-btn-primary">
          Continuar
        </Link>
      </div>
    </div>
  );
}

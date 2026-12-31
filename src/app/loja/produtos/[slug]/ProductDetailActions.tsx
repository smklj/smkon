"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { maskCep } from "@/lib/store/format";
import { formatBRL } from "@/lib/commerce/pricing";
import { useProductVariant } from "@/components/store/ProductVariants";
import { formatDeliveryDays } from "@/lib/commerce/shipping";
import { IconCart, IconCheck, IconTruck } from "@/components/store/StoreIcons";
import type { ShippingOption, StoreProduct } from "@/lib/store/types";

const LAST_CEP_STORAGE_KEY = "smkon_last_cep";

type QuoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; options: ShippingOption[]; notice: string | null };

/**
 * Bloco de compra da PDP (venda própria): quantidade, adicionar/comprar, frete por CEP e a
 * barra fixa do mobile, que só aparece quando os botões principais saem da tela (P1-3).
 */
export function ProductDetailActions({ product, isDemo }: { product: StoreProduct; isDemo: boolean }) {
  const { stock, variant, missing, withVariants, priceCents } = useProductVariant();
  const needsChoice = missing.length > 0;
  const noVariantForSale = withVariants && (product.variants ?? []).length === 0;
  const canBuy = stock.purchasable && !isDemo && !needsChoice && !noVariantForSale;
  const [choiceHint, setChoiceHint] = useState(false);
  const isPhysical = product.fulfillment_mode === "internal_physical";

  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [cep, setCep] = useState("");
  const [quote, setQuote] = useState<QuoteState>({ status: "idle" });
  const [stickyVisible, setStickyVisible] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifyStatus, setNotifyStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const addedTimerRef = useRef<number | null>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const cepId = useId();

  const { addItem } = useCart();
  const { trackView } = useWishlist();
  const router = useRouter();

  useEffect(() => {
    // Lido depois da hidratação: o HTML do servidor nunca depende do localStorage.
    const timer = window.setTimeout(() => {
      trackView(product.id);
      if (!isPhysical) return;
      try {
        const saved = window.localStorage.getItem(LAST_CEP_STORAGE_KEY);
        if (saved && saved.replace(/\D/g, "").length === 8) setCep(maskCep(saved));
      } catch {
        // Armazenamento indisponível (aba anônima): o campo fica vazio.
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  useEffect(() => {
    const el = ctaRef.current;
    if (!el) return;
    const sync = () => setStickyVisible(el.getBoundingClientRect().bottom < 0);
    if (typeof IntersectionObserver !== "function") {
      window.addEventListener("scroll", sync, { passive: true });
      sync();
      return () => window.removeEventListener("scroll", sync);
    }
    // Estende a borda inferior da raiz em 20000px para garantir que o botão comece
    // em interseção abaixo da dobra e dispare o observer mesmo em saltos rápidos.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setStickyVisible(!entry.isIntersecting && entry.boundingClientRect.bottom < 0);
      },
      { rootMargin: "0px 0px 20000px 0px", threshold: 0 },
    );
    observer.observe(el);
    window.addEventListener("scrollend", sync, { passive: true });
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scrollend", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  const safeQty = Math.min(Math.max(1, quantity), Math.max(1, stock.maxQuantity));
  const totalCents = priceCents * safeQty;

  // Trocar de variação muda estoque e preço: volta para 1 unidade e descarta a cotação antiga.
  const variantId = variant?.id ?? null;
  const [lastVariantId, setLastVariantId] = useState(variantId);
  if (lastVariantId !== variantId) {
    setLastVariantId(variantId);
    setQuantity(1);
    setChoiceHint(false);
    setQuote((prev) => (prev.status === "done" || prev.status === "error" ? { status: "idle" } : prev));
  }

  // Frete depende da quantidade: cotação antiga sai da tela quando a quantidade muda.
  const changeQuantity = (delta: number) => {
    setQuantity((q) => Math.min(Math.max(1, stock.maxQuantity), Math.max(1, q + delta)));
    setQuote((prev) => (prev.status === "done" || prev.status === "error" ? { status: "idle" } : prev));
  };

  // Botão sem escolha completa continua clicável: avisa o que falta em vez de ficar mudo.
  const requireChoice = () => {
    if (!needsChoice) return false;
    setChoiceHint(true);
    document.querySelector<HTMLButtonElement>(".pdp-variant-option")?.closest("fieldset")?.scrollIntoView({ block: "center", behavior: "smooth" });
    return true;
  };

  const handleAddToCart = () => {
    if (requireChoice() || !canBuy) return;
    if (!addItem(product, safeQty, { variant })) return;
    setJustAdded(true);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => setJustAdded(false), 1800);
  };

  const handleBuyNow = () => {
    if (requireChoice() || !canBuy) return;
    if (!addItem(product, safeQty, { openDrawer: false, variant })) return;
    router.push("/loja/checkout");
  };

  const handleBackInStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifyEmail.trim() || notifyStatus === "loading") return;
    setNotifyStatus("loading");
    setNotifyMessage(null);
    try {
      const res = await fetch("/api/store/back-in-stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, variantId: variant?.id ?? null, email: notifyEmail.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setNotifyStatus("error");
        setNotifyMessage(data.error || "Não foi possível registrar seu aviso.");
        return;
      }
      setNotifyStatus("ok");
      setNotifyEmail("");
      setNotifyMessage(data.message || "Pronto! Avisaremos assim que voltar ao estoque.");
    } catch {
      setNotifyStatus("error");
      setNotifyMessage("Sem conexão no momento. Tente novamente.");
    }
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Fallback silencioso
    }
  };

  const handleQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) {
      setQuote({ status: "error", message: "O CEP tem 8 números. Confira e tente de novo." });
      return;
    }
    try {
      window.localStorage.setItem(LAST_CEP_STORAGE_KEY, cleanCep);
    } catch {
      // Sem armazenamento local: segue sem lembrar o CEP.
    }
    setQuote({ status: "loading" });
    try {
      const res = await fetch("/api/store/shipping/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationPostalCode: cleanCep,
          items: [
            {
              productId: product.id,
              variantId: variant?.id ?? null,
              quantity: safeQty,
              priceCents,
              weightGrams: product.weight_grams,
              dimensions: {
                height: product.height_cm || 5,
                width: product.width_cm || 15,
                length: product.length_cm || 20,
              },
              fulfillmentMode: product.fulfillment_mode,
            },
          ],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: ShippingOption[];
        notice?: string;
        error?: string;
      };
      if (!res.ok) {
        setQuote({
          status: "error",
          message:
            res.status === 429
              ? "Muitas consultas seguidas. Espere alguns segundos e tente de novo."
              : data.error || "Não conseguimos calcular o frete agora. Tente de novo em instantes.",
        });
        return;
      }
      const options = data.options ?? [];
      if (options.length === 0) {
        setQuote({ status: "error", message: "Nenhuma entrega disponível para este CEP." });
        return;
      }
      setQuote({ status: "done", options, notice: data.notice ?? null });
    } catch {
      setQuote({ status: "error", message: "Sem conexão com o cálculo de frete. Verifique a internet e tente de novo." });
    }
  };

  const buyLabel = isDemo
    ? "Produto de demonstração"
    : noVariantForSale
      ? "Indisponível"
      : needsChoice
        ? `Escolha ${missing.join(" e ").toLowerCase()}`
        : stock.state === "out"
          ? "Esgotado"
          : "Comprar agora";
  // Falta escolher: o botão fica ativo para explicar o que falta (não é compra).
  const buyEnabled = canBuy || (needsChoice && !isDemo && !noVariantForSale);

  const showSticky = stickyVisible && stock.purchasable && !noVariantForSale;
  const stickyMetaLabel = variant
    ? variant.option_values.join(" / ")
    : needsChoice
      ? "Selecione a opção"
      : safeQty > 1
        ? `${safeQty} unidades`
        : "Total";

  return (
    <>
      <div className="pdp-actions">
        {isPhysical && (
          <div className="pdp-shipping">
            <form onSubmit={handleQuote} className="pdp-shipping-form" noValidate>
              <label htmlFor={cepId} className="pdp-shipping-label">
                <IconTruck size={16} />
                <span>Frete e prazo para o seu CEP</span>
              </label>
              <div className="pdp-shipping-row">
                <input
                  id={cepId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  value={cep}
                  onChange={(e) => setCep(maskCep(e.target.value))}
                  aria-invalid={quote.status === "error" ? true : undefined}
                  className="pdp-input"
                />
                <button type="submit" disabled={quote.status === "loading"} className="pdp-btn pdp-btn-ghost">
                  {quote.status === "loading" ? "Calculando…" : "Calcular"}
                </button>
              </div>
              <a
                className="pdp-shipping-help"
                href="https://buscacepinter.correios.com.br/app/endereco/index.php"
                target="_blank"
                rel="noopener noreferrer"
              >
                Não sei meu CEP
              </a>
            </form>

            {quote.status === "error" && (
              <p className="pdp-shipping-error" role="alert">
                {quote.message}
              </p>
            )}

            {quote.status === "done" && (
              <div className="pdp-shipping-result" aria-live="polite">
                <ul>
                  {quote.options.slice(0, 4).map((q) => (
                    <li key={q.serviceId}>
                      <span>
                        <strong>{q.serviceName}</strong>
                        <span className="pdp-muted"> · chega em até {formatDeliveryDays(q.deliveryDays)}</span>
                      </span>
                      <strong className={q.priceCents === 0 ? "is-free" : undefined}>
                        {q.priceCents === 0 ? "Grátis" : formatBRL(q.priceCents)}
                      </strong>
                    </li>
                  ))}
                </ul>
                {quote.notice && <p className="pdp-shipping-notice">{quote.notice}</p>}
              </div>
            )}
          </div>
        )}

        {canBuy && stock.maxQuantity > 1 && (
          <div className="pdp-qty">
            <span id={`${cepId}-qty`}>Quantidade</span>
            <div className="pdp-qty-stepper" role="group" aria-labelledby={`${cepId}-qty`}>
              <button
                type="button"
                disabled={safeQty <= 1}
                onClick={() => changeQuantity(-1)}
                aria-label="Diminuir quantidade"
              >
                −
              </button>
              <output aria-live="polite">{safeQty}</output>
              <button
                type="button"
                disabled={safeQty >= stock.maxQuantity}
                onClick={() => changeQuantity(1)}
                aria-label="Aumentar quantidade"
              >
                +
              </button>
            </div>
          </div>
        )}

        <div ref={ctaRef} className="pdp-cta-row">
          <button type="button" disabled={!buyEnabled} onClick={handleBuyNow} className="pdp-btn pdp-btn-buy">
            {buyLabel}
          </button>
          <button
            type="button"
            disabled={!buyEnabled}
            onClick={handleAddToCart}
            className={`pdp-btn pdp-btn-cart${justAdded ? " is-added" : ""}`}
          >
            {justAdded ? <IconCheck size={16} /> : <IconCart size={16} />}
            <span>{justAdded ? "Adicionado ao carrinho" : "Adicionar ao carrinho"}</span>
          </button>
        </div>
        {choiceHint && needsChoice && (
          <p className="pdp-choice-hint" role="alert">
            Escolha {missing.join(" e ").toLowerCase()} para continuar.
          </p>
        )}
        <p className="pdp-sr-status" role="status" aria-live="polite">
          {justAdded ? `${product.name} adicionado ao carrinho.` : ""}
        </p>

        {stock.state === "out" && !isDemo && (
          <form onSubmit={handleBackInStock} className="pdp-notify-box" noValidate>
            <strong>Avise-me quando chegar</strong>
            <p className="pdp-muted">Deixe seu e-mail para ser avisado assim que este item voltar ao estoque.</p>
            <div className="pdp-notify-row">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={notifyEmail}
                onChange={(e) => setNotifyEmail(e.target.value)}
                placeholder="seu@email.com"
                className="pdp-input"
                required
              />
              <button type="submit" disabled={notifyStatus === "loading"} className="pdp-btn pdp-btn-ghost">
                {notifyStatus === "loading" ? "Salvando…" : "Avise-me"}
              </button>
            </div>
            {notifyMessage && (
              <p className={`store-v3-notice${notifyStatus === "error" ? " is-error" : " is-ok"}`} role={notifyStatus === "error" ? "alert" : "status"}>
                {notifyMessage}
              </p>
            )}
          </form>
        )}

        <div className="pdp-share-bar">
          <button type="button" onClick={() => void handleCopyShare()} className="pdp-share-link">
            {copiedLink ? "Link copiado!" : "Copiar link"}
          </button>
          <span aria-hidden="true">·</span>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`Olha este produto na SMKON: ${product.name} — ${typeof window !== "undefined" ? window.location.href : `/loja/produtos/${product.slug}`}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="pdp-share-link"
          >
            Compartilhar no WhatsApp
          </a>
          <span aria-hidden="true">·</span>
          <Link href={`/loja/suporte?assunto=${encodeURIComponent(`Dúvida sobre ${product.name}`)}`} className="pdp-share-link">
            Tirar dúvida
          </Link>
        </div>
      </div>

      <div className={`pdp-sticky${showSticky ? " is-visible" : ""}`} aria-hidden={!showSticky}>
        <div className="pdp-sticky-price">
          <span>{stickyMetaLabel}</span>
          <strong>{formatBRL(totalCents)}</strong>
        </div>
        <button
          type="button"
          disabled={!buyEnabled}
          onClick={handleBuyNow}
          className="pdp-btn pdp-btn-buy"
          tabIndex={showSticky ? 0 : -1}
        >
          {buyLabel === "Comprar agora" ? "Comprar" : buyLabel}
        </button>
      </div>
    </>
  );
}

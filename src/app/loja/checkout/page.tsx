"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { cartLineKey, useCart, useCartReady } from "@/lib/store/cart-context";
import type { ShippingOption, StorePaymentMethod } from "@/lib/store/types";
import { maskCep, maskCnpj, maskCpf, maskPhoneBr } from "@/lib/store/format";
import { physicalSignature } from "@/lib/commerce/cart";
import { formatBRL, interestFreeOffer, pixPriceCents } from "@/lib/commerce/pricing";
import { formatDeliveryDays } from "@/lib/commerce/shipping";
import {
  BRAZIL_UFS,
  firstInvalidField,
  parseCepApiResponse,
  suggestEmailDomain,
  validateCheckoutField,
  validateCheckoutForm,
  type CheckoutErrors,
  type CheckoutField as FieldName,
  type CheckoutFormValues,
} from "@/lib/commerce/checkout-form";
import type { CheckoutReadiness } from "@/lib/store/checkout-readiness";
import { usePaymentTerms } from "@/lib/store/pricing-context";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { CheckoutField } from "@/components/store/CheckoutField";
import { CouponBox } from "@/components/store/CouponBox";
import { CartTotalsList } from "@/components/store/CartParts";
import { orderAttributionPayload, trackFunnelEvent } from "@/lib/analytics/browser";

const LAST_CEP_STORAGE_KEY = "smkon_last_cep";

const FIELD_IDS: Record<FieldName, string> = {
  name: "chk-name",
  email: "chk-email",
  document: "chk-cpf",
  phone: "chk-phone",
  postalCode: "chk-cep",
  street: "chk-street",
  number: "chk-number",
  neighborhood: "chk-neighborhood",
  city: "chk-city",
  state: "chk-state",
  shipping: "chk-shipping",
};

const FIELD_LABELS: Record<FieldName, string> = {
  name: "Nome completo",
  email: "E-mail",
  document: "CPF",
  phone: "Celular",
  postalCode: "CEP",
  street: "Rua",
  number: "Número",
  neighborhood: "Bairro",
  city: "Cidade",
  state: "UF",
  shipping: "Entrega",
};

const EMPTY_VALUES: CheckoutFormValues = {
  name: "",
  email: "",
  document: "",
  documentType: "CPF",
  phone: "",
  notes: "",
  postalCode: "",
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
};

type Quotes = { signature: string; options: ShippingOption[]; notice: string | null };
type SubmitError = { message: string; code?: string; validation?: boolean };

export default function LojaCheckoutPage() {
  const router = useRouter();
  const cartReady = useCartReady();
  const {
    items,
    coupon,
    setCoupon,
    shippingOption,
    setShippingOption,
    totalCents,
    itemCount,
    hasPhysical,
    hasDigital,
    clearCart,
    couponMissingCents,
    refreshCart,
  } = useCart();
  const [paymentMethod, setPaymentMethod] = useState<StorePaymentMethod>("pix");
  const terms = usePaymentTerms();
  const interestFree = interestFreeOffer(totalCents, terms);
  const itemsAfterCouponCents = Math.max(0, totalCents - (hasPhysical && shippingOption ? shippingOption.priceCents : 0));
  const pixDiscountedItems = pixPriceCents(itemsAfterCouponCents, terms);
  const pixSavingsCents = pixDiscountedItems !== null ? Math.max(0, itemsAfterCouponCents - pixDiscountedItems) : 0;
  const activePixSavingsCents = paymentMethod === "pix" ? pixSavingsCents : 0;
  const effectiveDisplayTotalCents =
    activePixSavingsCents > 0 ? Math.max(0, totalCents - activePixSavingsCents) : totalCents;
  const hasDemoItems = items.some((i) => i.productId.startsWith("demo-"));

  const [values, setValues] = useState<CheckoutFormValues>(EMPTY_VALUES);
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<CheckoutErrors>({});
  const [showSummary, setShowSummary] = useState(false);

  const [cepState, setCepState] = useState<"idle" | "loading" | "found" | "not_found" | "offline">("idle");
  const [quotes, setQuotes] = useState<Quotes | null>(null);
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [readiness, setReadiness] = useState<CheckoutReadiness | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const numberRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const lastCapturedEmailRef = useRef<string>("");
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const signature = physicalSignature(items);
  const currentQuotes = quotes && quotes.signature === signature ? quotes : null;
  const ctx = { hasPhysical, hasShippingOption: Boolean(shippingOption) };

  // Conferência da sacola com o catálogo ao abrir (preço e estoque de agora).
  useEffect(() => {
    if (cartReady) refreshCart();
  }, [cartReady, refreshCart]);

  // begin_checkout uma vez por abertura da página, com a sacola que chegou (L5).
  const beganCheckoutRef = useRef(false);
  useEffect(() => {
    if (!cartReady || beganCheckoutRef.current || itemsRef.current.length === 0) return;
    beganCheckoutRef.current = true;
    trackFunnelEvent(
      "begin_checkout",
      itemsRef.current.map((i) => ({ product_id: i.productId, variant_id: i.variantId ?? null, quantity: i.quantity })),
    );
  }, [cartReady]);

  // O que este ambiente consegue cobrar de verdade.
  useEffect(() => {
    let alive = true;
    fetch("/api/store/checkout", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: CheckoutReadiness | null) => {
        if (alive && data && typeof data === "object" && "payment" in data) setReadiness(data);
      })
      .catch(() => {
        // Sem resposta: o servidor confere de novo no envio.
      });
    return () => {
      alive = false;
    };
  }, []);

  const errorFor = (field: FieldName): string | null => {
    if (serverErrors[field]) return serverErrors[field] ?? null;
    if (!touched[field]) return null;
    return validateCheckoutField(field, values, ctx);
  };

  const setField = (field: keyof CheckoutFormValues, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (serverErrors[field as FieldName]) {
      setServerErrors((prev) => {
        const next = { ...prev };
        delete next[field as FieldName];
        return next;
      });
    }
  };
  const touch = (field: FieldName) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const shippingOptionRef = useRef(shippingOption);
  useEffect(() => {
    shippingOptionRef.current = shippingOption;
  }, [shippingOption]);

  const runQuote = useCallback(
    async (cleanCep: string) => {
      const current = itemsRef.current;
      if (!current.some((i) => i.fulfillmentMode === "internal_physical")) return;
      const forSignature = physicalSignature(current);
      setQuotesLoading(true);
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
          setShippingOption(null);
          return;
        }
        setShippingOption(prevPick(options, shippingOptionRef.current) ?? options[0]);
      } catch {
        setQuoteError("Sem conexão com o serviço de frete. Tente de novo.");
      } finally {
        setQuotesLoading(false);
      }
    },
    [setShippingOption],
  );

  const lookupCep = useCallback(
    async (rawCep: string) => {
      const cleanCep = rawCep.replace(/\D/g, "");
      if (cleanCep.length !== 8) return;
      try {
        window.localStorage.setItem(LAST_CEP_STORAGE_KEY, cleanCep);
      } catch {
        // Sem storage o CEP só não fica lembrado.
      }
      setCepState("loading");
      void runQuote(cleanCep);
      try {
        // Pela nossa API: a CSP da loja não libera o ViaCEP no navegador.
        const res = await fetch(`/api/store/cep/${cleanCep}`);
        if (res.status === 404 || res.status === 400) {
          setCepState("not_found");
          return;
        }
        const parsed = parseCepApiResponse(res.ok ? await res.json().catch(() => null) : null);
        if (!parsed) {
          setCepState("offline");
          return;
        }
        setValues((prev) => ({
          ...prev,
          street: parsed.street || prev.street,
          neighborhood: parsed.neighborhood || prev.neighborhood,
          city: parsed.city,
          state: parsed.state,
        }));
        setCepState("found");
        // Endereço preenchido: o próximo passo é o número.
        window.setTimeout(() => numberRef.current?.focus(), 0);
      } catch {
        setCepState("offline");
      }
    },
    [runQuote],
  );

  // CEP lembrado do aparelho (o mesmo da sacola).
  useEffect(() => {
    if (!cartReady || !hasPhysical) return;
    const t = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(LAST_CEP_STORAGE_KEY);
        if (saved && saved.replace(/\D/g, "").length === 8) {
          setValues((prev) => (prev.postalCode ? prev : { ...prev, postalCode: maskCep(saved) }));
          void lookupCep(saved);
        }
      } catch {
        // Ignora erro de leitura
      }
    }, 0);
    return () => window.clearTimeout(t);
    // Só na abertura: depois, quem manda é o campo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartReady, hasPhysical]);

  // Pacote mudou depois da cotação: recalcula com o mesmo CEP.
  const hadQuotes = quotes !== null;
  useEffect(() => {
    if (!hadQuotes || !hasPhysical || quotes?.signature === signature) return;
    const clean = String(values.postalCode ?? "").replace(/\D/g, "");
    if (clean.length !== 8) return;
    const t = window.setTimeout(() => void runQuote(clean), 600);
    return () => window.clearTimeout(t);
  }, [signature, hadQuotes, hasPhysical, quotes?.signature, values.postalCode, runQuote]);

  const paymentBlocked = readiness !== null && !readiness.payment.ready;
  const shippingBlocked = readiness !== null && readiness.payment.ready && hasPhysical && !readiness.shipping.live;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);

    const errors = validateCheckoutForm(values, ctx);
    const first = firstInvalidField(errors);
    if (first) {
      setTouched(Object.fromEntries(Object.keys(errors).map((k) => [k, true])));
      setSubmitError({ message: errorSummary(errors), validation: true });
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    if (hasDemoItems || paymentBlocked || shippingBlocked) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity })),
          customer: {
            name: values.name,
            email: values.email,
            document: values.document,
            documentType: values.documentType || "CPF",
            phone: values.phone,
          },
          notes: values.notes?.trim() || undefined,
          shippingAddress: hasPhysical
            ? {
                postalCode: values.postalCode,
                street: values.street,
                number: values.number,
                complement: values.complement,
                neighborhood: values.neighborhood,
                city: values.city,
                state: values.state,
              }
            : undefined,
          shippingOption: hasPhysical ? shippingOption : undefined,
          // Cupom abaixo do mínimo fica guardado na sacola, mas não vai ao pedido (L3).
          couponCode: couponMissingCents === 0 ? coupon?.code : undefined,
          paymentMethod,
          // UTMs da visita até o pedido (sem medição permitida, vai só o "não").
          attribution: orderAttributionPayload(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.fieldErrors && typeof data.fieldErrors === "object") {
          const fe = data.fieldErrors as CheckoutErrors;
          setServerErrors(fe);
          const firstServer = firstInvalidField(fe);
          if (firstServer) document.getElementById(FIELD_IDS[firstServer])?.focus();
        }
        if (data.code === "payment_not_configured") {
          setReadiness((prev) => (prev ? { ...prev, payment: { ready: false } } : prev));
        }
        if (data.code === "shipping_not_configured") {
          setReadiness((prev) => (prev ? { ...prev, shipping: { live: false } } : prev));
        }
        if (data.code === "insufficient_stock" || data.code === "variant_unavailable" || data.code === "item_not_found") {
          refreshCart(true);
        }
        setSubmitError({ message: data.error || "Não foi possível criar o pedido. Tente de novo.", code: data.code });
        submittingRef.current = false;
        setSubmitting(false);
        return;
      }

      clearCart();
      if (
        (paymentMethod === "credit_card" || paymentMethod === "boleto") &&
        typeof data.checkoutUrl === "string" &&
        /^https:\/\//.test(data.checkoutUrl) &&
        !data.checkoutUrl.includes(`/loja/pedido/${data.orderCode}`)
      ) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      router.push(`/loja/pedido/${data.orderCode}`);
    } catch {
      setSubmitError({ message: "Sem conexão. Seus dados continuam aqui; tente de novo." });
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!cartReady) {
    return (
      <div className="cart-page chk-page">
        <CheckoutStepper currentStep={2} />
        <div className="cart-page-loading" aria-busy="true">
          <span className="sr-only">Preparando o checkout…</span>
          <div className="cart-skel cart-skel-title" />
          <div className="cart-skel cart-skel-line" />
          <div className="cart-skel cart-skel-line" />
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="cart-page chk-page">
        <CheckoutStepper currentStep={2} />
        <section className="cart-page-empty">
          <h1>Sua sacola está vazia</h1>
          <p className="cart-muted">Adicione produtos antes de ir para o pagamento.</p>
          <div className="cart-empty-actions">
            <Link href="/loja/produtos" className="cart-btn cart-btn-primary">
              Ver produtos
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // O resumo de campos com erro acompanha o formulário: some quando tudo foi corrigido.
  const liveErrors = submitError?.validation ? validateCheckoutForm(values, ctx) : null;
  const shownError: SubmitError | null = submitError?.validation
    ? firstInvalidField(liveErrors ?? {})
      ? { ...submitError, message: errorSummary(liveErrors ?? {}) }
      : null
    : submitError;

  const emailSuggestion = touched.email && !errorFor("email") ? suggestEmailDomain(values.email) : null;
  const submitLabel = submitting
    ? "Criando pedido…"
    : paymentMethod === "pix"
      ? "Gerar Pix"
      : paymentMethod === "credit_card"
        ? "Continuar para o cartão"
        : "Gerar boleto";
  const submitDisabled = submitting || hasDemoItems || paymentBlocked || shippingBlocked;

  return (
    <div className="cart-page chk-page">
      <CheckoutStepper currentStep={2} />

      <header className="cart-page-head">
        <h1>Finalizar compra</h1>
        <Link href="/loja/carrinho" className="cart-link">
          Voltar à sacola
        </Link>
      </header>

      {hasDemoItems && (
        <div className="cart-notice" role="note">
          <p>
            A sacola tem itens do catálogo de demonstração, que não viram pedido. Troque por produtos cadastrados no
            painel para comprar.
          </p>
        </div>
      )}

      {/* Celular: total e itens no topo, recolhidos (o resumo completo fica no fim, junto do botão). */}
      <div className="chk-mobile-summary">
        <button
          type="button"
          className="chk-mobile-summary-toggle"
          aria-expanded={showSummary}
          aria-controls="chk-mobile-items"
          onClick={() => setShowSummary((v) => !v)}
        >
          <span>
            {showSummary ? "Ocultar" : "Ver"} {itemCount} {itemCount === 1 ? "item" : "itens"}
          </span>
          <strong>{formatBRL(effectiveDisplayTotalCents)}</strong>
        </button>
        {showSummary && (
          <div id="chk-mobile-items">
            <OrderItems />
            <CartTotalsList shippingPendingLabel="Informe o CEP" pixSavingsCents={activePixSavingsCents} />
          </div>
        )}
      </div>

      <form className="cart-page-grid chk-grid" onSubmit={handleSubmit} noValidate>
        <div className="cart-page-main">
          <section className="cart-panel chk-section" aria-labelledby="chk-buyer-title">
            <h2 id="chk-buyer-title" className="chk-section-title">
              <span className="chk-step" aria-hidden="true">1</span> Seus dados
            </h2>
            <div className="chk-fields chk-fields-2">
              <CheckoutField
                id={FIELD_IDS.name}
                label="Nome completo"
                autoComplete="name"
                value={values.name}
                onChange={(e) => setField("name", e.target.value)}
                onBlur={() => touch("name")}
                error={errorFor("name")}
                className="chk-span-2"
              />
              <CheckoutField
                id={FIELD_IDS.email}
                label="E-mail"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={values.email}
                onChange={(e) => setField("email", e.target.value)}
                onBlur={() => {
                  touch("email");
                  const clean = values.email.trim().toLowerCase();
                  if (clean && clean !== lastCapturedEmailRef.current && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && !hasDemoItems) {
                    lastCapturedEmailRef.current = clean;
                    void fetch("/api/store/abandoned-cart", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        email: clean,
                        name: values.name,
                        phone: values.phone,
                        items: items.map((i) => ({ productId: i.productId, name: i.name, quantity: i.quantity, priceCents: i.priceCents })),
                      }),
                    }).catch(() => undefined);
                  }
                }}
                error={errorFor("email")}
                hint={
                  emailSuggestion ? (
                    <>
                      Você quis dizer{" "}
                      <button type="button" className="cart-link" onClick={() => setField("email", emailSuggestion)}>
                        {emailSuggestion}
                      </button>
                      ?
                    </>
                  ) : (
                    "A confirmação do pedido vai para este e-mail."
                  )
                }
              />
              <CheckoutField
                id={FIELD_IDS.phone}
                label="Celular com DDD"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="(11) 91234-5678"
                value={values.phone}
                onChange={(e) => setField("phone", maskPhoneBr(e.target.value))}
                onBlur={() => touch("phone")}
                error={errorFor("phone")}
              />
              <div className="chk-field">
                <div className="chk-doc-toggle" role="group" aria-label="Tipo de documento">
                  <button
                    type="button"
                    className={`chk-doc-pill${(values.documentType || "CPF") === "CPF" ? " is-active" : ""}`}
                    onClick={() => {
                      setValues((prev) => ({ ...prev, documentType: "CPF", document: maskCpf(prev.document) }));
                    }}
                  >
                    Pessoa Física (CPF)
                  </button>
                  <button
                    type="button"
                    className={`chk-doc-pill${values.documentType === "CNPJ" ? " is-active" : ""}`}
                    onClick={() => {
                      setValues((prev) => ({ ...prev, documentType: "CNPJ", document: maskCnpj(prev.document) }));
                    }}
                  >
                    Empresa (CNPJ)
                  </button>
                </div>
                <CheckoutField
                  id={FIELD_IDS.document}
                  label={values.documentType === "CNPJ" ? "CNPJ" : "CPF"}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={values.documentType === "CNPJ" ? "00.000.000/0000-00" : "000.000.000-00"}
                  value={values.document}
                  onChange={(e) =>
                    setField("document", values.documentType === "CNPJ" ? maskCnpj(e.target.value) : maskCpf(e.target.value))
                  }
                  onBlur={() => touch("document")}
                  error={errorFor("document")}
                  hint="Salvo no pedido para o Mercado Pago e emissão da nota fiscal."
                />
              </div>
              <CheckoutField
                id="chk-notes"
                label="Observação de entrega"
                optional
                placeholder="Ex.: deixar na portaria, embrulhar para presente"
                value={values.notes ?? ""}
                onChange={(e) => setField("notes", e.target.value)}
                className="chk-span-2"
              />
            </div>
          </section>

          <section className="cart-panel chk-section" aria-labelledby="chk-delivery-title">
            <h2 id="chk-delivery-title" className="chk-section-title">
              <span className="chk-step" aria-hidden="true">2</span> Entrega
            </h2>

            {hasPhysical && (
              <>
                <div className="chk-fields chk-fields-cep">
                  <CheckoutField
                    id={FIELD_IDS.postalCode}
                    label="CEP"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    placeholder="00000-000"
                    value={values.postalCode}
                    onChange={(e) => {
                      const masked = maskCep(e.target.value);
                      setField("postalCode", masked);
                      if (masked.replace(/\D/g, "").length === 8) void lookupCep(masked);
                    }}
                    onBlur={() => touch("postalCode")}
                    error={errorFor("postalCode")}
                    hint={
                      cepState === "loading"
                        ? "Buscando endereço…"
                        : cepState === "not_found"
                          ? "Não achamos esse CEP. Preencha o endereço abaixo."
                          : cepState === "offline"
                            ? "Não conseguimos buscar o endereço agora. Preencha abaixo."
                            : (
                              <a
                                href="https://buscacepinter.correios.com.br/app/endereco/index.php"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="cart-cep-help"
                              >
                                Não sei meu CEP
                              </a>
                            )
                    }
                  />
                </div>

                <div className="chk-fields chk-fields-address">
                  <CheckoutField
                    id={FIELD_IDS.street}
                    label="Rua ou avenida"
                    autoComplete="address-line1"
                    value={values.street}
                    onChange={(e) => setField("street", e.target.value)}
                    onBlur={() => touch("street")}
                    error={errorFor("street")}
                    className="chk-span-full"
                  />
                  <CheckoutField
                    id={FIELD_IDS.number}
                    label="Número"
                    inputMode="text"
                    autoComplete="off"
                    ref={numberRef}
                    value={values.number}
                    onChange={(e) => setField("number", e.target.value)}
                    onBlur={() => touch("number")}
                    error={errorFor("number")}
                  />
                  <CheckoutField
                    id="chk-complement"
                    label="Complemento"
                    optional
                    autoComplete="address-line2"
                    placeholder="Apto, bloco"
                    value={values.complement}
                    onChange={(e) => setField("complement", e.target.value)}
                  />
                  <CheckoutField
                    id={FIELD_IDS.neighborhood}
                    label="Bairro"
                    autoComplete="address-level3"
                    value={values.neighborhood}
                    onChange={(e) => setField("neighborhood", e.target.value)}
                    onBlur={() => touch("neighborhood")}
                    error={errorFor("neighborhood")}
                    className="chk-span-2"
                  />
                  <CheckoutField
                    id={FIELD_IDS.city}
                    label="Cidade"
                    autoComplete="address-level2"
                    value={values.city}
                    onChange={(e) => setField("city", e.target.value)}
                    onBlur={() => touch("city")}
                    error={errorFor("city")}
                  />
                  <CheckoutField id={FIELD_IDS.state} label="UF" error={errorFor("state")}>
                    <select
                      id={FIELD_IDS.state}
                      className="chk-input chk-select"
                      autoComplete="address-level1"
                      value={values.state}
                      onChange={(e) => setField("state", e.target.value)}
                      onBlur={() => touch("state")}
                      aria-invalid={errorFor("state") ? true : undefined}
                      aria-describedby={errorFor("state") ? `${FIELD_IDS.state}-error` : undefined}
                    >
                      <option value="">—</option>
                      {BRAZIL_UFS.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                    </select>
                  </CheckoutField>
                </div>

                <fieldset className="cart-quotes chk-quotes" id={FIELD_IDS.shipping} tabIndex={-1} aria-describedby={errorFor("shipping") ? `${FIELD_IDS.shipping}-error` : undefined}>
                  <legend className="chk-label">Como receber</legend>
                  {currentQuotes?.notice && <p className="cart-quotes-notice">{currentQuotes.notice}</p>}
                  {quotesLoading && <p className="chk-hint">Calculando o frete…</p>}
                  {quoteError && !quotesLoading && <p className="chk-error">{quoteError}</p>}
                  {currentQuotes && currentQuotes.options.length > 0 ? (
                    currentQuotes.options.map((opt) => {
                      const selected = shippingOption?.serviceId === opt.serviceId;
                      return (
                        <label key={opt.serviceId} className={`cart-quote${selected ? " is-selected" : ""}`}>
                          <input
                            type="radio"
                            name="chk-shipping"
                            checked={selected}
                            onChange={() => {
                              setShippingOption(opt);
                              touch("shipping");
                            }}
                          />
                          <span className="cart-quote-body">
                            <strong>{opt.serviceName}</strong>
                            <span className="cart-muted">
                              {opt.carrierName} · {formatDeliveryDays(opt.deliveryDays)}
                            </span>
                          </span>
                          <span className="cart-quote-price">{opt.priceCents === 0 ? "Grátis" : formatBRL(opt.priceCents)}</span>
                        </label>
                      );
                    })
                  ) : !quotesLoading && !quoteError ? (
                    <p className="chk-hint">Digite o CEP para ver as opções e prazos.</p>
                  ) : null}
                  {errorFor("shipping") && (
                    <p id={`${FIELD_IDS.shipping}-error`} className="chk-error">
                      {errorFor("shipping")}
                    </p>
                  )}
                </fieldset>
              </>
            )}

            {shippingBlocked && (
              <div className="chk-blocked" role="status">
                <strong>Frete aguardando configuração</strong>
                <p>
                  A loja ainda não ligou a transportadora, e os valores acima são só estimativa. Por isso produtos
                  físicos não podem ser comprados agora. Nenhum pedido é criado e nada é cobrado.
                </p>
              </div>
            )}

            {hasDigital && (
              <p className={`chk-digital-note${hasPhysical ? " has-physical" : ""}`}>
                <strong>Produto digital:</strong> o download libera na página do pedido assim que o pagamento for
                confirmado
                {readiness?.email.ready ? ", e os links também chegam no seu e-mail." : "."} Cada link vale 30 dias e
                abre até 10 vezes.
              </p>
            )}
          </section>

          <section className="cart-panel chk-section" aria-labelledby="chk-pay-title">
            <h2 id="chk-pay-title" className="chk-section-title">
              <span className="chk-step" aria-hidden="true">3</span> Pagamento
            </h2>

            {paymentBlocked && (
              <div className="chk-blocked" role="status">
                <strong>Pagamentos aguardando configuração</strong>
                <p>
                  A loja ainda não ligou o Mercado Pago neste ambiente, então não é possível finalizar a compra agora.
                  Nenhum pedido é criado e nada é cobrado.
                </p>
              </div>
            )}

            <fieldset className="chk-pay" disabled={paymentBlocked}>
              <legend className="sr-only">Forma de pagamento</legend>
              <PayOption
                value="pix"
                current={paymentMethod}
                onSelect={setPaymentMethod}
                title={
                  terms.pixDiscountPercent && pixSavingsCents > 0
                    ? `Pix (${terms.pixDiscountPercent}% de desconto — economize ${formatBRL(pixSavingsCents)})`
                    : "Pix"
                }
                detail={
                  terms.pixDiscountPercent && pixSavingsCents > 0
                    ? `Total no Pix: ${formatBRL(effectiveDisplayTotalCents)}. QR Code e copia e cola com aprovação em instantes.`
                    : "QR Code e copia e cola na próxima tela. Aprovação em instantes."
                }
              />
              <PayOption
                value="credit_card"
                current={paymentMethod}
                onSelect={setPaymentMethod}
                title="Cartão de crédito"
                detail={
                  interestFree
                    ? `Até ${interestFree.count}x de ${formatBRL(interestFree.installmentCents)} sem juros. Você escolhe as parcelas no Mercado Pago.`
                    : "Você escolhe o cartão e as parcelas no Mercado Pago."
                }
                brands={["Visa", "Mastercard", "Elo", "Hipercard", "Amex"]}
              />
              <PayOption
                value="boleto"
                current={paymentMethod}
                onSelect={setPaymentMethod}
                title="Boleto"
                detail="Gerado no Mercado Pago. Compensa em até 2 dias úteis; o pedido segue depois disso."
              />
            </fieldset>
          </section>
        </div>

        <aside className="cart-summary chk-summary" aria-labelledby="chk-summary-title">
          <div className="cart-panel">
            <h2 id="chk-summary-title">Resumo</h2>
            <div className="chk-summary-items">
              <OrderItems />
            </div>
            <div className="chk-summary-coupon">
              <CouponBox />
            </div>
            <CartTotalsList shippingPendingLabel="Informe o CEP" pixSavingsCents={activePixSavingsCents} />

            {shownError && (
              <div className="chk-submit-error" role="alert">
                <p>{shownError.message}</p>
                {shownError.code === "coupon_invalid" && coupon && (
                  <button
                    type="button"
                    className="cart-link"
                    onClick={() => {
                      setCoupon(null);
                      setSubmitError(null);
                    }}
                  >
                    Remover cupom e continuar
                  </button>
                )}
                {(shownError.code === "insufficient_stock" || shownError.code === "variant_unavailable") && (
                  <Link href="/loja/carrinho" className="cart-link">
                    Ajustar na sacola
                  </Link>
                )}
              </div>
            )}

            <button type="submit" className="cart-btn cart-btn-primary cart-btn-block chk-submit" disabled={submitDisabled}>
              {submitLabel}
            </button>
            <p className="cart-foot-note">
              {paymentMethod === "pix"
                ? "O pedido é criado e o estoque separado quando o Pix é gerado."
                : "Você conclui o pagamento no ambiente do Mercado Pago e volta para acompanhar o pedido."}{" "}
              Ao continuar, você concorda com os{" "}
              <Link href="/loja/termos" className="cart-link">
                termos
              </Link>{" "}
              e a{" "}
              <Link href="/loja/trocas" className="cart-link">
                política de trocas
              </Link>
              .
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}

/** Mantém o serviço escolhido se ele continua disponível para o pacote novo. */
function prevPick(options: ShippingOption[], current: ShippingOption | null): ShippingOption | null {
  if (!current) return null;
  return options.find((o) => o.serviceId === current.serviceId) ?? null;
}

function errorSummary(errors: CheckoutErrors): string {
  const fields = Object.keys(errors) as FieldName[];
  if (fields.length === 1) return `Confira o campo ${FIELD_LABELS[fields[0]]}.`;
  return `Confira ${fields.length} campos: ${fields.map((f) => FIELD_LABELS[f]).join(", ")}.`;
}

function PayOption({
  value,
  current,
  onSelect,
  title,
  detail,
  brands,
}: {
  value: StorePaymentMethod;
  current: StorePaymentMethod;
  onSelect: (v: StorePaymentMethod) => void;
  title: string;
  detail: string;
  brands?: string[];
}) {
  const selected = current === value;
  return (
    <label className={`chk-pay-option${selected ? " is-selected" : ""}`}>
      <input type="radio" name="chk-payment" value={value} checked={selected} onChange={() => onSelect(value)} />
      <span className="chk-pay-body">
        <strong>{title}</strong>
        <span>{detail}</span>
        {brands && brands.length > 0 && (
          <span className="chk-card-brands" aria-label="Bandeiras aceitas">
            {brands.map((brand) => (
              <span key={brand} className="chk-brand-chip">
                {brand}
              </span>
            ))}
          </span>
        )}
      </span>
    </label>
  );
}

function OrderItems() {
  const { items } = useCart();
  return (
    <ul className="chk-items">
      {items.map((item) => (
        <li key={cartLineKey(item)} className="chk-item">
          <span className="chk-item-media">
            <Image
              src={item.imageUrl || PRODUCT_IMAGE_PLACEHOLDER}
              alt=""
              width={48}
              height={48}
              sizes="48px"
            />
            <span className="chk-item-qty" aria-label={`${item.quantity} unidade(s)`}>
              {item.quantity}
            </span>
          </span>
          <span className="chk-item-body">
            <span className="chk-item-name">{item.name}</span>
            <span className="chk-item-meta">
              {item.variantLabel ? `${item.variantLabel} · ` : ""}
              {item.fulfillmentMode === "internal_digital" ? "Digital" : "Físico"}
            </span>
          </span>
          <span className="chk-item-price">{formatBRL(item.priceCents * item.quantity)}</span>
        </li>
      ))}
    </ul>
  );
}

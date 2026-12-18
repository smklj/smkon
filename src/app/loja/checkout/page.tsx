"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { cartLineKey, useCart, useCartReady } from "@/lib/store/cart-context";
import type { ShippingOption, StorePaymentMethod } from "@/lib/store/types";
import {
  formatMoney,
  maskCep,
  maskCpf,
  maskPhoneBr,
} from "@/lib/store/format";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { interestFreeOffer } from "@/lib/commerce/pricing";
import { usePaymentTerms } from "@/lib/store/pricing-context";
import { CouponBox } from "@/components/store/CouponBox";
import {
  IconBag,
  IconBarcode,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconCreditCard,
  IconLock,
  IconPackage,
  IconQrCode,
  IconShield,
  IconTruck,
  IconZap,
} from "@/components/store/StoreIcons";

export default function LojaCheckoutPage() {
  const router = useRouter();
  const {
    items,
    coupon,
    shippingOption,
    setShippingOption,
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents,
    clearCart,
    couponMissingCents,
  } = useCart();
  const cartReady = useCartReady();

  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const hasDigital = items.some((i) => i.fulfillmentMode === "internal_digital");
  const hasDemoItems = items.some((i) => i.productId.startsWith("demo-"));

  // Dados do comprador
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [document, setDocument] = useState("");
  const [phone, setPhone] = useState("");

  // Endereço de entrega
  const [postalCode, setPostalCode] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [stateUf, setStateUf] = useState("");
  const [cepLoading, setCepLoading] = useState(false);
  const [cepNotice, setCepNotice] = useState<string | null>(null);

  // Cotações de frete
  const [shippingQuotes, setShippingQuotes] = useState<ShippingOption[]>([]);
  const [shippingNotice, setShippingNotice] = useState<string | null>(null);
  const [quotesLoading, setQuotesLoading] = useState(false);

  // Pagamento
  const [paymentMethod, setPaymentMethod] = useState<StorePaymentMethod>("pix");
  const [paymentStepActive, setPaymentStepActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Parcelas: só o "sem juros" que a loja configurou; o resto quem mostra é o Mercado Pago (P0-3).
  const paymentTerms = usePaymentTerms();
  const interestFree = interestFreeOffer(totalCents, paymentTerms);

  const fetchShippingAndAddress = useCallback(
    async (rawCep: string) => {
      const cleanCep = rawCep.replace(/\D/g, "");
      if (cleanCep.length !== 8) return;

      try {
        window.localStorage.setItem("smkon_last_cep", cleanCep);
      } catch {
        // Ignora falha de storage
      }

      setCepLoading(true);
      setCepNotice(null);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
        const data = await res.json();
        if (!data.erro) {
          setStreet(data.logradouro || "");
          setNeighborhood(data.bairro || "");
          setCity(data.localidade || "");
          setStateUf(data.uf || "");
        } else {
          setCepNotice("CEP não localizado automaticamente. Preencha o endereço abaixo.");
        }
      } catch {
        setCepNotice("Não foi possível consultar o CEP automaticamente.");
      } finally {
        setCepLoading(false);
      }

      if (hasPhysical && items.length > 0) {
        setQuotesLoading(true);
        try {
          const sRes = await fetch("/api/store/shipping/calculate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              destinationPostalCode: cleanCep,
              subtotalCents,
              items: items.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                priceCents: i.priceCents,
                weightGrams: i.weightGrams,
                dimensions: i.dimensions,
                fulfillmentMode: i.fulfillmentMode,
              })),
            }),
          });
          const sData = await sRes.json();
          if (sData.options && sData.options.length > 0) {
            setShippingQuotes(sData.options);
            setShippingNotice(typeof sData.notice === "string" ? sData.notice : null);
            const stillExists = shippingOption
              ? sData.options.find((o: ShippingOption) => o.serviceId === shippingOption.serviceId)
              : null;
            setShippingOption(stillExists || sData.options[0]);
          }
        } catch {
          // Mantém eventual cotação pré-selecionada no carrinho
        } finally {
          setQuotesLoading(false);
        }
      }
    },
    [hasPhysical, items, subtotalCents, shippingOption, setShippingOption],
  );

  useEffect(() => {
    if (!hasPhysical) return;
    const t = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem("smkon_last_cep");
        if (saved && saved.replace(/\D/g, "").length === 8) {
          const masked = maskCep(saved);
          setPostalCode(masked);
          void fetchShippingAndAddress(saved);
        }
      } catch {
        // Ignora erro de leitura
      }
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPhysical]);

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (hasDemoItems) {
      setSubmitError(
        "Há itens de vitrine demonstrativa na sacola. Remova-os e adicione produtos cadastrados para concluir uma compra real.",
      );
      return;
    }

    const cleanCpf = document.replace(/\D/g, "");
    const cleanPhone = phone.replace(/\D/g, "");
    const cleanCep = postalCode.replace(/\D/g, "");

    if (!name.trim() || !email.trim() || cleanCpf.length !== 11 || cleanPhone.length < 10) {
      setSubmitError("Preencha nome completo, e-mail, CPF com 11 dígitos e WhatsApp com DDD.");
      return;
    }

    if (hasPhysical) {
      if (cleanCep.length !== 8 || !street.trim() || !number.trim() || !city.trim() || !stateUf.trim()) {
        setSubmitError("Preencha o endereço completo de entrega (CEP, rua, número, cidade e UF).");
        return;
      }
      if (!shippingOption) {
        setSubmitError("Selecione uma modalidade de entrega para prosseguir.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity })),
          customer: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            document: cleanCpf,
            phone: cleanPhone,
          },
          shippingAddress: hasPhysical
            ? {
                postalCode: cleanCep,
                street: street.trim(),
                number: number.trim(),
                complement: complement.trim() || undefined,
                neighborhood: neighborhood.trim() || "Centro",
                city: city.trim(),
                state: stateUf.trim().toUpperCase(),
              }
            : undefined,
          shippingOption: hasPhysical ? shippingOption : undefined,
          // Cupom abaixo do mínimo fica guardado na sacola, mas não vai ao pedido (L3).
          couponCode: couponMissingCents === 0 ? coupon?.code : undefined,
          paymentMethod,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "Não foi possível processar seu pedido.");
        setSubmitting(false);
        return;
      }

      clearCart();

      if (
        (paymentMethod === "credit_card" || paymentMethod === "boleto") &&
        data.checkoutUrl &&
        typeof data.checkoutUrl === "string" &&
        !data.checkoutUrl.includes(`/loja/pedido/${data.orderCode}`)
      ) {
        window.location.href = data.checkoutUrl;
        return;
      }

      router.push(`/loja/pedido/${data.orderCode}`);
    } catch {
      setSubmitError("Erro de conexão ao finalizar o pedido. Tente novamente.");
      setSubmitting(false);
    }
  };

  if (!cartReady) {
    return (
      <div style={{ paddingTop: "0.75rem", paddingBottom: "2.5rem" }}>
        <CheckoutStepper currentStep={2} />
        <div className="store-flow-card" style={{ padding: "2rem", textAlign: "center", color: "#71717a" }}>
          Preparando checkout...
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="store-container" style={{ paddingTop: "2.5rem", paddingBottom: "4rem" }}>
        <CheckoutStepper currentStep={2} />
        <div
          className="store-flow-card"
          style={{ textAlign: "center", maxWidth: "540px", margin: "1rem auto 0", padding: "3rem 2rem" }}
        >
          <div
            style={{
              width: "58px",
              height: "58px",
              borderRadius: "16px",
              margin: "0 auto 1.15rem",
              background: "rgba(184, 134, 11, 0.1)",
              color: "#9a6e08",
              display: "grid",
              placeItems: "center",
            }}
          >
            <IconBag size={26} />
          </div>
          <h1 style={{ fontSize: "1.6rem", margin: "0 0 0.5rem", color: "#09090b" }}>
            Sacola vazia
          </h1>
          <p style={{ color: "#52525b", margin: "0 0 1.5rem", fontSize: "0.94rem" }}>
            Adicione produtos ao carrinho antes de prosseguir para o pagamento.
          </p>
          <Link href="/loja/produtos" className="store-btn store-btn-primary" style={{ textDecoration: "none" }}>
            Ir para o Catálogo
            <IconChevronRight size={15} />
          </Link>
        </div>
      </div>
    );
  }

  const submitButtonLabel =
    submitting
      ? "Processando pagamento..."
      : paymentMethod === "pix"
        ? `Gerar PIX de ${formatMoney(totalCents)}`
        : paymentMethod === "credit_card"
          ? `Pagar com Cartão · ${formatMoney(totalCents)}`
          : `Gerar Boleto · ${formatMoney(totalCents)}`;

  return (
    <div className="store-container" style={{ paddingTop: "2rem", paddingBottom: "4.5rem" }}>
      <CheckoutStepper currentStep={paymentStepActive ? 3 : 2} />

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: "1rem",
          flexWrap: "wrap",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <span className="store-section-kicker" style={{ display: "inline-block", marginBottom: "0.25rem" }}>
            CHECKOUT CRIPTOGRAFADO · SMKON
          </span>
          <h1 className="store-section-title" style={{ margin: 0 }}>
            Finalizar Compra
          </h1>
        </div>
        <Link
          href="/loja/carrinho"
          style={{ fontSize: "0.84rem", fontWeight: 700, color: "#52525b", textDecoration: "none" }}
        >
          ← Editar itens na sacola
        </Link>
      </div>

      {hasDemoItems && (
        <div
          style={{
            marginBottom: "1.25rem",
            padding: "0.9rem 1.15rem",
            borderRadius: "12px",
            background: "rgba(184, 134, 11, 0.1)",
            border: "1px solid rgba(184, 134, 11, 0.35)",
            color: "#7c5806",
            fontSize: "0.86rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.85rem",
            flexWrap: "wrap",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
            <IconShield size={16} />
            Itens de vitrine demonstrativa não geram pedido real. Cadastre ou selecione um produto real para testar o pagamento completo.
          </span>
          <Link href="/loja/produtos" style={{ fontWeight: 700, color: "#7c5806" }}>
            Ver catálogo
          </Link>
        </div>
      )}

      <form onSubmit={handleCheckoutSubmit} className="store-flow-grid">
        {/* Coluna Esquerda: Identificação, Entrega, Pagamento */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.35rem" }}>
          {/* Bloco 1: Comprador */}
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <span className="store-flow-step-num">1</span>
                Dados do Comprador
              </h2>
              <span style={{ fontSize: "0.75rem", color: "#52525b" }}>Para nota, emissão e contato</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "1rem" }}>
              <div>
                <label className="store-flow-label" htmlFor="chk-name">Nome Completo *</label>
                <input
                  id="chk-name"
                  required
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Maria Clara Oliveira"
                  className="store-flow-input"
                />
              </div>

              <div>
                <label className="store-flow-label" htmlFor="chk-email">E-mail para confirmação *</label>
                <input
                  id="chk-email"
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@empresa.com.br"
                  className="store-flow-input"
                />
              </div>

              <div>
                <label className="store-flow-label" htmlFor="chk-cpf">CPF *</label>
                <input
                  id="chk-cpf"
                  required
                  type="text"
                  inputMode="numeric"
                  value={document}
                  onChange={(e) => setDocument(maskCpf(e.target.value))}
                  placeholder="000.000.000-00"
                  className="store-flow-input"
                />
              </div>

              <div>
                <label className="store-flow-label" htmlFor="chk-phone">WhatsApp *</label>
                <input
                  id="chk-phone"
                  required
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(maskPhoneBr(e.target.value))}
                  placeholder="(11) 99999-9999"
                  className="store-flow-input"
                />
              </div>
            </div>
          </section>

          {/* Bloco 2: Entrega e Frete */}
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <span className="store-flow-step-num">2</span>
                Entrega e Logística
              </h2>
              <div className="store-delivery-split" style={{ marginBottom: 0 }}>
                {hasPhysical && (
                  <span className="store-mode-pill is-physical">
                    <IconTruck size={13} /> Físico
                  </span>
                )}
                {hasDigital && (
                  <span className="store-mode-pill is-digital">
                    <IconZap size={13} /> Digital
                  </span>
                )}
              </div>
            </div>

            {hasPhysical ? (
              <div>
                <div className="store-checkout-cep-row" style={{ display: "grid", gridTemplateColumns: "minmax(180px, 260px) auto", gap: "0.75rem", alignItems: "end", marginBottom: "1rem" }}>
                  <div>
                    <label className="store-flow-label" htmlFor="chk-cep">CEP de Entrega *</label>
                    <input
                      id="chk-cep"
                      required
                      type="text"
                      inputMode="numeric"
                      value={postalCode}
                      onChange={(e) => {
                        const masked = maskCep(e.target.value);
                        setPostalCode(masked);
                        if (masked.replace(/\D/g, "").length === 8) {
                          void fetchShippingAndAddress(masked);
                        }
                      }}
                      placeholder="00000-000"
                      className="store-flow-input"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchShippingAndAddress(postalCode)}
                    disabled={cepLoading || postalCode.replace(/\D/g, "").length !== 8}
                    className="store-btn store-btn-secondary"
                    style={{ height: "45px" }}
                  >
                    {cepLoading ? "Buscando..." : "Buscar CEP"}
                  </button>
                </div>

                {cepNotice && (
                  <p style={{ color: "#9a6e08", fontSize: "0.8rem", margin: "-0.4rem 0 0.85rem", fontWeight: 500 }}>
                    {cepNotice}
                  </p>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.9rem" }}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="store-flow-label" htmlFor="chk-street">Rua / Avenida *</label>
                    <input
                      id="chk-street"
                      required
                      type="text"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder="Nome da rua ou avenida"
                      className="store-flow-input"
                    />
                  </div>

                  <div>
                    <label className="store-flow-label" htmlFor="chk-num">Número *</label>
                    <input
                      id="chk-num"
                      required
                      type="text"
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
                      placeholder="Ex: 420"
                      className="store-flow-input"
                    />
                  </div>

                  <div>
                    <label className="store-flow-label" htmlFor="chk-comp">Complemento</label>
                    <input
                      id="chk-comp"
                      type="text"
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      placeholder="Apto, Sala, Bloco"
                      className="store-flow-input"
                    />
                  </div>

                  <div>
                    <label className="store-flow-label" htmlFor="chk-neigh">Bairro *</label>
                    <input
                      id="chk-neigh"
                      required
                      type="text"
                      value={neighborhood}
                      onChange={(e) => setNeighborhood(e.target.value)}
                      placeholder="Bairro"
                      className="store-flow-input"
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 84px", gap: "0.65rem" }}>
                    <div>
                      <label className="store-flow-label" htmlFor="chk-city">Cidade *</label>
                      <input
                        id="chk-city"
                        required
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Cidade"
                        className="store-flow-input"
                      />
                    </div>
                    <div>
                      <label className="store-flow-label" htmlFor="chk-uf">UF *</label>
                      <input
                        id="chk-uf"
                        required
                        maxLength={2}
                        type="text"
                        value={stateUf}
                        onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                        placeholder="SP"
                        className="store-flow-input"
                      />
                    </div>
                  </div>
                </div>

                {/* Opções de Frete */}
                <div style={{ marginTop: "1.35rem", paddingTop: "1.1rem", borderTop: "1px solid rgba(9, 9, 11, 0.08)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.65rem" }}>
                    <span className="store-flow-label" style={{ margin: 0 }}>Modalidade de Envio *</span>
                    {quotesLoading && <span style={{ fontSize: "0.78rem", color: "#9a6e08" }}>Atualizando cotações...</span>}
                  </div>

                  {shippingQuotes.length > 0 && shippingNotice && (
                    <p className="pdp-shipping-notice" style={{ margin: "0 0 0.65rem" }} role="note">
                      {shippingNotice}
                    </p>
                  )}

                  {shippingQuotes.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                      {shippingQuotes.map((opt) => {
                        const selected = shippingOption?.serviceId === opt.serviceId;
                        return (
                          <label
                            key={opt.serviceId}
                            onClick={() => setShippingOption(opt)}
                            className={`store-quote-option ${selected ? "is-selected" : ""}`}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
                              <input type="radio" checked={selected} onChange={() => setShippingOption(opt)} />
                              <div>
                                <strong style={{ display: "block", fontSize: "0.9rem", color: "#09090b" }}>
                                  {opt.carrierName} — {opt.serviceName}
                                </strong>
                                <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                                  Entrega estimada em {opt.deliveryDays} {opt.deliveryDays === 1 ? "dia útil" : "dias úteis"} após postagem
                                </span>
                              </div>
                            </div>
                            <strong style={{ color: opt.priceCents === 0 ? "#15803d" : "#09090b" }}>
                              {opt.priceCents === 0 ? "Grátis" : formatMoney(opt.priceCents)}
                            </strong>
                          </label>
                        );
                      })}
                    </div>
                  ) : shippingOption ? (
                    <div className="store-quote-option is-selected">
                      <div>
                        <strong style={{ display: "block", fontSize: "0.9rem", color: "#09090b" }}>
                          {shippingOption.carrierName} — {shippingOption.serviceName}
                        </strong>
                        <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                          Prazo estimado: {shippingOption.deliveryDays} dias úteis
                        </span>
                      </div>
                      <strong style={{ color: shippingOption.priceCents === 0 ? "#15803d" : "#09090b" }}>
                        {shippingOption.priceCents === 0 ? "Grátis" : formatMoney(shippingOption.priceCents)}
                      </strong>
                    </div>
                  ) : (
                    <p style={{ margin: 0, fontSize: "0.84rem", color: "#52525b" }}>
                      Informe os 8 dígitos do CEP acima para calcular e selecionar a transportadora.
                    </p>
                  )}
                </div>
              </div>
            ) : null}

            {hasDigital && (
              <div
                style={{
                  marginTop: hasPhysical ? "1rem" : 0,
                  padding: "0.9rem 1rem",
                  borderRadius: "12px",
                  background: "rgba(22, 163, 74, 0.06)",
                  border: "1px solid rgba(22, 163, 74, 0.22)",
                  color: "#15803d",
                  fontSize: "0.85rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.65rem",
                }}
              >
                <IconZap size={18} />
                <span>
                  <strong>Entrega Digital Automática:</strong> seus arquivos e credenciais ficam disponíveis na página do pedido e no e-mail cadastrado assim que o pagamento for confirmado.
                </span>
              </div>
            )}
          </section>

          {/* Bloco 3: Pagamentos (Área principal aprimorada) */}
          <section
            className="store-flow-card"
            onFocus={() => setPaymentStepActive(true)}
            onClick={() => setPaymentStepActive(true)}
          >
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <span className="store-flow-step-num">3</span>
                Forma de Pagamento
              </h2>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: "#15803d",
                }}
              >
                <IconLock size={13} /> Ambiente Mercado Pago
              </span>
            </div>

            <div className="store-pay-grid">
              <button
                type="button"
                onClick={() => setPaymentMethod("pix")}
                className={`store-pay-method is-pix ${paymentMethod === "pix" ? "is-selected" : ""}`}
              >
                <span className="store-pay-badge is-fast">Aprovação imediata</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.2rem" }}>
                  <IconQrCode size={20} />
                  <strong style={{ fontSize: "0.98rem" }}>PIX</strong>
                </div>
                <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                  QR Code & Copia e Cola · Sem taxas extras
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("credit_card")}
                className={`store-pay-method ${paymentMethod === "credit_card" ? "is-selected" : ""}`}
              >
                {interestFree && (
                  <span className="store-pay-badge is-installment">Até {interestFree.count}x sem juros</span>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.2rem" }}>
                  <IconCreditCard size={20} />
                  <strong style={{ fontSize: "0.98rem" }}>Cartão de Crédito</strong>
                </div>
                <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                  {interestFree
                    ? `${interestFree.count}x de ${formatMoney(interestFree.installmentCents)} sem juros`
                    : "Parcelas escolhidas no Mercado Pago"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("boleto")}
                className={`store-pay-method ${paymentMethod === "boleto" ? "is-selected" : ""}`}
              >
                <span className="store-pay-badge is-neutral">1 a 2 dias úteis</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.2rem" }}>
                  <IconBarcode size={20} />
                  <strong style={{ fontSize: "0.98rem" }}>Boleto Bancário</strong>
                </div>
                <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                  Emissão oficial via Mercado Pago
                </span>
              </button>
            </div>

            {paymentMethod === "pix" && (
              <div className="store-pay-panel is-pix">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
                  <strong style={{ fontSize: "0.94rem", color: "#15803d", display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                    <IconZap size={16} /> PIX Instantâneo — Total {formatMoney(totalCents)}
                  </strong>
                  <span style={{ fontSize: "0.75rem", color: "#15803d", display: "inline-flex", alignItems: "center", gap: "0.3rem", fontWeight: 600 }}>
                    <IconClock size={13} /> Reserva garantida por 30 min
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: "0.84rem", color: "#3f3f46", lineHeight: 1.55 }}>
                  Ao clicar em <strong>Gerar PIX</strong>, você recebe o QR Code oficial na próxima tela para escanear com o app do seu banco. A baixa é automática em segundos e o pedido segue imediatamente para envio/liberação.
                </p>
              </div>
            )}

            {paymentMethod === "credit_card" && (
              <div className="store-pay-panel">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "0.92rem", color: "#09090b" }}>
                    Simulação de Parcelamento no Cartão
                  </strong>
                  <div className="store-card-brands">
                    <span className="store-brand-chip">VISA</span>
                    <span className="store-brand-chip">MASTERCARD</span>
                    <span className="store-brand-chip">ELO</span>
                    <span className="store-brand-chip">AMEX</span>
                    <span className="store-brand-chip">HIPERCARD</span>
                  </div>
                </div>

                {interestFree && (
                  <p style={{ margin: "0.6rem 0 0", fontSize: "0.85rem", color: "#15803d", fontWeight: 600 }}>
                    Até {interestFree.count}x de {formatMoney(interestFree.installmentCents)} sem juros
                  </p>
                )}

                <p style={{ margin: "0.85rem 0 0", fontSize: "0.8rem", color: "#52525b", lineHeight: 1.5 }}>
                  Você escolherá o cartão e a quantidade exata de parcelas dentro do ambiente criptografado do <strong>Mercado Pago Checkout Pro</strong> e retornará automaticamente para acompanhar seu pedido.
                </p>
              </div>
            )}

            {paymentMethod === "boleto" && (
              <div className="store-pay-panel">
                <strong style={{ display: "block", fontSize: "0.92rem", color: "#09090b", marginBottom: "0.4rem" }}>
                  Boleto Bancário — {formatMoney(totalCents)} à vista
                </strong>
                <p style={{ margin: 0, fontSize: "0.84rem", color: "#52525b", lineHeight: 1.55 }}>
                  Você será encaminhado ao ambiente seguro do Mercado Pago para emitir ou copiar o código de barras. A compensação bancária leva de 1 a 2 dias úteis após o pagamento.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Coluna Direita: Resumo + Cupom + CTA Final */}
        <aside className="store-flow-card store-flow-sidebar">
          <h2 style={{ fontSize: "1.1rem", fontWeight: 800, margin: "0 0 1rem", color: "#09090b" }}>
            Resumo do Pedido
          </h2>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              maxHeight: "250px",
              overflowY: "auto",
              paddingRight: "0.2rem",
              marginBottom: "1.05rem",
            }}
          >
            {items.map((item) => {
              const isDigital = item.fulfillmentMode === "internal_digital";
              return (
                <div
                  key={cartLineKey(item)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "46px minmax(0, 1fr) auto",
                    gap: "0.65rem",
                    alignItems: "center",
                    fontSize: "0.84rem",
                  }}
                >
                  <div
                    style={{
                      width: "46px",
                      height: "46px",
                      borderRadius: "8px",
                      background: "#f4f4f5",
                      border: "1px solid rgba(9, 9, 11, 0.08)",
                      overflow: "hidden",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt={item.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <IconPackage size={16} />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", color: "#09090b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.name}
                    </strong>
                    {item.variantLabel && <span className="store-variant-label">{item.variantLabel}</span>}
                    <span style={{ fontSize: "0.74rem", color: "#71717a" }}>
                      {item.quantity}x · {isDigital ? "Digital" : "Físico"}
                    </span>
                  </div>
                  <strong style={{ color: "#09090b" }}>{formatMoney(item.priceCents * item.quantity)}</strong>
                </div>
              );
            })}
          </div>

          <div style={{ marginBottom: "1rem", paddingTop: "0.85rem", borderTop: "1px solid rgba(9, 9, 11, 0.08)" }}>
            <CouponBox />
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.55rem",
              fontSize: "0.88rem",
              paddingTop: "0.85rem",
              borderTop: "1px solid rgba(9, 9, 11, 0.08)",
              marginBottom: "1.15rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Subtotal</span>
              <span>{formatMoney(subtotalCents)}</span>
            </div>
            {discountCents > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", color: "#15803d", fontWeight: 600 }}>
                <span>Cupom {coupon?.code}</span>
                <span>-{formatMoney(discountCents)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Entrega</span>
              <span>
                {!hasPhysical ? (
                  <strong style={{ color: "#15803d" }}>Grátis (Digital)</strong>
                ) : shippingOption ? (
                  shippingCents === 0 ? (
                    <strong style={{ color: "#15803d" }}>Grátis</strong>
                  ) : (
                    formatMoney(shippingCents)
                  )
                ) : (
                  "Informe o CEP"
                )}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                paddingTop: "0.8rem",
                marginTop: "0.25rem",
                borderTop: "1px solid rgba(9, 9, 11, 0.1)",
              }}
            >
              <strong style={{ fontSize: "1rem", color: "#09090b" }}>Total a Pagar</strong>
              <strong style={{ fontSize: "1.45rem", color: "#9a6e08" }}>{formatMoney(totalCents)}</strong>
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              style={{
                background: "rgba(220, 38, 38, 0.08)",
                border: "1px solid rgba(220, 38, 38, 0.25)",
                color: "#b91c1c",
                padding: "0.75rem 0.85rem",
                borderRadius: "10px",
                fontSize: "0.82rem",
                marginBottom: "0.95rem",
                fontWeight: 500,
              }}
            >
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || hasDemoItems}
            className="store-btn store-btn-primary"
            style={{
              width: "100%",
              justifyContent: "center",
              padding: "0.95rem 1.15rem",
              fontSize: "0.96rem",
              opacity: submitting || hasDemoItems ? 0.65 : 1,
            }}
          >
            <IconLock size={16} />
            {submitButtonLabel}
          </button>

          <div
            style={{
              marginTop: "1rem",
              display: "grid",
              gap: "0.42rem",
              fontSize: "0.74rem",
              color: "#52525b",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <IconCheck size={13} /> Dados protegidos com TLS e validação antifraude
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <IconShield size={13} /> Pagamento processado pelo Mercado Pago
            </span>
          </div>
        </aside>
      </form>
    </div>
  );
}

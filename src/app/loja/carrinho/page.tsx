"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import type { ShippingOption } from "@/lib/store/types";
import { computeCardInstallments, formatMoney, maskCep } from "@/lib/store/format";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { CouponBox } from "@/components/store/CouponBox";
import {
  IconBag,
  IconBarcode,
  IconCheck,
  IconChevronRight,
  IconClose,
  IconCreditCard,
  IconLock,
  IconPackage,
  IconQrCode,
  IconShield,
  IconTruck,
  IconZap,
} from "@/components/store/StoreIcons";

export default function LojaCarrinhoPage() {
  const router = useRouter();
  const {
    items,
    removeItem,
    updateQuantity,
    shippingOption,
    setShippingOption,
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents,
  } = useCart();

  const [cep, setCep] = useState("");
  const [quotes, setQuotes] = useState<ShippingOption[]>([]);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const hasDigital = items.some((i) => i.fulfillmentMode === "internal_digital");
  const hasDemoItems = items.some((i) => i.productId.startsWith("demo-"));
  const freeGoalCents = 29900;
  const remainingForFree = Math.max(0, freeGoalCents - subtotalCents);
  const progressPct = Math.min(100, Math.round((subtotalCents / freeGoalCents) * 100));

  const cardPreview = computeCardInstallments(totalCents, 6, 6).at(-1);

  const handleCalculateShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) {
      setQuoteError("Digite um CEP válido com 8 dígitos.");
      return;
    }

    setQuoteLoading(true);
    setQuoteError(null);

    try {
      const res = await fetch("/api/store/shipping/calculate", {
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
      const data = await res.json();
      if (!res.ok) {
        setQuoteError(data.error || "Falha ao calcular opções de envio.");
      } else {
        const list = (data.options || []) as ShippingOption[];
        setQuotes(list);
        if (list.length > 0 && !shippingOption) {
          setShippingOption(list[0]);
        }
      }
    } catch {
      setQuoteError("Erro ao conectar com o serviço de frete.");
    } finally {
      setQuoteLoading(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="store-container" style={{ paddingTop: "2.5rem", paddingBottom: "4rem" }}>
        <CheckoutStepper currentStep={1} />
        <div
          className="store-flow-card"
          style={{
            textAlign: "center",
            maxWidth: "560px",
            margin: "1rem auto 0",
            padding: "3.25rem 2rem",
          }}
        >
          <div
            style={{
              width: "62px",
              height: "62px",
              borderRadius: "16px",
              margin: "0 auto 1.25rem",
              background: "rgba(184, 134, 11, 0.1)",
              color: "#9a6e08",
              display: "grid",
              placeItems: "center",
            }}
          >
            <IconBag size={28} />
          </div>
          <h1 style={{ fontSize: "1.65rem", margin: "0 0 0.55rem", color: "#09090b" }}>
            Sua sacola de compras está vazia
          </h1>
          <p style={{ color: "#52525b", margin: "0 0 1.75rem", fontSize: "0.95rem", lineHeight: 1.55 }}>
            Adicione equipamentos, dispositivos de captura, servidores ou licenças digitais ao carrinho para calcular frete e finalizar com segurança.
          </p>
          <Link href="/loja/produtos" className="store-btn-primary" style={{ textDecoration: "none" }}>
            Explorar Produtos
            <IconChevronRight size={15} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="store-container" style={{ paddingTop: "2rem", paddingBottom: "4.5rem" }}>
      <CheckoutStepper currentStep={1} />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
        <div>
          <span className="store-section-kicker" style={{ display: "inline-block", marginBottom: "0.25rem" }}>
            REVISÃO DA COMPRA
          </span>
          <h1 className="store-section-title" style={{ margin: 0 }}>
            Sua Sacola de Compras
          </h1>
        </div>
        <div className="store-delivery-split" style={{ marginBottom: 0 }}>
          {hasPhysical && (
            <span className="store-mode-pill is-physical">
              <IconTruck size={14} /> Envio Físico Rastreável
            </span>
          )}
          {hasDigital && (
            <span className="store-mode-pill is-digital">
              <IconZap size={14} /> Entrega Digital Imediata
            </span>
          )}
        </div>
      </div>

      {hasDemoItems && (
        <div
          style={{
            marginBottom: "1.25rem",
            padding: "0.85rem 1.1rem",
            borderRadius: "12px",
            background: "rgba(184, 134, 11, 0.1)",
            border: "1px solid rgba(184, 134, 11, 0.3)",
            color: "#7c5806",
            fontSize: "0.85rem",
            display: "flex",
            alignItems: "center",
            gap: "0.65rem",
          }}
        >
          <IconShield size={16} />
          <span>
            Seu carrinho contém itens de vitrine demonstrativa. Para concluir pedidos reais no checkout, adicione produtos cadastrados do catálogo oficial.
          </span>
        </div>
      )}

      <div className="store-flow-grid">
        {/* Coluna esquerda: Itens + Entrega/Frete */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <IconBag size={18} />
                Itens selecionados ({items.reduce((acc, i) => acc + i.quantity, 0)})
              </h2>
              <Link href="/loja/produtos" style={{ fontSize: "0.82rem", color: "#9a6e08", fontWeight: 700, textDecoration: "none" }}>
                + Adicionar mais itens
              </Link>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {items.map((item) => {
                const isDigital = item.fulfillmentMode === "internal_digital";
                return (
                  <div
                    key={item.productId}
                    className="store-cart-item-row"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "82px minmax(0, 1fr) auto",
                      gap: "1rem",
                      alignItems: "center",
                      paddingBottom: "1rem",
                      borderBottom: "1px solid rgba(9, 9, 11, 0.07)",
                    }}
                  >
                    <Link
                      href={`/loja/produtos/${item.slug}`}
                      style={{
                        width: "82px",
                        height: "82px",
                        borderRadius: "12px",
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
                        <IconPackage size={24} />
                      )}
                    </Link>

                    <div style={{ minWidth: 0 }}>
                      <Link
                        href={`/loja/produtos/${item.slug}`}
                        style={{
                          fontSize: "0.98rem",
                          fontWeight: 700,
                          color: "#09090b",
                          textDecoration: "none",
                          display: "block",
                        }}
                      >
                        {item.name}
                      </Link>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
                        <span
                          className={`store-mode-pill ${isDigital ? "is-digital" : "is-physical"}`}
                          style={{ padding: "0.18rem 0.55rem", fontSize: "0.7rem" }}
                        >
                          {isDigital ? "Digital · Liberação na hora" : "Físico · Envio nacional"}
                        </span>
                        <span style={{ fontSize: "0.8rem", color: "#52525b" }}>
                          Unitário: {formatMoney(item.priceCents)}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", marginTop: "0.7rem" }}>
                        <div className="store-qty-stepper">
                          <button type="button" onClick={() => updateQuantity(item.productId, item.quantity - 1)}>
                            -
                          </button>
                          <span>{item.quantity}</span>
                          <button type="button" onClick={() => updateQuantity(item.productId, item.quantity + 1)}>
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.productId)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.25rem",
                            background: "transparent",
                            border: "none",
                            color: "#71717a",
                            fontSize: "0.78rem",
                            cursor: "pointer",
                          }}
                        >
                          <IconClose size={13} /> Remover
                        </button>
                      </div>
                    </div>

                    <div className="store-cart-item-total" style={{ textAlign: "right" }}>
                      <strong style={{ fontSize: "1.05rem", color: "#09090b" }}>
                        {formatMoney(item.priceCents * item.quantity)}
                      </strong>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Entrega & Calculadora de Frete */}
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                {hasPhysical ? <IconTruck size={18} /> : <IconZap size={18} />}
                {hasPhysical ? "Simulador de Entrega & Frete" : "Entrega Digital Imediata"}
              </h2>
              {hasPhysical && (
                <span style={{ fontSize: "0.78rem", fontWeight: 700, color: remainingForFree === 0 ? "#15803d" : "#9a6e08" }}>
                  {remainingForFree === 0 ? "Frete Grátis atingido!" : `Frete Grátis a partir de ${formatMoney(freeGoalCents)}`}
                </span>
              )}
            </div>

            {!hasPhysical ? (
              <div
                style={{
                  padding: "1rem 1.15rem",
                  borderRadius: "12px",
                  background: "rgba(22, 163, 74, 0.06)",
                  border: "1px solid rgba(22, 163, 74, 0.22)",
                  color: "#15803d",
                  fontSize: "0.9rem",
                  lineHeight: 1.5,
                }}
              >
                <strong>Sem custo de envio:</strong> todos os itens desta sacola são entregues digitalmente logo após a confirmação do pagamento (PIX aprova em segundos).
              </div>
            ) : (
              <div>
                <div style={{ marginBottom: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "#52525b", marginBottom: "0.35rem" }}>
                    <span>
                      {remainingForFree === 0
                        ? "Parabéns! Seu pedido atingiu o valor mínimo para Frete Econômico Grátis."
                        : `Adicione mais ${formatMoney(remainingForFree)} para liberar Frete Grátis`}
                    </span>
                    <strong>{progressPct}%</strong>
                  </div>
                  <div style={{ height: "6px", background: "#f4f4f5", borderRadius: "999px", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${progressPct}%`,
                        height: "100%",
                        background: remainingForFree === 0 ? "#16a34a" : "#9a6e08",
                        transition: "width 0.3s ease",
                      }}
                    />
                  </div>
                </div>

                <form onSubmit={handleCalculateShipping} style={{ display: "flex", gap: "0.65rem", maxWidth: "420px" }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Digite seu CEP (00000-000)"
                    value={cep}
                    onChange={(e) => setCep(maskCep(e.target.value))}
                    className="store-flow-input"
                  />
                  <button
                    type="submit"
                    disabled={quoteLoading}
                    className="store-btn-secondary"
                    style={{ whiteSpace: "nowrap" }}
                  >
                    {quoteLoading ? "Calculando..." : "Calcular"}
                  </button>
                </form>

                {quoteError && (
                  <p style={{ color: "#b91c1c", fontSize: "0.82rem", margin: "0.55rem 0 0", fontWeight: 500 }}>
                    {quoteError}
                  </p>
                )}

                {quotes.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", marginTop: "1rem" }}>
                    {quotes.map((opt) => {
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
                                Prazo estimado: {opt.deliveryDays} {opt.deliveryDays === 1 ? "dia útil" : "dias úteis"}
                              </span>
                            </div>
                          </div>
                          <strong style={{ color: opt.priceCents === 0 ? "#15803d" : "#09090b", fontSize: "0.95rem" }}>
                            {opt.priceCents === 0 ? "Grátis" : formatMoney(opt.priceCents)}
                          </strong>
                        </label>
                      );
                    })}
                  </div>
                )}

                {hasDigital && (
                  <p style={{ margin: "0.9rem 0 0", fontSize: "0.8rem", color: "#15803d", fontWeight: 600 }}>
                    + Os itens digitais do pedido são liberados automaticamente sem custo de frete.
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Coluna direita: Resumo + Cupom + Selos de Pagamento */}
        <aside className="store-flow-card store-flow-sidebar">
          <h2 style={{ fontSize: "1.1rem", fontWeight: 800, margin: "0 0 1rem", color: "#09090b" }}>
            Resumo do Pedido
          </h2>

          <div style={{ marginBottom: "1.1rem" }}>
            <CouponBox />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", fontSize: "0.9rem", marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Subtotal dos itens</span>
              <span>{formatMoney(subtotalCents)}</span>
            </div>
            {discountCents > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", color: "#15803d", fontWeight: 600 }}>
                <span>Desconto</span>
                <span>-{formatMoney(discountCents)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Frete</span>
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
                  "A definir no checkout"
                )}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                paddingTop: "0.85rem",
                marginTop: "0.35rem",
                borderTop: "1px solid rgba(9, 9, 11, 0.1)",
              }}
            >
              <strong style={{ fontSize: "1rem", color: "#09090b" }}>Total previsto</strong>
              <div style={{ textAlign: "right" }}>
                <strong style={{ fontSize: "1.4rem", color: "#9a6e08", display: "block", lineHeight: 1.1 }}>
                  {formatMoney(totalCents)}
                </strong>
                {cardPreview && (
                  <span style={{ fontSize: "0.75rem", color: "#52525b" }}>
                    ou em até {cardPreview.label}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push("/loja/checkout")}
            className="store-btn-primary"
            style={{ width: "100%", justifyContent: "center", padding: "0.92rem 1.1rem", fontSize: "0.96rem" }}
          >
            <IconLock size={16} />
            Ir para Dados e Pagamento
          </button>

          <div
            style={{
              marginTop: "1.1rem",
              paddingTop: "1rem",
              borderTop: "1px solid rgba(9, 9, 11, 0.08)",
              display: "grid",
              gap: "0.55rem",
              fontSize: "0.77rem",
              color: "#52525b",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <IconQrCode size={14} /> <strong>PIX</strong> aprovação instantânea via QR Code
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <IconCreditCard size={14} /> <strong>Cartão de Crédito</strong> via Mercado Pago
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <IconBarcode size={14} /> <strong>Boleto Bancário</strong> com compensação oficial
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", color: "#15803d", fontWeight: 600 }}>
              <IconCheck size={14} /> Compra 100% protegida e rastreada
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getStoreSettings } from "@/lib/store/repository";
import { breadcrumbJsonLd, serializeJsonLd, storeSiteUrl } from "@/lib/store/seo";
import { storeOpenGraph, storeRobots } from "@/lib/store/seo-metadata";

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getStoreSettings();
  const title = `Sobre a ${settings.store_name}`;
  const description =
    "Conheça a SMKON: curadoria de tecnologia e periféricos, sistemas e produtos digitais próprios, e compromisso com transparência na entrega e no atendimento.";
  return {
    title,
    description,
    alternates: { canonical: "/loja/sobre" },
    robots: storeRobots(true),
    openGraph: storeOpenGraph(settings.store_name, {
      title,
      description,
      url: `${storeSiteUrl()}/loja/sobre`,
    }),
  };
}

export default async function SobrePage() {
  const settings = await getStoreSettings();
  const siteUrl = storeSiteUrl();
  const whatsappDigits = settings.support_whatsapp?.replace(/\D/g, "") ?? "";

  const breadcrumbLd = breadcrumbJsonLd(siteUrl, [
    { name: "Início", path: "/" },
    { name: "Sobre", path: "/loja/sobre" },
  ]);

  return (
    <div className="store-about-page">
      {breadcrumbLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
        />
      )}

      <nav className="store-legal-crumb" aria-label="Navegação">
        <Link href="/loja">Início</Link>
        <span aria-hidden="true">/</span>
        <span>Sobre a SMKON</span>
      </nav>

      <header className="store-about-hero">
        <span className="store-about-eyebrow">Institucional · Curadoria &amp; Engenharia</span>
        <h1>{settings.store_name}</h1>
        <p className="store-about-lead">
          {settings.store_tagline ||
            "Tecnologia, periféricos, produtos digitais próprios e achados curados com preço claro, frete real e atendimento humano por protocolo."}
        </p>
      </header>

      <section className="store-about-grid" aria-label="Pilares de atuação">
        <article className="store-about-card">
          <span className="store-about-num">01</span>
          <h2>Produtos físicos próprios</h2>
          <p>
            Estoque gerenciado em tempo real com cotação direta via transportadoras integradas (Melhor Envio),
            código de rastreio enviado por e-mail e direito de arrependimento garantido pelo CDC.
          </p>
        </article>

        <article className="store-about-card">
          <span className="store-about-num">02</span>
          <h2>Sistemas e infoprodutos digitais</h2>
          <p>
            Softwares comerciais, templates e materiais técnicos com liberação automática assim que o pagamento
            é confirmado — acompanhados de instruções claras e suporte dedicado.
          </p>
        </article>

        <article className="store-about-card">
          <span className="store-about-num">03</span>
          <h2>Achados da Shopee com transparência</h2>
          <p>
            Separamos claramente o que é vendido diretamente pela SMKON do que é recomendação curada por link
            de afiliado, sempre sinalizando que o preço, estoque e entrega finais são da Shopee.
          </p>
        </article>
      </section>

      <section className="store-about-panel" aria-label="Compromisso e dados oficiais">
        <h2>Transparência, segurança e dados oficiais</h2>
        <p>
          Os pagamentos da loja são processados em ambiente criptografado (HTTPS/TLS) via Mercado Pago
          (PIX, cartão de crédito e boleto bancário). Nunca armazenamos dados completos de cartão de crédito.
          Todo pedido e solicitação de atendimento gera um código rastreável.
        </p>

        <dl className="store-about-facts">
          <div>
            <dt>Responsável</dt>
            <dd>{settings.legal_business_name || settings.store_name}</dd>
          </div>
          {settings.legal_document && (
            <div>
              <dt>CNPJ / CPF</dt>
              <dd>{settings.legal_document}</dd>
            </div>
          )}
          {settings.legal_address && (
            <div>
              <dt>Endereço</dt>
              <dd>{settings.legal_address}</dd>
            </div>
          )}
          {settings.support_email && (
            <div>
              <dt>E-mail oficial</dt>
              <dd>
                <a href={`mailto:${settings.support_email}`}>{settings.support_email}</a>
              </dd>
            </div>
          )}
          {whatsappDigits && (
            <div>
              <dt>WhatsApp</dt>
              <dd>
                <a href={`https://wa.me/${whatsappDigits}`} target="_blank" rel="noopener noreferrer">
                  Atendimento via WhatsApp
                </a>
              </dd>
            </div>
          )}
          {settings.support_hours_label && (
            <div>
              <dt>Horário de atendimento</dt>
              <dd>{settings.support_hours_label}</dd>
            </div>
          )}
        </dl>

        <div className="store-about-actions">
          <Link href="/loja/produtos" className="store-btn store-btn-primary">
            Explorar catálogo
          </Link>
          <Link href="/loja/orcamentos" className="store-btn store-btn-secondary">
            Simular projeto sob medida
          </Link>
          <Link href="/loja/suporte" className="store-btn store-btn-secondary">
            Central de suporte
          </Link>
        </div>
      </section>
    </div>
  );
}

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { CookiePreferencesLink } from "./CookieConsent";
import { StoreOverscrollSync } from "./StoreOverscrollSync";
import { NewsletterForm } from "./NewsletterForm";
import { Logo } from "@/components/brand/Logo";
import type { StoreSettings } from "@/lib/store/types";
import { IconLock, IconPackage, IconShield, IconZap } from "./StoreIcons";
import { safeHttpUrl } from "@/lib/security/url-safety";

export function StoreFooter({ settings }: { settings: StoreSettings }) {
  const isDefaultLogo =
    !settings.logo_url ||
    settings.logo_url === "/brand/smkon-logo-horizontal-white.svg" ||
    settings.logo_url === "/brand/smkon-logo-horizontal-gold.svg" ||
    settings.logo_url === "/brand/smkon-icon-light.jpg";
  const customLogoUrl = isDefaultLogo ? null : settings.logo_url;

  return (
    <footer className="store-footer">
      <StoreOverscrollSync />
      <div className="store-footer-newsletter-wrap">
        <NewsletterForm />
      </div>
      <div className="store-footer-container">
        <div className="store-footer-col store-footer-brand">
          {customLogoUrl ? (
            <Image
              src={customLogoUrl}
              alt={settings.store_name}
              width={156}
              height={36}
              className="store-footer-custom-logo"
            />
          ) : (
            <Logo
              variant="horizontal-matte"
              className="store-footer-official-svg"
              title="SMKON"
            />
          )}
          <p className="store-footer-tagline">
            {settings.store_tagline || "Achados inteligentes. Escolhas melhores."} Tecnologia, periféricos selecionados, infoprodutos digitais e engenharia de software em um único ecossistema.
          </p>
          <div className="store-footer-socials" aria-label="Redes sociais da SMKON">
            {[
              {
                name: "Instagram",
                href: safeHttpUrl(settings.social_links.instagram) ?? "https://www.instagram.com/smkonlj",
                view: <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="18" cy="6" r="1" fill="currentColor" stroke="none" /></>,
              },
              {
                name: "TikTok",
                href: safeHttpUrl(settings.social_links.tiktok) ?? "https://www.tiktok.com/@smkonlj",
                view: <path d="M14 3v11.1a4.1 4.1 0 1 1-3.5-4.05M14 3c.5 3.1 2.2 4.8 5 5.1" />,
              },
              {
                name: "YouTube",
                href: safeHttpUrl(settings.social_links.youtube) ?? "https://www.youtube.com/@smkonlj",
                view: <><path d="M22 12s0-3.3-.4-4.8a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.5 2.5 0 0 0-1.8 1.8C2 8.7 2 12 2 12s0 3.3.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8C22 15.3 22 12 22 12Z" /><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" /></>,
              },
            ].map((social) => (
              <a key={social.name} href={social.href} target="_blank" rel="noopener noreferrer" className="store-footer-social-link" aria-label={social.name} title={social.name}>
                <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {social.view}
                </svg>
                <span className="sr-only">{social.name}</span>
              </a>
            ))}
            {(() => {
              const shopeeUrl = safeHttpUrl(settings.social_links.shopee);
              if (!shopeeUrl || /^https:\/\/(www\.)?shopee\.com\.br\/?$/i.test(shopeeUrl)) return null;
              return (
                <a href={shopeeUrl} target="_blank" rel="noopener noreferrer" className="store-footer-social-link" aria-label="Shopee" title="Shopee">
                  <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8h16l-1 13H5L4 8Z" /><path d="M8 8a4 4 0 0 1 8 0M9 13c1.2-1 4.8-1 6 0s.3 3-3 3-4.2-2-3-3Z" />
                  </svg>
                  <span className="sr-only">Shopee</span>
                </a>
              );
            })()}
          </div>
        </div>

        <div className="store-footer-col">
          <h5>Categorias</h5>
          <ul>
            {settings.categories_nav && settings.categories_nav.length > 0 ? (
              settings.categories_nav.slice(0, 5).map((cat) => (
                <li key={cat.id || cat.slug}>
                  <Link href={`/loja/produtos?categoria=${encodeURIComponent(cat.slug)}`}>{cat.name}</Link>
                </li>
              ))
            ) : (
              <>
                <li><Link href="/loja/produtos?tipo=fisico">Produtos Físicos</Link></li>
                <li><Link href="/loja/produtos?tipo=digital">Infoprodutos</Link></li>
                <li><Link href="/loja/produtos?tipo=afiliado">Achados da Shopee</Link></li>
              </>
            )}
            <li><Link href="/loja/produtos">Catálogos</Link></li>
            <li><Link href="/loja/orcamentos">Sites & APIs</Link></li>
          </ul>
        </div>

        <div className="store-footer-col">
          <h5>Atendimento</h5>
          <ul>
            <li><Link href="/loja/sobre">Sobre a SMKON</Link></li>
            <li><Link href="/loja/suporte">Central de Suporte & Protocolos</Link></li>
            <li><Link href="/loja/rastrear">Rastrear Pedido</Link></li>
            {settings.support_email && (
              <li>
                <a href={`mailto:${settings.support_email}`}>{settings.support_email}</a>
              </li>
            )}
            {settings.support_whatsapp && (
              <li>
                <a href={`https://wa.me/${settings.support_whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">
                  Atendimento Direto via WhatsApp
                </a>
              </li>
            )}
            {settings.support_hours_label && (
              <li className="store-footer-note">{settings.support_hours_label}</li>
            )}
          </ul>
        </div>

        <div className="store-footer-col">
          <h5>Segurança</h5>
          <div className="store-footer-trust">
            <div className="store-footer-trust-item">
              <span className="store-footer-trust-icon" aria-hidden="true"><IconShield size={15} /></span>
              <span>Ambiente protegido por HTTPS/TLS</span>
            </div>
            <div className="store-footer-trust-item">
              <span className="store-footer-trust-icon" aria-hidden="true"><IconZap size={15} /></span>
              <span>Checkout verificado e acompanhamento por protocolo</span>
            </div>
            <div className="store-footer-trust-item">
              <span className="store-footer-trust-icon" aria-hidden="true"><IconPackage size={15} /></span>
              <span>Entrega digital e envio rastreado para itens físicos</span>
            </div>
          </div>
        </div>
      </div>

      <div className="store-footer-bottom">
        <div>
          © {new Date().getFullYear()} {settings.legal_business_name || settings.store_name || "SMKON Tecnologia e Comércio"}.
          {settings.legal_document ? ` CNPJ/CPF: ${settings.legal_document}.` : ""}
          {settings.legal_address ? ` ${settings.legal_address}.` : ""} Todos os direitos reservados.
        </div>
        <div className="store-footer-legal">
          <Link href="/loja/termos">Termos de Uso</Link>
          <Link href="/loja/privacidade">Privacidade (LGPD)</Link>
          <CookiePreferencesLink />
          <Link href="/loja/trocas">Trocas e Devoluções</Link>
          <Link
            href="/painel"
            // Visitante da loja não vai ao painel: sem prefetch (era uma ida ao servidor por página).
            prefetch={false}
            aria-label="Acesso restrito"
            title="Acesso restrito"
            className="store-footer-admin-lock"
          >
            <IconLock size={11} />
          </Link>
        </div>
      </div>
    </footer>
  );
}

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { CookiePreferencesLink } from "./CookieConsent";
import { Logo } from "@/components/brand/Logo";
import type { StoreSettings } from "@/lib/store/types";
import { IconArrowUpRight, IconLock, IconPackage, IconShield, IconZap } from "./StoreIcons";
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
          <div className="store-footer-socials">
            {safeHttpUrl(settings.social_links.instagram) && (
              <a href={safeHttpUrl(settings.social_links.instagram)!} target="_blank" rel="noopener noreferrer" className="store-footer-social-link">
                <span>Instagram</span>
                <IconArrowUpRight size={12} />
              </a>
            )}
            {safeHttpUrl(settings.social_links.tiktok) && (
              <a href={safeHttpUrl(settings.social_links.tiktok)!} target="_blank" rel="noopener noreferrer" className="store-footer-social-link">
                <span>TikTok</span>
                <IconArrowUpRight size={12} />
              </a>
            )}
            {safeHttpUrl(settings.social_links.youtube) && (
              <a href={safeHttpUrl(settings.social_links.youtube)!} target="_blank" rel="noopener noreferrer" className="store-footer-social-link">
                <span>YouTube</span>
                <IconArrowUpRight size={12} />
              </a>
            )}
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
                <li><Link href="/loja/produtos?tipo=fisico">Hardware & Periféricos</Link></li>
                <li><Link href="/loja/produtos?tipo=digital">Infoprodutos & Sistemas</Link></li>
                <li><Link href="/loja/produtos?tipo=shopee">Achados da Shopee</Link></li>
                <li><Link href="/loja/orcamentos">Sites, APIs & Orçamentos</Link></li>
              </>
            )}
            <li><Link href="/loja/produtos">Catálogo Completo</Link></li>
          </ul>
        </div>

        <div className="store-footer-col">
          <h5>Atendimento</h5>
          <ul>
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

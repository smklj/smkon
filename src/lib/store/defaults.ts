import type { StoreSettings } from "./types";
import { NO_PAYMENT_TERMS } from "../commerce/pricing.ts";

export function getDefaultStoreSettings(organizationId: string = "default"): StoreSettings {
  return {
    id: "default-settings",
    organization_id: organizationId,
    store_name: "SMKON Loja Oficial",
    store_tagline: "Achados inteligentes. Escolhas melhores.",
    logo_url: "/brand/smkon-logo-horizontal-gold.svg",
    hero_banners: [
      {
        id: "banner-hero-1",
        title: "Setup, periféricos e produtos digitais",
        subtitle: "Preço, frete e prazo à vista antes do carrinho. Devolução em até 7 dias após o recebimento.",
        badge_text: "Loja SMKON",
        cta_text: "Ver produtos",
        cta_href: "/loja/produtos",
        image_url: "/brand/hero-luxury-gold.jpg",
        active: true,
      },
      {
        id: "banner-hero-2",
        title: "Achados da Shopee",
        subtitle: "Produtos escolhidos pela SMKON e vendidos na Shopee. Links de afiliado: a SMKON pode receber comissão.",
        badge_text: "Shopee",
        cta_text: "Ver achados",
        cta_href: "/loja/produtos?tipo=afiliado",
        image_url: "/brand/demo-keyboard.jpg",
        active: true,
      },
      {
        id: "banner-hero-3",
        title: "Planilhas, sistemas e guias",
        subtitle: "Produtos digitais com acesso liberado depois da confirmação do pagamento.",
        badge_text: "Digital",
        cta_text: "Ver produtos digitais",
        cta_href: "/loja/produtos?tipo=digital",
        image_url: "/brand/demo-pdv.jpg",
        active: true,
      },
    ],
    announcement_bar: {
      enabled: true,
      text: "Devolução em até 7 dias após o recebimento",
      link: "/loja/trocas",
    },
    categories_nav: [
      { id: "cat-1", name: "Tecnologia & Setup", slug: "tecnologia", icon: "tech", description: "Hardware e acessórios de produtividade" },
      { id: "cat-2", name: "Periféricos", slug: "perifericos", icon: "tech", description: "Teclados, mouses, áudio e ergonomia" },
      { id: "cat-3", name: "Sistemas & PDV", slug: "sistemas", icon: "digital", description: "Softwares e soluções para operação" },
      { id: "cat-4", name: "Infoprodutos & Guias", slug: "infoprodutos", icon: "digital", badge: "Imediato", description: "Planilhas, modelos e materiais digitais" },
      { id: "cat-5", name: "Utilidades & Casa", slug: "utilidades", icon: "gadgets", description: "Praticidade selecionada para o dia a dia" },
    ],
    primary_color: "#B8964A",
    accent_color: "#80611F",
    support_email: "suporte@smkon.com.br",
    // Sem número real configurado, o link de WhatsApp não aparece (L0 P0-8).
    support_whatsapp: null,
    social_links: {
      instagram: "https://instagram.com/smkonlj",
      tiktok: "https://www.tiktok.com/@smkonlj",
      youtube: "https://www.youtube.com/@smkonlj",
      shopee: "https://shopee.com.br/shop/1938578227",
    },
    shipping_origin_cep: "01001000",
    free_shipping_min_cents: 24900, // Frete grátis acima de R$ 249,00
    is_store_active: true,
    updated_at: new Date().toISOString(),
    payment_terms: { ...NO_PAYMENT_TERMS },
  };
}

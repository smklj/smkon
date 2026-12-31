/**
 * Regra canônica de classificação de produtos Afiliados / Achados da Shopee vs. Venda Própria.
 * Módulo puro (sem rede, sem banco, sem alias "@/") compartilhado entre painel, vitrine, PDP,
 * card de produto, visualização rápida e guarda de checkout.
 */

export type AffiliateDetectInput = {
  fulfillment_mode?: string | null;
  source?: string | null;
  revenue_domain?: string | null;
  category?: string | null;
  affiliate_url?: string | null;
};

export type AffiliatePlatform =
  | "shopee"
  | "hotmart"
  | "kiwify"
  | "amazon"
  | "mercado_livre"
  | "shein"
  | "external";

export type AffiliatePlatformMeta = {
  platform: AffiliatePlatform;
  platformName: string;
  badgeLabel: string;
  ctaLabel: string;
  availabilityLabel: string;
  deliverySpec: string;
  disclosure: string;
  pdpNotice: string;
  quickViewAssurance: string;
  srNewTabHint: string;
};

export const AFFILIATE_COMMISSION_DISCLOSURE = "Link de afiliado: a SMKON pode receber comissão";

function normalizeLabel(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isShopeeCategoryName(category: string | null | undefined): boolean {
  const norm = normalizeLabel(category);
  return norm === "achados da shopee" || norm === "achados-da-shopee" || norm === "shopee";
}

function hostnameOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Retorna true se o produto deve operar em fluxo de redirecionamento externo (afiliado),
 * ocultando completamente carrinho interno, cálculo de frete e checkout próprio.
 */
export function isAffiliateProduct(product: AffiliateDetectInput): boolean {
  if (product.fulfillment_mode === "external_affiliate") return true;
  if (product.revenue_domain === "affiliate") return true;
  if (normalizeLabel(product.source) === "shopee") return true;
  if (isShopeeCategoryName(product.category)) return true;
  return false;
}

/** Resolve a plataforma externa do afiliado (Shopee, Hotmart, Kiwify, Amazon, etc.). */
export function resolveAffiliatePlatform(product: AffiliateDetectInput): AffiliatePlatform {
  const src = normalizeLabel(product.source);
  const host = hostnameOf(product.affiliate_url);

  if (
    src === "shopee" ||
    isShopeeCategoryName(product.category) ||
    host === "shp.ee" ||
    host.endsWith(".shp.ee") ||
    host.includes("shopee.")
  ) {
    return "shopee";
  }
  if (src === "hotmart" || host.includes("hotmart.")) return "hotmart";
  if (src === "kiwify" || host.includes("kiwify.")) return "kiwify";
  if (src === "amazon" || host.includes("amazon.") || host === "amzn.to") return "amazon";
  if (src === "mercado_livre" || host.includes("mercadolivre.") || host.includes("mercadolibre.")) {
    return "mercado_livre";
  }
  if (src === "shein" || host.includes("shein.")) return "shein";

  // Retrocompatibilidade: achados externos sem fonte específica continuam como Shopee.
  if (product.fulfillment_mode === "external_affiliate" && (!src || src === "smkon_store" || src === "manual")) {
    return "shopee";
  }

  return "external";
}

/** Metadados de UI (rótulo do botão, selo, aviso legal e entrega) para produtos de afiliado. */
export function affiliatePlatformMeta(product: AffiliateDetectInput): AffiliatePlatformMeta {
  const platform = resolveAffiliatePlatform(product);

  switch (platform) {
    case "shopee":
      return {
        platform: "shopee",
        platformName: "Shopee",
        badgeLabel: "Shopee",
        ctaLabel: "Ver na loja da Shopee",
        availabilityLabel: "Vendido e entregue pela Shopee",
        deliverySpec: "Pela Shopee, pelo vendedor do anúncio",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é vendido e entregue pela Shopee. A SMKON pode receber comissão se você comprar por este link. Preço, estoque, frete e garantia são do anúncio na Shopee.",
        quickViewAssurance: "Compra finalizada diretamente na Shopee",
        srNewTabHint: "(abre a loja da Shopee em nova aba)",
      };
    case "hotmart":
      return {
        platform: "hotmart",
        platformName: "Hotmart",
        badgeLabel: "Hotmart",
        ctaLabel: "Ver na loja oficial",
        availabilityLabel: "Oferta oficial na Hotmart",
        deliverySpec: "Entrega digital pela Hotmart",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este infoproduto é comercializado na plataforma oficial Hotmart. A SMKON pode receber comissão se você adquirir por este link. Preço, acesso e garantia são da página oficial.",
        quickViewAssurance: "Acesso finalizado na plataforma oficial Hotmart",
        srNewTabHint: "(abre a oferta na Hotmart em nova aba)",
      };
    case "kiwify":
      return {
        platform: "kiwify",
        platformName: "Kiwify",
        badgeLabel: "Kiwify",
        ctaLabel: "Ver na loja oficial",
        availabilityLabel: "Oferta oficial na Kiwify",
        deliverySpec: "Entrega digital pela Kiwify",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é comercializado na plataforma oficial Kiwify. A SMKON pode receber comissão se você adquirir por este link. Preço, acesso e garantia são da página oficial.",
        quickViewAssurance: "Acesso finalizado na plataforma oficial Kiwify",
        srNewTabHint: "(abre a oferta na Kiwify em nova aba)",
      };
    case "amazon":
      return {
        platform: "amazon",
        platformName: "Amazon",
        badgeLabel: "Amazon",
        ctaLabel: "Ver na loja oficial",
        availabilityLabel: "Vendido e entregue via Amazon",
        deliverySpec: "Pela Amazon, conforme o anúncio oficial",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é vendido na Amazon. A SMKON pode receber comissão se você comprar por este link. Preço, estoque, frete e garantia são do anúncio oficial na Amazon.",
        quickViewAssurance: "Compra finalizada diretamente na Amazon",
        srNewTabHint: "(abre a oferta na Amazon em nova aba)",
      };
    case "mercado_livre":
      return {
        platform: "mercado_livre",
        platformName: "Mercado Livre",
        badgeLabel: "Mercado Livre",
        ctaLabel: "Ver na loja oficial",
        availabilityLabel: "Vendido e entregue no Mercado Livre",
        deliverySpec: "Pelo Mercado Livre, conforme o anúncio",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é vendido no Mercado Livre. A SMKON pode receber comissão se você comprar por este link. Preço, estoque, frete e garantia são do anúncio oficial.",
        quickViewAssurance: "Compra finalizada no Mercado Livre",
        srNewTabHint: "(abre a oferta no Mercado Livre em nova aba)",
      };
    case "shein":
      return {
        platform: "shein",
        platformName: "Shein",
        badgeLabel: "Shein",
        ctaLabel: "Ver na loja oficial",
        availabilityLabel: "Vendido e entregue pela Shein",
        deliverySpec: "Pela Shein, conforme o anúncio",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é vendido na Shein. A SMKON pode receber comissão se você comprar por este link. Preço, estoque, frete e garantia são do anúncio oficial.",
        quickViewAssurance: "Compra finalizada diretamente na Shein",
        srNewTabHint: "(abre a oferta na Shein em nova aba)",
      };
    default:
      return {
        platform: "external",
        platformName: "Loja oficial",
        badgeLabel: "Afiliado",
        ctaLabel: "Acessar oferta",
        availabilityLabel: "Oferta externa de afiliado",
        deliverySpec: "Pela plataforma oficial do anúncio",
        disclosure: AFFILIATE_COMMISSION_DISCLOSURE,
        pdpNotice:
          "Este produto é vendido em uma loja parceira externa. A SMKON pode receber comissão se você comprar por este link. Preço, entrega e garantia são da loja oficial.",
        quickViewAssurance: "Compra finalizada na loja oficial parceira",
        srNewTabHint: "(abre a oferta em nova aba)",
      };
  }
}

/**
 * Classifica o produto em uma das 3 vitrines canônicas da loja:
 * - "afiliado" (Achados da Shopee / Afiliados)
 * - "digital" (Infoprodutos próprios)
 * - "fisico" (Produtos Físicos próprios)
 */
export function storefrontSectionFor(product: AffiliateDetectInput): "afiliado" | "digital" | "fisico" {
  if (isAffiliateProduct(product)) return "afiliado";
  if (product.fulfillment_mode === "internal_digital") return "digital";
  return "fisico";
}

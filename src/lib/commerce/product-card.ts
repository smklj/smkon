/**
 * O que o card de produto mostra (L2): selos, hierarquia de preço, disponibilidade, CTA e
 * a foto do hover. Uma regra só para a listagem, a home e a prateleira.
 *
 * Verdade comercial (L0): no máximo dois selos discretos; "-N%" só com "De/Por" real; Pix e
 * "sem juros" só com a condição configurada (src/lib/commerce/pricing.ts); estoque somado de
 * variações não vira "Últimas N unidades" (uma cor pode estar esgotada e outra não); link de
 * afiliado sempre diz que a SMKON pode receber comissão (CONAR, regra 7 do projeto).
 * Módulo puro, testado em tests/unit/store-product-card.test.ts.
 */

import { compareAtDiscountPercent, formatBRL, interestFreeOffer, pixPriceCents, type PaymentTerms } from "./pricing.ts";
import { describeStock, type StockState } from "./stock.ts";
import {
  AFFILIATE_COMMISSION_DISCLOSURE,
  affiliatePlatformMeta,
  isAffiliateProduct,
} from "./affiliate.ts";

export const AFFILIATE_DISCLOSURE = AFFILIATE_COMMISSION_DISCLOSURE;

/** Resumo das variações ativas, montado pelo repositório na listagem. */
export type VariantSummary = {
  count: number;
  inStockCount: number;
  minPriceCents: number;
  maxPriceCents: number;
};

export type ProductCardInput = {
  name: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  image_urls: string[];
  fulfillment_mode: "internal_physical" | "internal_digital" | "external_affiliate";
  source?: string | null;
  revenue_domain?: string | null;
  category?: string | null;
  affiliate_url?: string | null;
  track_inventory: boolean;
  stock_quantity: number;
  is_featured: boolean;
  is_new_arrival: boolean;
  variant_option_names: string[];
  variant_summary?: VariantSummary | null;
};

export type CardBadgeTone = "neutral" | "ink" | "muted" | "affiliate";
export type CardBadge = { label: string; tone: CardBadgeTone };

export type CardCta =
  | { kind: "add"; label: string }
  | { kind: "choose"; label: string }
  | { kind: "affiliate"; label: string; srHint: string }
  | { kind: "unavailable"; label: string }
  | { kind: "demo"; label: string };

export type ProductCardModel = {
  badges: CardBadge[];
  /** Preço principal (o menor, quando as variações variam de preço). */
  priceCents: number;
  /** "A partir de" antes do preço quando as variações têm preços diferentes. */
  priceFrom: boolean;
  compareAtCents: number | null;
  discountPercent: number | null;
  /** "R$ 465,55 no Pix" — só com desconto Pix configurado e cobrado. */
  pixLine: string | null;
  /** "ou 10x de R$ 48,90 sem juros" — só com parcelamento configurado. */
  installmentsLine: string | null;
  availability: { state: StockState | "options"; label: string };
  cta: CardCta;
  /** Segunda foto para o hover (desktop). null quando o produto só tem uma. */
  hoverImage: string | null;
  affiliateDisclosure: string | null;
  /** Texto do leitor de tela com preço e condição, sem depender da tipografia partida. */
  accessiblePrice: string;
};

function optionsLabel(names: readonly string[]): string {
  const lower = names.map((n) => n.toLocaleLowerCase("pt-BR"));
  if (lower.length === 1) return `Escolha ${lower[0]}`;
  return `Escolha ${lower.slice(0, -1).join(", ")} e ${lower[lower.length - 1]}`;
}

export function describeProductCard(
  product: ProductCardInput,
  terms: PaymentTerms,
  options: { isDemo?: boolean } = {},
): ProductCardModel {
  const isAffiliate = isAffiliateProduct(product);
  const affiliateMeta = isAffiliate ? affiliatePlatformMeta(product) : null;
  const isDigital = !isAffiliate && product.fulfillment_mode === "internal_digital";
  const withVariants = product.variant_option_names.length > 0;
  const summary = withVariants ? product.variant_summary ?? null : null;

  // Preço: com resumo de variações, vale o preço das variações (é o que a PDP e o carrinho cobram).
  // Preços diferentes → "A partir de" o menor, sem "De/Por" (o "De" não vale para todas). Todas
  // com o mesmo preço → esse preço; "De/Por" só se ele for o próprio preço base do produto.
  const hasSummary = summary !== null && summary.count > 0;
  const priceFrom = hasSummary && summary!.minPriceCents < summary!.maxPriceCents;
  const priceCents = hasSummary ? summary!.minPriceCents : product.price_cents;
  const compareApplies = !hasSummary || (!priceFrom && summary!.minPriceCents === product.price_cents);
  const discountPercent = compareApplies ? compareAtDiscountPercent(product.compare_at_price_cents, priceCents) : null;
  const compareAtCents = discountPercent !== null ? product.compare_at_price_cents : null;

  const pix = isAffiliate || priceFrom ? null : pixPriceCents(priceCents, terms);
  const installments = isAffiliate ? null : interestFreeOffer(priceCents, terms);

  // Disponibilidade.
  const stock = describeStock(product);
  let soldOut = isAffiliate ? false : stock.state === "out";
  let availability: ProductCardModel["availability"];
  if (withVariants && !isAffiliate) {
    // Com resumo, vale o das variações; sem ele (falha de leitura), o total somado pelo gatilho.
    soldOut = summary ? summary.inStockCount === 0 : soldOut;
    availability = soldOut
      ? { state: "out", label: "Esgotado" }
      : { state: "options", label: optionsLabel(product.variant_option_names) };
  } else if (isAffiliate && affiliateMeta) {
    availability = { state: "external", label: affiliateMeta.availabilityLabel };
  } else if (isDigital) {
    availability = { state: "digital", label: "Acesso liberado após o pagamento" };
  } else {
    availability = { state: stock.state, label: stock.label };
  }

  // Selos: um de tipo (digital/afiliado) + um comercial (esgotado > desconto > novo > destaque).
  const badges: CardBadge[] = [];
  if (isAffiliate && affiliateMeta) badges.push({ label: affiliateMeta.badgeLabel, tone: "affiliate" });
  else if (isDigital) badges.push({ label: "Digital", tone: "neutral" });
  if (soldOut) badges.push({ label: "Esgotado", tone: "muted" });
  else if (discountPercent !== null) badges.push({ label: `-${discountPercent}%`, tone: "ink" });
  else if (product.is_new_arrival) badges.push({ label: "Novo", tone: "neutral" });
  else if (product.is_featured && badges.length === 0) badges.push({ label: "Destaque", tone: "neutral" });

  let cta: CardCta;
  if (isAffiliate && affiliateMeta) {
    cta = { kind: "affiliate", label: affiliateMeta.ctaLabel, srHint: affiliateMeta.srNewTabHint };
  } else if (options.isDemo) cta = { kind: "demo", label: "Demonstração" };
  else if (soldOut) cta = { kind: "unavailable", label: "Esgotado" };
  else if (withVariants) cta = { kind: "choose", label: "Escolher opções" };
  else cta = { kind: "add", label: "Adicionar ao carrinho" };

  const second = product.image_urls[1];
  const hoverImage = second && second !== product.image_urls[0] ? second : null;

  const pixLine = pix !== null ? `${formatBRL(pix)} no Pix` : null;
  const installmentsLine = installments
    ? `ou ${installments.count}x de ${formatBRL(installments.installmentCents)} sem juros`
    : null;

  const accessiblePrice = [
    priceFrom ? `A partir de ${formatBRL(priceCents)}` : `Preço ${formatBRL(priceCents)}`,
    compareAtCents !== null ? `antes ${formatBRL(compareAtCents)}, ${discountPercent}% de desconto` : null,
    pixLine,
    installmentsLine,
  ]
    .filter(Boolean)
    .join(". ");

  return {
    badges,
    priceCents,
    priceFrom,
    compareAtCents,
    discountPercent,
    pixLine,
    installmentsLine,
    availability,
    cta,
    hoverImage,
    affiliateDisclosure: isAffiliate ? AFFILIATE_DISCLOSURE : null,
    accessiblePrice,
  };
}

/** Monta o resumo a partir das linhas de `product_variants` (só ativas contam). */
export function summarizeVariants(
  basePriceCents: number,
  trackInventory: boolean,
  rows: ReadonlyArray<{ price_cents: number | null; stock_quantity: number; is_active: boolean }>,
): VariantSummary | null {
  const active = rows.filter((r) => r.is_active);
  if (active.length === 0) return null;
  const prices = active.map((r) => (r.price_cents ?? basePriceCents));
  return {
    count: active.length,
    inStockCount: trackInventory ? active.filter((r) => Number.isFinite(r.stock_quantity) && r.stock_quantity > 0).length : active.length,
    minPriceCents: Math.min(...prices),
    maxPriceCents: Math.max(...prices),
  };
}

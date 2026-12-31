import { NextResponse } from "next/server";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { absoluteUrl, storeSiteUrl } from "@/lib/store/seo";
import { describeStock } from "@/lib/commerce/stock";
import { isAffiliateProduct } from "@/lib/commerce/affiliate";
import { hasVariants } from "@/lib/commerce/variants";

export const dynamic = "force-dynamic";

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Feed XML RSS 2.0 compatível com Google Merchant Center / Google Shopping / Performance Max. */
export async function GET() {
  const base = storeSiteUrl();
  const [settings, catalog] = await Promise.all([
    getStoreSettings(),
    listStoreProducts({ limit: 500 }),
  ]);

  const items = catalog.source === "live"
    ? catalog.products.filter(
        (p) => !isAffiliateProduct(p) && p.price_cents > 0 && !p.id.startsWith("demo-"),
      )
    : [];

  const xmlItems = items
    .map((p) => {
      const link = `${base}/loja/produtos/${encodeURIComponent(p.slug)}`;
      const img = absoluteUrl(base, p.image_urls[0]) ?? `${base}/brand/og-store.jpg`;
      const withVars = hasVariants(p.variant_option_names) && p.variant_summary;
      const effectivePriceCents = withVars ? p.variant_summary!.minPriceCents : p.price_cents;
      const stock = describeStock(p);
      const inStock = withVars ? p.variant_summary!.inStockCount > 0 : stock.purchasable;
      const availability = inStock ? "in_stock" : "out_of_stock";
      const price = `${(effectivePriceCents / 100).toFixed(2)} BRL`;
      const salePrice =
        !withVars && p.compare_at_price_cents && p.compare_at_price_cents > effectivePriceCents
          ? { regular: `${(p.compare_at_price_cents / 100).toFixed(2)} BRL`, sale: price }
          : null;
      const desc = (p.short_description || p.description || p.name).replace(/\s+/g, " ").trim().slice(0, 4000);
      const validGtin = p.gtin_ean && /^[0-9]{8,14}$/.test(p.gtin_ean) ? p.gtin_ean : null;

      return [
        "    <item>",
        `      <g:id>${xmlEscape(p.sku || p.id)}</g:id>`,
        `      <g:title>${xmlEscape(p.name.slice(0, 150))}</g:title>`,
        `      <g:description>${xmlEscape(desc)}</g:description>`,
        `      <g:link>${xmlEscape(link)}</g:link>`,
        `      <g:image_link>${xmlEscape(img)}</g:image_link>`,
        `      <g:availability>${availability}</g:availability>`,
        `      <g:price>${salePrice ? salePrice.regular : price}</g:price>`,
        ...(salePrice ? [`      <g:sale_price>${salePrice.sale}</g:sale_price>`] : []),
        `      <g:condition>new</g:condition>`,
        `      <g:brand>${xmlEscape(p.brand?.trim() || settings.store_name)}</g:brand>`,
        ...(validGtin ? [`      <g:gtin>${xmlEscape(validGtin)}</g:gtin>`] : [`      <g:identifier_exists>no</g:identifier_exists>`]),
        `      <g:product_type>${xmlEscape(p.category)}</g:product_type>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>${xmlEscape(settings.store_name)}</title>
    <link>${xmlEscape(base)}</link>
    <description>${xmlEscape(settings.store_tagline || settings.store_name)}</description>
${xmlItems}
  </channel>
</rss>`;

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=900, stale-while-revalidate=1800",
    },
  });
}

import { NextResponse } from "next/server";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { absoluteUrl, storeSiteUrl } from "@/lib/store/seo";
import { describeStock } from "@/lib/commerce/stock";

export const dynamic = "force-dynamic";

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Feed CSV compatível com Meta Commerce Manager (Instagram Shop / Facebook Ads Advantage+). */
export async function GET() {
  const base = storeSiteUrl();
  const [settings, catalog] = await Promise.all([
    getStoreSettings(),
    listStoreProducts({ limit: 500 }),
  ]);

  const items = catalog.source === "live"
    ? catalog.products.filter(
        (p) => p.fulfillment_mode !== "external_affiliate" && p.price_cents > 0 && !p.id.startsWith("demo-"),
      )
    : [];

  const header = [
    "id",
    "title",
    "description",
    "availability",
    "condition",
    "price",
    "sale_price",
    "link",
    "image_link",
    "brand",
    "gtin",
    "product_type",
  ].join(",");

  const rows = items.map((p) => {
    const link = `${base}/loja/produtos/${encodeURIComponent(p.slug)}`;
    const img = absoluteUrl(base, p.image_urls[0]) ?? `${base}/brand/og-store.jpg`;
    const stock = describeStock(p);
    const hasSale = Boolean(p.compare_at_price_cents && p.compare_at_price_cents > p.price_cents);
    const regularPrice = `${((hasSale ? p.compare_at_price_cents! : p.price_cents) / 100).toFixed(2)} BRL`;
    const salePrice = hasSale ? `${(p.price_cents / 100).toFixed(2)} BRL` : "";
    const desc = (p.short_description || p.description || p.name).replace(/\s+/g, " ").trim().slice(0, 4000);

    return [
      p.sku || p.id,
      p.name.slice(0, 150),
      desc,
      stock.purchasable ? "in stock" : "out of stock",
      "new",
      regularPrice,
      salePrice,
      link,
      img,
      p.brand?.trim() || settings.store_name,
      p.gtin_ean ?? "",
      p.category,
    ]
      .map(csvCell)
      .join(",");
  });

  return new NextResponse([header, ...rows].join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'inline; filename="smkon-meta-catalog.csv"',
      "Cache-Control": "public, max-age=900, stale-while-revalidate=1800",
    },
  });
}

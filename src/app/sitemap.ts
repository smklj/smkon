import type { MetadataRoute } from "next";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { buildStoreSitemap, isStoreIndexable, storeSiteUrl } from "@/lib/store/seo";

export const dynamic = "force-dynamic";

const PAGE = 100;
/** 50 páginas × 100 = 5.000 produtos; o limite de um sitemap é 50.000 URLs. */
const MAX_PAGES = 50;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Loja fora do índice (STORE_NOINDEX=1): sitemap vazio, coerente com o robots.
  if (!isStoreIndexable()) return [];

  const base = storeSiteUrl();
  const settings = await getStoreSettings();

  // Só catálogo real: demo ou banco fora do ar não geram URL de produto.
  const products: Array<{ id: string; slug: string; updated_at: string | null }> = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { products: batch, total, source } = await listStoreProducts({ limit: PAGE, offset: page * PAGE });
    if (source !== "live") break;
    products.push(...batch.map((p) => ({ id: p.id, slug: p.slug, updated_at: p.updated_at })));
    if (batch.length < PAGE || products.length >= total) break;
  }

  return buildStoreSitemap(base, {
    products,
    categorySlugs: settings.categories_nav.map((c) => c.slug),
  });
}

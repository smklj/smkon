/**
 * Invalidação determinística de cache entre Painel Admin, Checkout, Webhooks e Storefront.
 * Toda escrita que afeta catálogo, preço, estoque, cupom ou configuração chama esta porta única.
 */
import { revalidatePath } from "next/cache";

export function revalidateStorefront(options: { slugs?: ReadonlyArray<string | null | undefined>; includeSitemap?: boolean } = {}): void {
  revalidatePath("/", "page");
  revalidatePath("/loja", "layout");
  revalidatePath("/loja", "page");
  revalidatePath("/loja/produtos", "page");
  revalidatePath("/loja/suporte", "page");
  revalidatePath("/api/store/products");
  revalidatePath("/api/store/feeds/google-merchant.xml");
  revalidatePath("/api/store/feeds/meta-catalog.csv");

  if (options.slugs) {
    const unique = new Set(
      options.slugs
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter((s) => s.length > 0),
    );
    for (const slug of unique) {
      revalidatePath(`/loja/produtos/${slug}`, "page");
    }
  }

  if (options.includeSitemap) {
    revalidatePath("/sitemap.xml");
  }
}

import type { Metadata } from "next";
import { isStoreIndexable, storeHomeTitle, storeSiteUrl } from "./seo.ts";

/**
 * Metadados comuns da loja (L6). O layout raiz do app é `noindex` (painel, studio etc.) e,
 * pela fusão rasa de metadados do Next, a loja herdava isso: nenhuma página da vitrine era
 * indexável apesar do sitemap. Aqui a loja declara a própria política.
 */
export function storeRobots(index = true): NonNullable<Metadata["robots"]> {
  if (!isStoreIndexable()) return { index: false, follow: false };
  if (!index) return { index: false, follow: true };
  return { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } };
}

export function storeBaseMetadata(storeName: string): Metadata {
  const description =
    "Tecnologia, periféricos, produtos digitais e achados da Shopee com preço, prazo e condições à vista.";
  const homeTitle = storeHomeTitle(storeName);
  const siteUrl = storeSiteUrl();
  const defaultOgImage = `${siteUrl}/brand/og-store.jpg`;
  return {
    metadataBase: new URL(siteUrl),
    title: { default: homeTitle, template: `%s | ${storeName}` },
    description,
    robots: storeRobots(true),
    openGraph: {
      siteName: storeName,
      locale: "pt_BR",
      type: "website",
      title: homeTitle,
      description,
      images: [{ url: defaultOgImage, width: 1200, height: 630, alt: storeName }],
    },
    twitter: {
      card: "summary_large_image",
      title: homeTitle,
      description,
      images: [defaultOgImage],
    },
  };
}

/** Página de transação ou área pessoal: fora do índice, links seguidos não importam. */
export const PRIVATE_PAGE_ROBOTS: NonNullable<Metadata["robots"]> = { index: false, follow: false };

/** Open Graph de página da loja: o objeto do filho substitui o do layout inteiro (fusão rasa). */
export function storeOpenGraph(
  storeName: string,
  og: { title: string; description?: string; url: string; images?: Array<{ url: string; width?: number; height?: number; alt?: string }> },
): NonNullable<Metadata["openGraph"]> {
  const defaultImages = [{ url: `${storeSiteUrl()}/brand/og-store.jpg`, width: 1200, height: 630, alt: storeName }];
  return {
    siteName: storeName,
    locale: "pt_BR",
    type: "website",
    ...og,
    images: og.images && og.images.length > 0 ? og.images : defaultImages,
  };
}

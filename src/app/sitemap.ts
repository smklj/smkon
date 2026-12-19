import type { MetadataRoute } from "next";
import { listStoreProducts } from "@/lib/store/repository";

export const dynamic = "force-dynamic";

function siteBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev";
  return raw.replace(/\/+$/, "");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteBaseUrl();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${baseUrl}/loja/produtos`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/loja/orcamentos`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/loja/suporte`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${baseUrl}/loja/rastrear`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${baseUrl}/loja/termos`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}/loja/privacidade`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}/loja/trocas`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const { products } = await listStoreProducts({ limit: 100 });
  const productRoutes: MetadataRoute.Sitemap = products
    .filter((p) => p.slug && !p.id.startsWith("demo-"))
    .map((p) => ({
      url: `${baseUrl}/loja/produtos/${p.slug}`,
      lastModified: p.updated_at ? new Date(p.updated_at) : now,
      changeFrequency: "weekly",
      priority: 0.75,
    }));

  return [...staticRoutes, ...productRoutes];
}

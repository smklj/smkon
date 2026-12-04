import type { MetadataRoute } from "next";

function siteBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev";
  return raw.replace(/\/+$/, "");
}

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteBaseUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/loja",
          "/loja/produtos",
          "/loja/orcamentos",
          "/loja/rastrear",
          "/loja/termos",
          "/loja/privacidade",
          "/loja/trocas",
        ],
        disallow: [
          "/painel",
          "/admin",
          "/api/",
          "/login",
          "/auth/",
          "/agentes",
          "/aprovacoes",
          "/financeiro",
          "/studio",
          "/midia",
          "/audiencia",
          "/calendario",
          "/produtos",
          "/conta",
          "/convite",
          "/loja/checkout",
          "/loja/carrinho",
          "/loja/pedido/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

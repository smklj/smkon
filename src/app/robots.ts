import type { MetadataRoute } from "next";
import { isStoreIndexable, storeSiteUrl } from "@/lib/store/seo";

// Lido por requisição: STORE_NOINDEX e a URL pública vêm do ambiente do Worker, não do build.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = storeSiteUrl();
  // STORE_NOINDEX=1 (ambiente de teste com domínio público): nada é rastreado.
  if (!isStoreIndexable()) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/loja"],
        // Área logada, API e páginas de transação. Listagem com busca/filtro não é bloqueada aqui:
        // ela leva `noindex, follow`, e o robô precisa conseguir ler a página para ver isso.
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

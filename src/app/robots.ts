import type { MetadataRoute } from "next";
import { isStoreIndexable, storeSiteUrl } from "@/lib/store/seo";

// Lido por requisição: STORE_NOINDEX vem do ambiente do Worker (a URL pública é fixada no build).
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
        // Área logada e API. Listagem com busca/filtro não é bloqueada aqui:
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
        ],
        // Carrinho, checkout e pedido NÃO entram aqui: levam `noindex, nofollow` na página, e uma
        // URL bloqueada no robots.txt nunca tem o noindex lido (link de pedido em e-mail podia
        // aparecer no índice sem conteúdo). Revisão do L6.
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

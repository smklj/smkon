import { NextResponse, type NextRequest } from "next/server";
import { listStoreProducts } from "@/lib/store/repository";
import { isRejectedQuery, parseCatalogFilters, toListOptions } from "@/lib/commerce/catalog-filters";

/**
 * Catálogo público. Os filtros têm a mesma leitura da página `/loja/produtos`
 * (`parseCatalogFilters`), então o "Ver N resultados" do drawer bate com o que a página mostra.
 * `limite`/`offset` continuam para a busca do cabeçalho e os favoritos.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const filters = parseCatalogFilters(searchParams);
  const rawLimit = Number(searchParams.get("limite") || 24);
  const rawOffset = Number(searchParams.get("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(60, Math.round(rawLimit))) : 24;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.round(rawOffset)) : 0;

  // Termo que não sobrevive ao saneamento ("((", "%%") é busca sem resultado, não "sem busca".
  if (isRejectedQuery(searchParams.get("q"))) {
    return NextResponse.json({ products: [], total: 0, source: "live" }, { headers: { "Cache-Control": "no-store" } });
  }

  const result = await listStoreProducts({
    ...toListOptions(filters, limit),
    newArrival: searchParams.get("novidades") === "true",
    offset: searchParams.has("offset") ? offset : (filters.page - 1) * limit,
  });

  // Só catálogo de verdade vai para cache; falha momentânea do banco não fica presa na borda.
  const cacheable = result.source === "live" || result.source === "demo";
  const publicProducts = result.products.map(({ score: _score, ...product }) => {
    void _score;
    return product;
  });
  return NextResponse.json(
    { ...result, products: publicProducts },
    { headers: { "Cache-Control": cacheable ? "public, max-age=30, s-maxage=60" : "no-store" } },
  );
}

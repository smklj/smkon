// L7 — catálogo de agora para a recuperação de sacola (mesma leitura da conferência do L3).
import { getCartCatalog } from "@/lib/store/repository";
import type { CatalogLoader } from "@/lib/store/cart-recovery-service";

export const loadRecoveryCatalog: CatalogLoader = async (productIds) => {
  const catalog = await getCartCatalog(productIds);
  return { products: catalog.products, available: catalog.source !== "unavailable" };
};

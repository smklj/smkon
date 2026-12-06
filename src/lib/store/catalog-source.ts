/**
 * De onde vem o catálogo exibido (L0, P0-1). O catálogo de demonstração só aparece quando
 * alguém liga de propósito (`STORE_DEMO_CATALOG=1`) ou no `next dev`. Em produção, sem
 * produto publicado, a loja mostra um estado vazio honesto; com erro de banco, um estado de
 * erro com nova tentativa. Nunca produto inventado.
 *
 * Decisão desta rodada: opt-in explícito em vez de `SMKON_ENV !== "production"`, porque
 * `SMKON_ENV` é opcional no Worker e, sem ela, a regra antiga voltaria a mostrar o demo.
 */

export type CatalogSource = "live" | "demo" | "empty" | "unavailable";

export type CatalogFailure = "no_client" | "query_error" | "no_rows";

export function isDemoCatalogEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const flag = env.STORE_DEMO_CATALOG?.trim().toLowerCase();
  if (flag === "0" || flag === "false") return false;
  if (flag === "1" || flag === "true") return true;
  return env.NODE_ENV === "development";
}

/** Para onde vai a vitrine quando o banco não devolveu produto. */
export function fallbackCatalogSource(failure: CatalogFailure, demoEnabled: boolean): Exclude<CatalogSource, "live"> {
  if (demoEnabled) return "demo";
  return failure === "no_rows" ? "empty" : "unavailable";
}

export function isDemoProductId(id: string): boolean {
  return id.startsWith("demo-");
}

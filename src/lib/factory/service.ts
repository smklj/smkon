/**
 * Fábrica de Reels · R2 — caso de uso "roteiro do produto" (servidor).
 *
 * Busca o produto, as evidências dele e os padrões de gancho das referências do
 * workspace e passa para o planejador puro (script.ts). Nada é gravado: o roteiro
 * volta para o editor, que monta o vídeo; salvar e publicar seguem as regras de
 * sempre (conferência dos vínculos no servidor e aprovação da versão exata).
 */
import { getProduct, listEvidence, type SupabaseClient } from "@/lib/products/repository";
import { listReferenceHookTags } from "@/lib/references/repository";
import { HOOK_TAGS, type HookTag } from "@/lib/references/types";
import type { BindingData } from "@/lib/scene/bindings";
import type { ScriptRequest } from "./schema";
import {
  planReelsScript,
  scriptBindingData,
  timeScript,
  type ReelsScript,
  type ScriptEvidence,
  type ScriptProduct,
  type TimedScript,
} from "./script";

export { parseScriptRequest, type ScriptRequest } from "./schema";

export type ScriptResult = { script: ReelsScript; timed: TimedScript; bindingData: BindingData };

export async function buildProductScript(supabase: SupabaseClient, organizationId: string, request: ScriptRequest, now = new Date()): Promise<ScriptResult | null> {
  const product = await getProduct(supabase, organizationId, request.productId);
  if (!product) return null;
  const [rows, references] = await Promise.all([
    listEvidence(supabase, organizationId, product.id),
    listReferenceHookTags(supabase, organizationId),
  ]);
  const scriptProduct: ScriptProduct = {
    id: product.id,
    name: product.name,
    currency: product.currency,
    status: product.status,
    revenueDomain: product.revenue_domain,
  };
  const evidence: ScriptEvidence[] = rows.map((row) => ({
    id: row.id,
    productId: product.id,
    kind: row.kind,
    value: row.value,
    sourceUrl: row.source_url,
    observedAt: row.observed_at,
    reviewStatus: row.review_status,
    claim: row.claim,
  }));
  const known = new Set<string>(HOOK_TAGS);
  const script = planReelsScript({
    product: scriptProduct,
    evidence,
    references: references.map((ref) => ({
      tags: ref.tags.filter((tag): tag is HookTag => known.has(tag)),
      sameProduct: ref.productId === product.id,
    })),
    ...(request.pattern ? { pattern: request.pattern } : {}),
    ...(request.publishOn ? { publishOn: request.publishOn } : {}),
    now,
  });
  return {
    script,
    timed: timeScript(script, request.duration),
    bindingData: scriptBindingData(scriptProduct, evidence.filter((item) => item.reviewStatus === "verified")),
  };
}

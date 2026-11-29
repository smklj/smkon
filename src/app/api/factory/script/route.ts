import { NextResponse } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { readContentJson } from "@/lib/content/schema";
import { canEditContent } from "@/lib/content/service";
import { buildProductScript, parseScriptRequest } from "@/lib/factory/service";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";

/**
 * Fábrica de Reels R2 · roteiro automático do produto, por regras (sem modelo, sem custo).
 * POST { productId, duration, pattern?, publishOn? } → { script, timed, bindingData }.
 * Só leitura: nada é gravado, aprovado nem publicado aqui.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return jsonError(401, "not_authenticated", "Não autenticado.");

    const input = parseScriptRequest(await readContentJson(request));
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return jsonError(409, "no_workspace", "Workspace ainda não criado.");
    if (!canEditContent(workspace.role)) return jsonError(403, "forbidden", "Seu papel não permite criar conteúdo.");

    const result = await buildProductScript(supabase, workspace.organizationId, input);
    if (!result) return jsonError(404, "not_found", "Produto não encontrado neste workspace.");
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toErrorResponse("api.factory.script", error, "Não foi possível montar o roteiro.");
  }
}

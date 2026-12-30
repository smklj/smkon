import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { approveExactVersion } from "@/lib/content/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { isUuid } from "@/lib/validation/fields";

/**
 * Aprovação humana da versão exata.
 * O cliente envia o hash da versão que o revisor viu; o banco só aprova se o
 * conteúdo atual tiver exatamente esse hash (public.approve_content).
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return jsonError(401, "not_authenticated", "Não autenticado.");

    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return jsonError(404, "workspace_not_found", "Workspace não encontrado.");

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "invalid_input", "Corpo da requisição inválido.");
    }

    const contentId =
      body && typeof body === "object" && !Array.isArray(body) && typeof (body as Record<string, unknown>).id === "string"
        ? String((body as Record<string, unknown>).id)
        : "";
    if (isUuid(contentId)) {
      const { data: owned } = await supabase
        .from("content_items")
        .select("id")
        .eq("id", contentId)
        .eq("organization_id", workspace.organizationId)
        .maybeSingle();
      if (!owned) return jsonError(404, "not_found", "Conteúdo não encontrado no workspace ativo.");
    }

    // Validação (id e hash) → 400 invalid_input pela ValidationError; depois RPC e releitura.
    const data = await approveExactVersion(supabase, body);
    return NextResponse.json({ id: data.id, item: data });
  } catch (error) {
    return toErrorResponse("api.content.approve", error, "Não foi possível aprovar o conteúdo.");
  }
}

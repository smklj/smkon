import { NextResponse } from "next/server";
import { readContentJson } from "@/lib/content/schema";
import { canEditContent } from "@/lib/content/service";
import { cancelRender, listRenders, RenderUnavailableError, requestRender } from "@/lib/factory/render-service";
import { jsonError, toErrorResponse, ValidationError } from "@/lib/http/errors";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { isUuid } from "@/lib/validation/fields";

/**
 * Fábrica de Reels R6 · render do MP4 sem pessoa.
 * GET ?contentItemId= → últimos renders da peça (link de download nos prontos).
 * POST { contentItemId, contentHash } → pede o render da versão salva (owner/admin).
 * DELETE ?id= → cancela um pedido que ainda está na fila.
 * Quem gera o MP4 é o worker do GitHub Actions. Nada é publicado aqui.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };
const HASH = /^[0-9a-f]{64}$/;

function unavailableResponse() {
  return jsonError(503, "render_unavailable", "O render no servidor ainda não está ativo neste ambiente (migration da R6 pendente).");
}

async function session() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase, workspace: null, response: jsonError(401, "not_authenticated", "Não autenticado.") };
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { supabase, workspace: null, response: jsonError(409, "no_workspace", "Workspace ainda não criado.") };
  return { supabase, workspace, response: null };
}

export async function GET(request: Request) {
  try {
    const contentItemId = new URL(request.url).searchParams.get("contentItemId");
    if (!isUuid(contentItemId)) throw new ValidationError("Informe a peça (contentItemId).");
    const { supabase, workspace, response } = await session();
    if (response) return response;
    const renders = await listRenders(supabase, workspace!.organizationId, contentItemId as string);
    return NextResponse.json({ renders }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof RenderUnavailableError) return unavailableResponse();
    return toErrorResponse("api.factory.render.list", error, "Não foi possível carregar os renders.");
  }
}

export async function POST(request: Request) {
  try {
    const body = await readContentJson(request);
    const { contentItemId, contentHash } = body as { contentItemId?: unknown; contentHash?: unknown };
    if (!isUuid(contentItemId)) throw new ValidationError("Informe a peça (contentItemId).");
    if (typeof contentHash !== "string" || !HASH.test(contentHash)) throw new ValidationError("Versão inválida.");
    const { supabase, workspace, response } = await session();
    if (response) return response;
    if (!canEditContent(workspace!.role)) return jsonError(403, "forbidden", "Só owner ou admin pede render.");
    const render = await requestRender(supabase, contentItemId as string, contentHash);
    return NextResponse.json({ render }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof RenderUnavailableError) return unavailableResponse();
    return toErrorResponse("api.factory.render.request", error, "Não foi possível pedir o render.");
  }
}

export async function DELETE(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!isUuid(id)) throw new ValidationError("Informe o render (id).");
    const { supabase, response } = await session();
    if (response) return response;
    const render = await cancelRender(supabase, id as string);
    return NextResponse.json({ render }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof RenderUnavailableError) return unavailableResponse();
    return toErrorResponse("api.factory.render.cancel", error, "Não foi possível cancelar o render.");
  }
}

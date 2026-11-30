import { NextResponse } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { listMedia } from "@/lib/media/repository";
import { licenseStatus, licenseValidUntil, todayInBrazil } from "@/lib/media/types";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";

const SELECTOR_PAGE_SIZE = 200;

/**
 * Mídia não arquivada do workspace, com o estado da licença (para o seletor do Content Studio).
 * Paginada por cursor (?cursor=): 200 por página, como o limite fixo anterior.
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return jsonError(401, "not_authenticated", "Não autenticado.");
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return NextResponse.json({ items: [] });
    const today = todayInBrazil();
    const params = new URL(request.url).searchParams;
    // ?signed=1: o editor de camadas mostra miniaturas (URLs assinadas de 10 min).
    const signUrls = params.get("signed") === "1";
    const media = await listMedia(supabase, workspace.organizationId, {
      cursor: params.get("cursor"),
      pageSize: SELECTOR_PAGE_SIZE,
      signUrls,
    });
    return NextResponse.json(
      {
        nextCursor: media.nextCursor,
        items: media.items.map((asset) => {
          const status = licenseStatus(asset.licenses, today);
          return {
            id: asset.id,
            name: asset.original_name,
            kind: asset.kind,
            licenseStatus: status,
            // Último dia da licença válida (null = sem prazo): a Fábrica R5 confere o dia da publicação.
            ...(status === "valid" ? { licenseUntil: licenseValidUntil(asset.licenses, today) } : {}),
            ...(signUrls ? { mimeType: asset.mime_type, url: asset.signedUrl } : {}),
          };
        }),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse("api.media.get", error, "Não foi possível carregar a mídia.");
  }
}

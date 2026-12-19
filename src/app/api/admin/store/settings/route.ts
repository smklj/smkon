import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { getStoreSettings, saveStoreSettings } from "@/lib/store/repository";
import { parseStoreSettingsPatch } from "@/lib/commerce/store-settings";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { recordAdminAudit } from "@/lib/admin/audit";
import { inspectStoreProviders } from "@/lib/readiness/store-checks";

async function authContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  if (!isAdmin) return { response: jsonError(403, "forbidden", "Acesso restrito a administradores.") } as const;

  return { supabase, workspace, userId: user.id } as const;
}

export async function GET() {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const settings = await getStoreSettings(ctx.workspace.organizationId);
    const providers = inspectStoreProviders(process.env);
    return NextResponse.json({ settings, providers });
  } catch (err) {
    return toErrorResponse("api.admin.store.settings.get", err, "Falha ao carregar configurações da loja.");
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body: unknown = await request.json().catch(() => null);
    const parsed = parseStoreSettingsPatch(body);
    if (!parsed.ok) {
      const firstMsg = Object.values(parsed.errors)[0] || "Dados inválidos.";
      return NextResponse.json(
        { error: firstMsg, code: "invalid_input", fieldErrors: parsed.errors },
        { status: 400 },
      );
    }

    const before = await getStoreSettings(ctx.workspace.organizationId);
    const updated = await saveStoreSettings(ctx.workspace.organizationId, {
      ...parsed.value,
      updated_by: ctx.userId,
    });

    const serviceClient = createServiceClient();
    if (serviceClient) {
      await recordAdminAudit(serviceClient, {
        organizationId: ctx.workspace.organizationId,
        actorId: ctx.userId,
        action: "UPDATE",
        tableName: "store_settings",
        recordId: ctx.workspace.organizationId,
        oldData: before,
        newData: updated,
      });
    }

    revalidateStorefront({ includeSitemap: true });

    return NextResponse.json({ settings: updated, providers: inspectStoreProviders(process.env) });
  } catch (err) {
    return toErrorResponse("api.admin.store.settings.put", err, "Falha ao salvar configurações da loja.");
  }
}

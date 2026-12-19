import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { getStoreSettings, saveStoreSettings } from "@/lib/store/repository";
import { parseStoreSettingsPatch } from "@/lib/commerce/store-settings";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { inspectStoreProviders } from "@/lib/readiness/store-checks";

export const dynamic = "force-dynamic";

/** Configurações da loja: permissão `store.settings.write` (dono, administrador). */
async function authContext() {
  return requirePanelPermission("store.settings.write");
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

    // Autor na trilha (A2): a escrita com service role leva o id da sessão para o trigger audit_row_change().
    const updated = await saveStoreSettings(
      ctx.workspace.organizationId,
      { ...parsed.value, updated_by: ctx.user.id },
      createServiceClientAs(ctx.user.id),
    );

    revalidateStorefront({ includeSitemap: true });

    return NextResponse.json({ settings: updated, providers: inspectStoreProviders(process.env) });
  } catch (err) {
    return toErrorResponse("api.admin.store.settings.put", err, "Falha ao salvar configurações da loja.");
  }
}

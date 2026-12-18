import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { getStoreSettings, saveStoreSettings } from "@/lib/store/repository";

/** Configurações da loja: permissão `store.settings.write` (dono, administrador). */
async function authContext() {
  return requirePanelPermission("store.settings.write");
}

export async function GET() {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const settings = await getStoreSettings(ctx.workspace.organizationId);
    return NextResponse.json({ settings });
  } catch (err) {
    return toErrorResponse("api.admin.store.settings.get", err, "Falha ao carregar configurações da loja.");
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body = await request.json();
    // Autor na trilha (A2): a escrita com service role leva o id da sessão.
    const updated = await saveStoreSettings(ctx.workspace.organizationId, body, createServiceClientAs(ctx.user.id));
    revalidatePath("/", "page");
    revalidatePath("/loja", "layout");
    revalidatePath("/loja", "page");

    return NextResponse.json({ settings: updated });
  } catch (err) {
    return toErrorResponse("api.admin.store.settings.put", err, "Falha ao salvar configurações da loja.");
  }
}

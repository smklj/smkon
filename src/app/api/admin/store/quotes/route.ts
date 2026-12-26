import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { toErrorResponse } from "@/lib/http/errors";
import { resolveCatalogWithConfig, type QuoteAdminConfig } from "@/lib/store/quote-engine";
import {
  getQuoteAdminConfig,
  listQuoteProposals,
  saveQuoteAdminConfig,
} from "@/lib/store/quote-repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requirePanelPermission("store.settings.write");
    if ("response" in ctx) return ctx.response;

    const [config, proposals] = await Promise.all([
      getQuoteAdminConfig(ctx.workspace.organizationId),
      listQuoteProposals(ctx.workspace.organizationId),
    ]);
    const catalog = resolveCatalogWithConfig(config);

    return NextResponse.json({ config, proposals, catalog });
  } catch (err) {
    return toErrorResponse("api.admin.store.quotes.get", err, "Falha ao carregar configurações de orçamento.");
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.settings.write");
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Partial<QuoteAdminConfig> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload inválido." }, { status: 400 });
    }

    const updated = await saveQuoteAdminConfig(ctx.workspace.organizationId, body, ctx.user.id);
    const catalog = resolveCatalogWithConfig(updated);

    return NextResponse.json({ config: updated, catalog });
  } catch (err) {
    return toErrorResponse("api.admin.store.quotes.put", err, "Falha ao salvar configurações de orçamento.");
  }
}

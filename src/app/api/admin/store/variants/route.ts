import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { recordAdminAudit } from "@/lib/admin/audit";
import { isHttpsUrl, MAX_PRICE_CENTS, MAX_STOCK } from "@/lib/admin/product-input";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  if (!isAdmin) return { response: jsonError(403, "forbidden", "Acesso restrito a administradores.") } as const;

  const service = createServiceClient();
  if (!service) return { response: jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SECRET_KEY.") } as const;
  return { supabase, workspace, userId: user.id, service } as const;
}

function cleanStringArray(value: unknown, maxItems: number, maxLen: number): string[] | null {
  if (!Array.isArray(value)) return null;
  const cleaned = value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0 && item.length <= maxLen);
  if (cleaned.length !== value.length || cleaned.length === 0 || cleaned.length > maxItems) return null;
  return cleaned;
}

function cleanOptionalInt(value: unknown, min: number, max: number): number | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return "invalid";
  return value;
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const productId = request.nextUrl.searchParams.get("productId")?.trim() || "";
    if (!UUID_RE.test(productId)) {
      return jsonError(400, "missing_product_id", "ID do produto inválido.");
    }

    const { data: prod, error: prodErr } = await ctx.service
      .from("products")
      .select("id, name, slug, price_cents, variant_option_names")
      .eq("id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (prodErr) throw prodErr;
    if (!prod) return jsonError(404, "product_not_found", "Produto não encontrado.");

    const { data: variants, error: varErr } = await ctx.service
      .from("product_variants")
      .select("*")
      .eq("product_id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });

    if (varErr) throw varErr;

    return NextResponse.json({ product: prod, variants: variants ?? [] });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.get", err, "Falha ao listar variações do produto.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError(400, "invalid_body", "Corpo inválido.");

    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    if (!UUID_RE.test(productId)) return jsonError(400, "missing_product_id", "ID do produto é obrigatório.");

    const { data: prod, error: prodErr } = await ctx.service
      .from("products")
      .select("id, slug, variant_option_names")
      .eq("id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (prodErr) throw prodErr;
    if (!prod) return jsonError(404, "product_not_found", "Produto não encontrado.");

    // Se o produto ainda não tem eixos definidos e vieram no payload, salva os eixos primeiro.
    let axes = Array.isArray(prod.variant_option_names) ? prod.variant_option_names : [];
    if (axes.length === 0 && body.optionNames !== undefined) {
      const parsedAxes = cleanStringArray(body.optionNames, 3, 40);
      if (!parsedAxes) {
        return jsonError(400, "invalid_option_names", "Informe de 1 a 3 nomes de eixos de variação (ex.: Cor, Tamanho).");
      }
      const { error: axisErr } = await ctx.service
        .from("products")
        .update({ variant_option_names: parsedAxes, updated_at: new Date().toISOString() })
        .eq("id", productId)
        .eq("organization_id", ctx.workspace.organizationId);
      if (axisErr) throw axisErr;
      axes = parsedAxes;
    }

    if (axes.length === 0) {
      return jsonError(400, "variant_axes_required", "Defina os nomes dos eixos de variação (ex.: Cor, Tamanho) antes de criar variações.");
    }

    const optionValues = cleanStringArray(body.option_values, 3, 60);
    if (!optionValues || optionValues.length !== axes.length) {
      return jsonError(
        400,
        "invalid_option_values",
        `Informe exatamente ${axes.length} valor(es) correspondente(s) aos eixos: ${axes.join(", ")}.`,
      );
    }

    const priceCents = cleanOptionalInt(body.price_cents, 1, MAX_PRICE_CENTS);
    if (priceCents === "invalid") return jsonError(400, "invalid_price", "Preço da variação inválido.");
    const compareAt = cleanOptionalInt(body.compare_at_price_cents, 1, MAX_PRICE_CENTS);
    if (compareAt === "invalid") return jsonError(400, "invalid_compare_at", "Preço 'de' da variação inválido.");
    const stock = cleanOptionalInt(body.stock_quantity ?? 0, 0, MAX_STOCK);
    if (stock === "invalid" || stock === null) return jsonError(400, "invalid_stock", "Estoque da variação inválido.");

    const sku = typeof body.sku === "string" && body.sku.trim() ? body.sku.trim().slice(0, 80) : null;
    const imageUrl = typeof body.image_url === "string" && body.image_url.trim() ? body.image_url.trim() : null;
    if (imageUrl && !isHttpsUrl(imageUrl) && !(imageUrl.startsWith("/") && !imageUrl.startsWith("//"))) {
      return jsonError(400, "invalid_image_url", "Imagem da variação deve ser https:// ou caminho do site.");
    }

    const { data: created, error: createErr } = await ctx.service
      .from("product_variants")
      .insert({
        organization_id: ctx.workspace.organizationId,
        product_id: productId,
        option_values: optionValues,
        sku,
        price_cents: priceCents,
        compare_at_price_cents: compareAt,
        stock_quantity: stock,
        image_url: imageUrl,
        position: typeof body.position === "number" && Number.isInteger(body.position) ? Math.max(0, Math.min(999, body.position)) : 0,
        is_active: body.is_active !== false,
      })
      .select("*")
      .single();

    if (createErr) {
      if (createErr.code === "23505") {
        return jsonError(409, "duplicate_variant", "Já existe uma variação com esta combinação ou SKU.");
      }
      throw createErr;
    }

    await recordAdminAudit(ctx.service, {
      organizationId: ctx.workspace.organizationId,
      actorId: ctx.userId,
      action: "INSERT",
      tableName: "product_variants",
      recordId: created.id,
      newData: created,
    });

    revalidateStorefront({ slugs: [prod.slug], includeSitemap: true });
    return NextResponse.json({ variant: created, optionNames: axes }, { status: 201 });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.post", err, "Falha ao criar variação.");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!UUID_RE.test(id)) return jsonError(400, "missing_id", "ID da variação é obrigatório.");

    const { data: existing, error: findErr } = await ctx.service
      .from("product_variants")
      .select("*, products(slug)")
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!existing) return jsonError(404, "variant_not_found", "Variação não encontrada.");

    const patch: TablesUpdate<"product_variants"> = { updated_at: new Date().toISOString() };
    if ("price_cents" in body!) {
      const p = cleanOptionalInt(body!.price_cents, 1, MAX_PRICE_CENTS);
      if (p === "invalid") return jsonError(400, "invalid_price", "Preço inválido.");
      patch.price_cents = p;
    }
    if ("compare_at_price_cents" in body!) {
      const c = cleanOptionalInt(body!.compare_at_price_cents, 1, MAX_PRICE_CENTS);
      if (c === "invalid") return jsonError(400, "invalid_compare_at", "Preço 'de' inválido.");
      patch.compare_at_price_cents = c;
    }
    if ("stock_quantity" in body!) {
      const s = cleanOptionalInt(body!.stock_quantity, 0, MAX_STOCK);
      if (s === "invalid" || s === null) return jsonError(400, "invalid_stock", "Estoque inválido.");
      patch.stock_quantity = s;
    }
    if ("sku" in body!) {
      patch.sku = typeof body!.sku === "string" && body!.sku.trim() ? body!.sku.trim().slice(0, 80) : null;
    }
    if ("is_active" in body!) {
      if (typeof body!.is_active !== "boolean") return jsonError(400, "invalid_active", "Status deve ser booleano.");
      patch.is_active = body!.is_active;
    }

    const { data: updated, error: updErr } = await ctx.service
      .from("product_variants")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("*")
      .single();

    if (updErr) throw updErr;

    await recordAdminAudit(ctx.service, {
      organizationId: ctx.workspace.organizationId,
      actorId: ctx.userId,
      action: "UPDATE",
      tableName: "product_variants",
      recordId: updated.id,
      oldData: existing,
      newData: updated,
    });

    const slug = (existing.products as { slug?: string | null } | null)?.slug ?? null;
    revalidateStorefront({ slugs: [slug] });
    return NextResponse.json({ variant: updated });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.patch", err, "Falha ao atualizar variação.");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const id = request.nextUrl.searchParams.get("id")?.trim() || "";
    if (!UUID_RE.test(id)) return jsonError(400, "missing_id", "ID da variação é obrigatório.");

    const { data: deleted, error } = await ctx.service
      .from("product_variants")
      .delete()
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("id, product_id, option_values")
      .maybeSingle();

    if (error) throw error;
    if (!deleted) return jsonError(404, "variant_not_found", "Variação não encontrada.");

    await recordAdminAudit(ctx.service, {
      organizationId: ctx.workspace.organizationId,
      actorId: ctx.userId,
      action: "DELETE",
      tableName: "product_variants",
      recordId: deleted.id,
      oldData: deleted,
    });

    revalidateStorefront();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.delete", err, "Falha ao excluir variação.");
  }
}

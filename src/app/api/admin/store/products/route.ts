import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { recordAdminAudit } from "@/lib/admin/audit";
import type { TablesInsert, TablesUpdate } from "@/lib/supabase/database.types";
import {
  derivedProductFields,
  firstError,
  parseProductCreate,
  parseProductPatch,
  productSlug,
} from "@/lib/admin/product-input";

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

export async function GET(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const url = new URL(request.url);
    const search = (url.searchParams.get("q") || "").trim().slice(0, 80);
    const mode = (url.searchParams.get("mode") || "").trim();
    const published = url.searchParams.get("published");
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("pageSize") || "50", 10) || 50));
    const offset = (page - 1) * pageSize;

    const serviceClient = createServiceClient() || ctx.supabase;
    let query = serviceClient
      .from("products")
      .select("*", { count: "exact" })
      .eq("organization_id", ctx.workspace.organizationId)
      .neq("status", "archived");

    if (mode === "internal_physical" || mode === "internal_digital" || mode === "external_affiliate") {
      query = query.eq("fulfillment_mode", mode);
    }
    if (published === "true") query = query.eq("is_published_in_store", true);
    if (published === "false") query = query.eq("is_published_in_store", false);
    if (search) {
      const safe = search.replace(/[%_,()]/g, "");
      if (safe) query = query.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,category.ilike.%${safe}%`);
    }

    const { data, count, error } = await query
      .order("updated_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) throw error;

    return NextResponse.json({
      products: data ?? [],
      total: count ?? (data?.length ?? 0),
      page,
      pageSize,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.get", err, "Falha ao carregar produtos da loja.");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cadastro. Escreve com service role porque as colunas da loja não têm grant para a sessão;
 * por isso cada campo passa pela allowlist de src/lib/admin/product-input.ts. Score e
 * "motivos" não são escritos aqui: só o banco calcula a partir de evidência verificada (S9).
 */
export async function POST(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body: unknown = await request.json().catch(() => null);
    const parsed = parseProductCreate(body);
    if (!parsed.ok) {
      return Response.json({ error: firstError(parsed.errors), code: "invalid_input", fieldErrors: parsed.errors }, { status: 400 });
    }
    const { fulfillment_mode, ...fields } = parsed.value;

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SERVICE_ROLE_KEY: cadastro de produto indisponível.");
    }

    const newProduct: TablesInsert<"products"> = {
      ...(fields as TablesUpdate<"products">),
      ...derivedProductFields(fulfillment_mode),
      name: parsed.value.name,
      price_cents: parsed.value.price_cents,
      fulfillment_mode,
      organization_id: ctx.workspace.organizationId,
      // Com service role, auth.uid() é nulo e o gatilho products_guard não preenche a autoria.
      created_by: ctx.userId,
      slug: productSlug(parsed.value.name, crypto.randomUUID()),
      currency: "BRL",
      category: typeof fields.category === "string" ? fields.category : "Geral",
      image_urls: Array.isArray(fields.image_urls) ? fields.image_urls : [],
      is_published_in_store: typeof fields.is_published_in_store === "boolean" ? fields.is_published_in_store : false,
      track_inventory: fulfillment_mode === "internal_physical" ? (typeof fields.track_inventory === "boolean" ? fields.track_inventory : true) : false,
      stock_quantity: fulfillment_mode === "internal_physical" ? (typeof fields.stock_quantity === "number" ? fields.stock_quantity : 0) : 0,
      status: "active",
    };

    const { data, error } = await serviceClient
      .from("products")
      .insert(newProduct)
      .select()
      .single();

    if (error) throw error;

    await recordAdminAudit(serviceClient, {
      organizationId: ctx.workspace.organizationId,
      actorId: ctx.userId,
      action: "INSERT",
      tableName: "products",
      recordId: data.id,
      newData: data,
    });

    revalidateStorefront({ slugs: [data.slug], includeSitemap: true });
    return NextResponse.json({ product: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.post", err, "Falha ao cadastrar produto na loja.");
  }
}

/** Edição parcial: só campos da allowlist; organização, slug, domínio e score nunca mudam aqui. */
export async function PATCH(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body: unknown = await request.json().catch(() => null);
    const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>).id : null;
    if (typeof id !== "string" || !UUID_RE.test(id)) return jsonError(400, "missing_id", "ID do produto é obrigatório.");

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SERVICE_ROLE_KEY: edição de produto indisponível.");
    }

    const current = await serviceClient
      .from("products")
      .select("id, slug, price_cents, compare_at_price_cents, stock_quantity, is_published_in_store, variant_option_names")
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError(404, "product_not_found", "Produto não encontrado.");
    const row = current.data;

    const parsed = parseProductPatch(body, row);
    if (!parsed.ok) {
      return Response.json({ error: firstError(parsed.errors), code: "invalid_input", fieldErrors: parsed.errors }, { status: 400 });
    }
    if ("stock_quantity" in parsed.value && (row.variant_option_names?.length ?? 0) > 0) {
      return jsonError(422, "stock_by_variant", "Este produto tem variações: o estoque é ajustado em cada variação.");
    }

    const patchPayload: TablesUpdate<"products"> = parsed.value as TablesUpdate<"products">;
    const { data, error } = await serviceClient
      .from("products")
      .update(patchPayload)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select()
      .single();

    if (error) throw error;

    await recordAdminAudit(serviceClient, {
      organizationId: ctx.workspace.organizationId,
      actorId: ctx.userId,
      action: "UPDATE",
      tableName: "products",
      recordId: data.id,
      oldData: row,
      newData: data,
    });

    revalidateStorefront({ slugs: [row.slug, data.slug], includeSitemap: true });
    return NextResponse.json({ product: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.patch", err, "Falha ao atualizar produto.");
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { isHttpsUrl, MAX_PRICE_CENTS, MAX_STOCK } from "@/lib/admin/product-input";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseOptionalInt(value: unknown, min: number, max: number): { ok: true; value: number | null } | { ok: false } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return { ok: false };
  return { ok: true, value };
}

function isSafeImage(url: string): boolean {
  if (url.startsWith("/brand/")) return false;
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("..") && url.length <= 500) return true;
  return isHttpsUrl(url);
}

/** Lista eixos e variações de um produto da organização da sessão. */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const productId = request.nextUrl.searchParams.get("productId") ?? "";
    if (!UUID_RE.test(productId)) {
      return jsonError(400, "invalid_product_id", "ID do produto inválido.");
    }

    const { data: product, error: prodErr } = await ctx.supabase
      .from("products")
      .select("id, name, slug, price_cents, stock_quantity, variant_option_names")
      .eq("id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (prodErr) throw prodErr;
    if (!product) return jsonError(404, "product_not_found", "Produto não encontrado.");

    const { data: variants, error: varErr } = await ctx.supabase
      .from("product_variants")
      .select("id, product_id, option_values, sku, price_cents, compare_at_price_cents, stock_quantity, image_url, position, is_active, updated_at")
      .eq("product_id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });

    if (varErr) throw varErr;

    return NextResponse.json({ product, variants: variants ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.get", err, "Falha ao carregar variações do produto.");
  }
}

/**
 * Define os eixos de variação (`action: "set_axes"`) ou cria uma nova variação em `product_variants`.
 * O gatilho do banco valida os valores contra `products.variant_option_names` e sincroniza `products.stock_quantity`.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return jsonError(400, "invalid_input", "Corpo da requisição inválido.");
    }

    const productId = typeof body.productId === "string" ? body.productId : "";
    if (!UUID_RE.test(productId)) {
      return jsonError(400, "invalid_product_id", "ID do produto é obrigatório.");
    }

    const serviceClient = createServiceClientAs(ctx.user.id);
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SECRET_KEY.");
    }

    const { data: product, error: prodErr } = await serviceClient
      .from("products")
      .select("id, slug, variant_option_names")
      .eq("id", productId)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (prodErr) throw prodErr;
    if (!product) return jsonError(404, "product_not_found", "Produto não encontrado.");

    const productRow = product as unknown as { id: string; slug: string | null; variant_option_names: string[] | null };

    // Ação 1: definir ou renomear eixos (ex.: ["Cor", "Tamanho"])
    if (body.action === "set_axes") {
      if (!Array.isArray(body.axes) || body.axes.length > 3) {
        return jsonError(400, "invalid_axes", "Informe entre 0 e 3 eixos de variação (ex.: Cor, Tamanho).");
      }
      const cleaned = body.axes
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((item) => item.length > 0);
      if (cleaned.some((item) => item.length > 40)) {
        return jsonError(400, "invalid_axes", "Cada eixo deve ter até 40 caracteres.");
      }
      if (new Set(cleaned.map((item) => item.toLowerCase())).size !== cleaned.length) {
        return jsonError(400, "duplicate_axes", "Os nomes dos eixos não podem se repetir.");
      }

      const { error: updErr } = await serviceClient
        .from("products")
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .update({ variant_option_names: cleaned } as any)
        .eq("id", productId)
        .eq("organization_id", ctx.workspace.organizationId);

      if (updErr) {
        if (updErr.message?.includes("variant_axes_locked")) {
          return jsonError(
            409,
            "variant_axes_locked",
            "Exclua as variações cadastradas antes de alterar a quantidade de opções.",
          );
        }
        throw updErr;
      }

      revalidateStorefront({ slugs: productRow.slug ? [productRow.slug] : undefined });
      return NextResponse.json({ axes: cleaned });
    }

    // Ação 2: cadastrar uma variação concreta
    const axes = productRow.variant_option_names ?? [];
    if (axes.length === 0) {
      return jsonError(400, "missing_axes", "Defina primeiro as opções do produto (ex.: Cor, Tamanho).");
    }

    if (!Array.isArray(body.option_values) || body.option_values.length !== axes.length) {
      return jsonError(400, "invalid_option_values", `Informe exatamente ${axes.length} valor(es): ${axes.join(", ")}.`);
    }

    const optionValues = body.option_values.map((v) => (typeof v === "string" ? v.trim() : ""));
    if (optionValues.some((v) => v.length < 1 || v.length > 60)) {
      return jsonError(400, "invalid_option_values", "Cada valor de opção precisa ter entre 1 e 60 caracteres.");
    }

    const priceRes = parseOptionalInt(body.price_cents, 1, MAX_PRICE_CENTS);
    if (!priceRes.ok) return jsonError(400, "invalid_price", "Preço da variação inválido.");

    const compareRes = parseOptionalInt(body.compare_at_price_cents, 1, MAX_PRICE_CENTS);
    if (!compareRes.ok) return jsonError(400, "invalid_compare_price", 'Preço "de" da variação inválido.');
    if (priceRes.value !== null && compareRes.value !== null && compareRes.value <= priceRes.value) {
      return jsonError(400, "invalid_compare_price", 'Preço "de" precisa ser maior que o preço de venda.');
    }

    const stockRes = parseOptionalInt(body.stock_quantity ?? 0, 0, MAX_STOCK);
    if (!stockRes.ok || stockRes.value === null) return jsonError(400, "invalid_stock", "Estoque da variação inválido.");

    const positionRes = parseOptionalInt(body.position ?? 0, 0, 999);
    if (!positionRes.ok || positionRes.value === null) return jsonError(400, "invalid_position", "Posição inválida.");

    const sku = typeof body.sku === "string" && body.sku.trim() ? body.sku.trim().slice(0, 80) : null;
    const rawImg = typeof body.image_url === "string" ? body.image_url.trim() : "";
    if (rawImg && !isSafeImage(rawImg)) {
      return jsonError(400, "invalid_image_url", "Foto da variação deve ser um link https:// ou caminho interno válido.");
    }

    const { data, error } = await ctx.supabase
      .from("product_variants")
      .insert({
        organization_id: ctx.workspace.organizationId,
        product_id: productId,
        option_values: optionValues,
        sku,
        price_cents: priceRes.value,
        compare_at_price_cents: compareRes.value,
        stock_quantity: stockRes.value,
        image_url: rawImg || null,
        position: positionRes.value,
        is_active: body.is_active !== false,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        return jsonError(409, "duplicate_variant", "Já existe uma variação com essa combinação ou SKU.");
      }
      throw error;
    }

    revalidateStorefront({ slugs: productRow.slug ? [productRow.slug] : undefined });
    return NextResponse.json({ variant: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.post", err, "Falha ao salvar variação.");
  }
}

/** Atualiza preço, estoque, SKU, foto ou status de uma variação existente. */
export async function PATCH(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id : "";
    if (!body || !UUID_RE.test(id)) {
      return jsonError(400, "missing_id", "ID da variação é obrigatório.");
    }

    const patch: {
      price_cents?: number | null;
      compare_at_price_cents?: number | null;
      stock_quantity?: number;
      sku?: string | null;
      image_url?: string | null;
      is_active?: boolean;
      position?: number;
    } = {};
    if ("price_cents" in body) {
      const r = parseOptionalInt(body.price_cents, 1, MAX_PRICE_CENTS);
      if (!r.ok) return jsonError(400, "invalid_price", "Preço inválido.");
      patch.price_cents = r.value;
    }
    if ("compare_at_price_cents" in body) {
      const r = parseOptionalInt(body.compare_at_price_cents, 1, MAX_PRICE_CENTS);
      if (!r.ok) return jsonError(400, "invalid_compare_price", 'Preço "de" inválido.');
      patch.compare_at_price_cents = r.value;
    }
    if ("stock_quantity" in body) {
      const r = parseOptionalInt(body.stock_quantity, 0, MAX_STOCK);
      if (!r.ok || r.value === null) return jsonError(400, "invalid_stock", "Estoque inválido.");
      patch.stock_quantity = r.value;
    }
    if ("sku" in body) {
      patch.sku = typeof body.sku === "string" && body.sku.trim() ? body.sku.trim().slice(0, 80) : null;
    }
    if ("image_url" in body) {
      const raw = typeof body.image_url === "string" ? body.image_url.trim() : "";
      if (raw && !isSafeImage(raw)) return jsonError(400, "invalid_image_url", "URL da foto inválida.");
      patch.image_url = raw || null;
    }
    if ("is_active" in body) {
      if (typeof body.is_active !== "boolean") return jsonError(400, "invalid_active", "Status ativo inválido.");
      patch.is_active = body.is_active;
    }
    if ("position" in body) {
      const r = parseOptionalInt(body.position, 0, 999);
      if (!r.ok || r.value === null) return jsonError(400, "invalid_position", "Posição inválida.");
      patch.position = r.value;
    }

    if (Object.keys(patch).length === 0) {
      return jsonError(400, "empty_patch", "Nenhum campo enviado para atualizar.");
    }

    if ("price_cents" in patch || "compare_at_price_cents" in patch) {
      const { data: currentVar } = await ctx.supabase
        .from("product_variants")
        .select("price_cents, compare_at_price_cents")
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId)
        .maybeSingle();
      const effectivePrice = "price_cents" in patch ? patch.price_cents : currentVar?.price_cents ?? null;
      const effectiveCompare =
        "compare_at_price_cents" in patch ? patch.compare_at_price_cents : currentVar?.compare_at_price_cents ?? null;
      if (
        typeof effectivePrice === "number" &&
        typeof effectiveCompare === "number" &&
        effectiveCompare <= effectivePrice
      ) {
        return jsonError(400, "invalid_compare_price", 'Preço "de" precisa ser maior que o preço de venda.');
      }
    }

    const { data, error } = await ctx.supabase
      .from("product_variants")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("*, products(slug)")
      .single();

    if (error) {
      if (error.code === "23505") return jsonError(409, "duplicate_sku", "Já existe uma variação com esse SKU.");
      throw error;
    }

    const slug = (data as { products?: { slug?: string | null } | null } | null)?.products?.slug;
    revalidateStorefront({ slugs: slug ? [slug] : undefined });
    return NextResponse.json({ variant: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.patch", err, "Falha ao atualizar variação.");
  }
}

/** Exclui uma variação (estoque do produto pai é recalculado pelo gatilho). */
export async function DELETE(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const id = request.nextUrl.searchParams.get("id") ?? "";
    if (!UUID_RE.test(id)) return jsonError(400, "missing_id", "ID da variação é obrigatório.");

    const { data, error } = await ctx.supabase
      .from("product_variants")
      .delete()
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("id, products(slug)")
      .maybeSingle();

    if (error) throw error;
    if (!data) return jsonError(404, "variant_not_found", "Variação não encontrada.");

    const slug = (data as { products?: { slug?: string | null } | null } | null)?.products?.slug;
    revalidateStorefront({ slugs: slug ? [slug] : undefined });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return toErrorResponse("api.admin.store.variants.delete", err, "Falha ao excluir variação.");
  }
}

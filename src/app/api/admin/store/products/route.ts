import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import {
  derivedProductFields,
  firstError,
  parseProductCreate,
  parseProductPatch,
  productSlug,
} from "@/lib/admin/product-input";
import { sendStoreEmail } from "@/lib/store/email";
import { buildBackInStockEmail } from "@/lib/store/order-emails";
import { getStoreSettings } from "@/lib/store/repository";
import { siteBaseUrl } from "@/lib/store/digital-delivery-service";

/** Catálogo da loja: permissão `store.products.write` (dono, administrador, editor). */
async function authContext() {
  const ctx = await requirePanelPermission("store.products.write");
  if ("response" in ctx) return { response: ctx.response } as const;
  return { supabase: ctx.supabase, workspace: ctx.workspace, userId: ctx.user.id } as const;
}

export async function GET() {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const serviceClient = createServiceClient() || ctx.supabase;
    const { data, error } = await serviceClient
      .from("products")
      .select("*")
      .eq("organization_id", ctx.workspace.organizationId)
      .neq("status", "archived")
      .order("updated_at", { ascending: false })
      .limit(500);

    if (error) throw error;

    return NextResponse.json({ products: data ?? [] });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.get", err, "Falha ao carregar produtos da loja.");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidateStore(slug?: string | null) {
  revalidateStorefront({
    slugs: slug ? [slug] : undefined,
    includeSitemap: true,
  });
}

function hasForeignDigitalAssetPath(value: unknown, organizationId: string): boolean {
  return typeof value === "string" && value.length > 0 && !value.startsWith(`${organizationId}/`);
}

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
    if (hasForeignDigitalAssetPath(fields.digital_asset_path, ctx.workspace.organizationId)) {
      return jsonError(
        400,
        "invalid_digital_asset_path",
        `Arquivo no Storage deve começar com ${ctx.workspace.organizationId}/.`,
      );
    }

    // Autor na trilha (A2): o banco registra a pessoa da sessão, não "servidor".
    const serviceClient = createServiceClientAs(ctx.userId);
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Serviço de cadastro de produtos indisponível no momento.");
    }

    const newProduct = {
      ...fields,
      ...derivedProductFields(fulfillment_mode),
      fulfillment_mode,
      organization_id: ctx.workspace.organizationId,
      // Com service role, auth.uid() é nulo e o gatilho products_guard não preenche a autoria.
      created_by: ctx.userId,
      slug: productSlug(parsed.value.name, crypto.randomUUID()),
      currency: "BRL",
      category: fields.category ?? "Geral",
      image_urls: fields.image_urls ?? [],
      is_published_in_store: fields.is_published_in_store ?? false,
      track_inventory: fulfillment_mode === "internal_physical" ? (fields.track_inventory ?? true) : false,
      stock_quantity: fulfillment_mode === "internal_physical" ? (fields.stock_quantity ?? 0) : 0,
      status: "active",
    };

    const { data, error } = await serviceClient
      .from("products")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .insert(newProduct as any)
      .select()
      .single();

    if (error) throw error;

    revalidateStore((data as { slug?: string | null } | null)?.slug);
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

    const serviceClient = createServiceClientAs(ctx.userId);
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Serviço de edição de produtos indisponível no momento.");
    }

    const current = await serviceClient
      .from("products")
      .select("id, name, slug, status, price_cents, compare_at_price_cents, stock_quantity, variant_option_names" as string)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError(404, "product_not_found", "Produto não encontrado.");
    const row = current.data as unknown as {
      id: string;
      name: string;
      slug: string | null;
      status: string;
      price_cents: number | null;
      compare_at_price_cents: number | null;
      stock_quantity: number | null;
      variant_option_names: string[] | null;
    };

    const parsed = parseProductPatch(body, row);
    if (!parsed.ok) {
      return Response.json({ error: firstError(parsed.errors), code: "invalid_input", fieldErrors: parsed.errors }, { status: 400 });
    }
    if ("stock_quantity" in parsed.value && (row.variant_option_names?.length ?? 0) > 0) {
      return jsonError(422, "stock_by_variant", "Este produto tem variações: o estoque é ajustado em cada variação.");
    }
    if (hasForeignDigitalAssetPath(parsed.value.digital_asset_path, ctx.workspace.organizationId)) {
      return jsonError(
        400,
        "invalid_digital_asset_path",
        `Arquivo no Storage deve começar com ${ctx.workspace.organizationId}/.`,
      );
    }

    const patchPayload: Record<string, unknown> = { ...parsed.value };
    // Produto vindo de /produtos (discovered/selected) ou sem slug precisa ficar active + slug ao publicar na loja.
    if (parsed.value.is_published_in_store === true) {
      if (row.status !== "active") {
        patchPayload.status = "active";
      }
      if (!row.slug) {
        patchPayload.slug = productSlug(String(parsed.value.name || row.name), id.replace(/-/g, ""));
      }
    }

    const { data, error } = await serviceClient
      .from("products")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .update(patchPayload as any)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select()
      .single();

    if (error) throw error;

    // Se o produto voltou ao estoque (0 -> >0), dispara alertas "Avise-me quando chegar".
    const prevStock = Number(row.stock_quantity ?? 0);
    const nextStock = typeof parsed.value.stock_quantity === "number" ? parsed.value.stock_quantity : prevStock;
    if (prevStock <= 0 && nextStock > 0) {
      const { data: alerts } = await (serviceClient.from("store_back_in_stock_alerts" as never) as unknown as {
        select: (c: string) => {
          eq: (a: string, b: string) => {
            eq: (a: string, b: string) => {
              is: (a: string, b: null) => { limit: (n: number) => Promise<{ data: Array<{ id: string; customer_email: string }> | null }> };
            };
          };
        };
      })
        .select("id, customer_email")
        .eq("organization_id", ctx.workspace.organizationId)
        .eq("product_id", id)
        .is("notified_at", null)
        .limit(50);

      if (alerts && alerts.length > 0) {
        const settings = await getStoreSettings(ctx.workspace.organizationId).catch(() => null);
        const updatedRow = data as unknown as { name?: string; slug?: string; price_cents?: number };
        const notifiedIds: string[] = [];
        for (const alertRow of alerts) {
          const sent = await sendStoreEmail({
            to: alertRow.customer_email,
            ...buildBackInStockEmail({
              storeName: settings?.store_name || "SMKON Loja",
              productName: String(updatedRow?.name || row.name),
              productSlug: String(updatedRow?.slug || row.slug),
              priceCents: Number(updatedRow?.price_cents ?? row.price_cents ?? 0),
              siteUrl: siteBaseUrl(),
            }),
          });
          if (sent.sent) notifiedIds.push(alertRow.id);
        }
        if (notifiedIds.length > 0) {
          await (serviceClient.from("store_back_in_stock_alerts" as never) as unknown as {
            update: (v: Record<string, unknown>) => { in: (c: string, vals: string[]) => { eq: (c: string, v: string) => Promise<unknown> } };
          })
            .update({ notified_at: new Date().toISOString() })
            .in("id", notifiedIds)
            .eq("organization_id", ctx.workspace.organizationId);
        }
      }
    }

    revalidateStore((data as { slug?: string | null } | null)?.slug);
    return NextResponse.json({ product: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.patch", err, "Falha ao atualizar produto.");
  }
}

/** Arquiva um produto (soft delete preservando pedidos antigos e histórico financeiro). */
export async function DELETE(request: Request) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
    if (!UUID_RE.test(id)) return jsonError(400, "missing_id", "ID do produto é obrigatório.");

    const serviceClient = createServiceClientAs(ctx.userId);
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Servidor indisponível para arquivar produto.");
    }

    const { data, error } = await serviceClient
      .from("products")
      .update({
        status: "archived",
        is_published_in_store: false,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("id, slug")
      .maybeSingle();

    if (error) throw error;
    if (!data) return jsonError(404, "product_not_found", "Produto não encontrado.");

    revalidateStore((data as { slug?: string | null }).slug);
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.delete", err, "Falha ao arquivar produto.");
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STATUS = new Set(["pending", "approved", "rejected"]);

/**
 * Lista avaliações de compra verificada do workspace para moderação no `/admin/loja`.
 * Usa a sessão autenticada (RLS `members read product reviews`).
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const statusParam = request.nextUrl.searchParams.get("status") ?? "all";

    const { data, error } = await ctx.supabase
      .from("product_reviews")
      .select(
        "id, product_id, order_item_id, rating, title, body, author_display_name, status, moderation_note, moderated_at, created_at, products(name, slug)",
      )
      .eq("organization_id", ctx.workspace.organizationId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) throw error;

    const rows = (data ?? []) as Array<{
      id: string;
      product_id: string;
      order_item_id: string;
      rating: number;
      title: string | null;
      body: string;
      author_display_name: string;
      status: "pending" | "approved" | "rejected";
      moderation_note: string | null;
      moderated_at: string | null;
      created_at: string;
      products?: { name?: string | null; slug?: string | null } | null;
    }>;

    const counts = {
      pending: rows.filter((r) => r.status === "pending").length,
      approved: rows.filter((r) => r.status === "approved").length,
      rejected: rows.filter((r) => r.status === "rejected").length,
      total: rows.length,
    };

    const filtered = VALID_STATUS.has(statusParam) ? rows.filter((r) => r.status === statusParam) : rows;

    return NextResponse.json(
      {
        reviews: filtered.map((r) => ({
          id: r.id,
          product_id: r.product_id,
          product_name: r.products?.name ?? "Produto",
          product_slug: r.products?.slug ?? null,
          rating: r.rating,
          title: r.title,
          body: r.body,
          author_display_name: r.author_display_name,
          status: r.status,
          moderation_note: r.moderation_note,
          moderated_at: r.moderated_at,
          created_at: r.created_at,
        })),
        counts,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return toErrorResponse("api.admin.store.reviews.get", err, "Falha ao carregar avaliações da loja.");
  }
}

/**
 * Aprova, rejeita ou devolve uma avaliação para pendente.
 * Usa a sessão autenticada: o gatilho `product_reviews_moderation` registra `moderated_by` e
 * impede alteração do conteúdo original escrito pelo comprador.
 */
export async function PATCH(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id : "";
    const status = typeof body?.status === "string" ? body.status : "";
    if (!UUID_RE.test(id)) return jsonError(400, "missing_id", "ID da avaliação é obrigatório.");
    if (!VALID_STATUS.has(status)) return jsonError(400, "invalid_status", "Status de moderação inválido.");

    const rawNote = body?.moderation_note;
    let moderationNote: string | null | undefined = undefined;
    if (rawNote !== undefined) {
      if (rawNote === null || rawNote === "") {
        moderationNote = null;
      } else if (typeof rawNote === "string" && rawNote.trim().length <= 500) {
        moderationNote = rawNote.trim();
      } else {
        return jsonError(400, "invalid_note", "Nota de moderação deve ter até 500 caracteres.");
      }
    }

    const patch: { status: string; moderation_note?: string | null } = { status };
    if (moderationNote !== undefined) patch.moderation_note = moderationNote;

    const { data, error } = await ctx.supabase
      .from("product_reviews")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("id, status, moderation_note, moderated_at, products(slug)")
      .maybeSingle();

    if (error) throw error;
    if (!data) return jsonError(404, "review_not_found", "Avaliação não encontrada.");

    const slug = (data as { products?: { slug?: string | null } | null } | null)?.products?.slug;
    revalidateStorefront({ slugs: slug ? [slug] : undefined });

    return NextResponse.json({ review: data });
  } catch (err) {
    return toErrorResponse("api.admin.store.reviews.patch", err, "Falha ao moderar avaliação.");
  }
}

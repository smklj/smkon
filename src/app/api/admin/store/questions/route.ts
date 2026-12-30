import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { jsonError, toErrorResponse } from "@/lib/http/errors";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission("support.tickets.read");
    if ("response" in ctx) return ctx.response;

    const status = new URL(request.url).searchParams.get("status") || "pending";
    const orgId = ctx.workspace.organizationId;

    let query = (ctx.supabase.from("store_product_questions" as never) as unknown as {
      select: (c: string) => {
        eq: (a: string, b: string) => {
          order: (c: string, opts: { ascending: boolean }) => {
            limit: (n: number) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message?: string } | null }>;
          };
        };
      };
    })
      .select("id, product_id, author_name, author_email, question, answer, status, created_at, answered_at")
      .eq("organization_id", orgId);

    if (status === "pending" || status === "answered" || status === "rejected") {
      query = (query as unknown as { eq: (a: string, b: string) => typeof query }).eq("status", status);
    }

    const { data, error } = await query.order("created_at", { ascending: false }).limit(100);
    if (error) {
      if (/relation .* does not exist/i.test(error.message ?? "")) {
        return NextResponse.json({ questions: [], migrationPending: true });
      }
      throw error;
    }

    return NextResponse.json({ questions: data ?? [], migrationPending: false });
  } catch (err) {
    return toErrorResponse("api.admin.store.questions.get", err, "Falha ao listar perguntas de produtos.");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission("support.tickets.write");
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!UUID_RE.test(id)) return jsonError(400, "invalid_id", "ID da pergunta inválido.");

    const action = body?.status === "rejected" ? "rejected" : "answered";
    const answer = typeof body?.answer === "string" ? body.answer.trim().slice(0, 2000) : "";
    if (action === "answered" && answer.length < 3) {
      return jsonError(400, "answer_required", "Escreva uma resposta antes de publicar.");
    }

    const { error } = await (ctx.supabase.from("store_product_questions" as never) as unknown as {
      update: (v: Record<string, unknown>) => {
        eq: (a: string, b: string) => {
          eq: (a: string, b: string) => Promise<{ error: { message?: string } | null }>;
        };
      };
    })
      .update({
        status: action,
        ...(action === "answered" ? { answer, answered_at: new Date().toISOString(), answered_by: ctx.user.id } : {}),
      })
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId);

    if (error) throw error;

    revalidateStorefront();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse("api.admin.store.questions.patch", err, "Falha ao responder pergunta.");
  }
}

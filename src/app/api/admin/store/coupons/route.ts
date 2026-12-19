import { type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { recordAdminAudit } from "@/lib/admin/audit";

export const dynamic = "force-dynamic";

const COUPON_CODE_RE = /^[A-Z0-9_-]{3,40}$/;

async function requireAdminWorkspace() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { error: jsonError(401, "not_authenticated", "Não autenticado.") };
  }

  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) {
    return { error: jsonError(403, "workspace_not_found", "Workspace não encontrado.") };
  }

  if (workspace.role !== "owner" && workspace.role !== "admin") {
    return { error: jsonError(403, "forbidden", "Apenas owner ou admin pode gerenciar cupons.") };
  }

  const service = createServiceClient();
  if (!service) {
    return { error: jsonError(503, "service_unavailable", "Configuração de serviço indisponível.") };
  }

  return { user, workspace, service };
}

export async function GET() {
  try {
    const auth = await requireAdminWorkspace();
    if ("error" in auth) return auth.error;

    const { data, error } = await auth.service
      .from("store_coupons")
      .select("*")
      .eq("organization_id", auth.workspace.organizationId)
      .order("created_at", { ascending: false });

    if (error) {
      return toErrorResponse("admin.store.coupons.list", error, "Não foi possível listar os cupons.");
    }

    return Response.json({ coupons: data ?? [], checkedAt: Date.now() });
  } catch (err) {
    return toErrorResponse("admin.store.coupons.list", err, "Erro ao listar cupons.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdminWorkspace();
    if ("error" in auth) return auth.error;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return jsonError(400, "invalid_body", "Dados inválidos.");
    }

    const code = String(body.code ?? "").trim().toUpperCase();
    if (!COUPON_CODE_RE.test(code)) {
      return jsonError(
        400,
        "invalid_code",
        "Código deve ter de 3 a 40 caracteres (A-Z, 0-9, _ ou -).",
      );
    }

    const rawType = String(body.discount_type ?? "percent").trim();
    const discountType = rawType === "fixed" ? "fixed" : rawType === "percent" ? "percent" : null;
    if (!discountType) {
      return jsonError(400, "invalid_discount_type", "Tipo de desconto deve ser percentual ou fixo.");
    }

    const discountValue = Math.round(Number(body.discount_value ?? 0));
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return jsonError(400, "invalid_discount_value", "Informe um valor de desconto maior que zero.");
    }
    if (discountType === "percent" && discountValue > 90) {
      return jsonError(400, "invalid_percent", "Desconto percentual máximo permitido é 90%.");
    }

    const minOrderCents = Math.max(0, Math.round(Number(body.min_order_cents ?? 0)));
    const maxUsesRaw = body.max_uses;
    const maxUses =
      maxUsesRaw === null || maxUsesRaw === undefined || maxUsesRaw === ""
        ? null
        : Math.round(Number(maxUsesRaw));

    if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) {
      return jsonError(400, "invalid_max_uses", "Limite de usos deve ser pelo menos 1.");
    }

    const expiresRaw = typeof body.expires_at === "string" ? body.expires_at.trim() : "";
    let expiresAt: string | null = null;
    if (expiresRaw) {
      const parsed = new Date(expiresRaw);
      if (Number.isNaN(parsed.getTime())) {
        return jsonError(400, "invalid_expires_at", "Data de expiração inválida.");
      }
      expiresAt = parsed.toISOString();
    }

    const description =
      typeof body.description === "string" && body.description.trim()
        ? body.description.trim().slice(0, 160)
        : null;

    const { data, error } = await auth.service
      .from("store_coupons")
      .insert({
        organization_id: auth.workspace.organizationId,
        code,
        description,
        discount_type: discountType,
        discount_value: discountValue,
        min_order_cents: minOrderCents,
        max_uses: maxUses,
        expires_at: expiresAt,
        active: body.active !== false,
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return jsonError(409, "duplicate_coupon", `Já existe um cupom com o código ${code}.`);
      }
      return toErrorResponse("admin.store.coupons.create", error, "Não foi possível criar o cupom.");
    }

    await recordAdminAudit(auth.service, {
      organizationId: auth.workspace.organizationId,
      actorId: auth.user.id,
      action: "INSERT",
      tableName: "store_coupons",
      recordId: data.id,
      newData: data,
    });

    revalidateStorefront();
    return Response.json({ coupon: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse("admin.store.coupons.create", err, "Erro ao criar cupom.");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireAdminWorkspace();
    if ("error" in auth) return auth.error;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return jsonError(400, "missing_id", "Informe o ID do cupom.");
    }

    if (typeof body?.active !== "boolean") {
      return jsonError(400, "invalid_active", "Informe o status ativo (booleano).");
    }

    const { data, error } = await auth.service
      .from("store_coupons")
      .update({
        active: body.active,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("organization_id", auth.workspace.organizationId)
      .select("*")
      .single();

    if (error || !data) {
      return toErrorResponse("admin.store.coupons.update", error, "Cupom não encontrado ou sem permissão.");
    }

    await recordAdminAudit(auth.service, {
      organizationId: auth.workspace.organizationId,
      actorId: auth.user.id,
      action: "UPDATE",
      tableName: "store_coupons",
      recordId: data.id,
      newData: { active: data.active, code: data.code },
    });

    revalidateStorefront();
    return Response.json({ coupon: data });
  } catch (err) {
    return toErrorResponse("admin.store.coupons.update", err, "Erro ao atualizar cupom.");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAdminWorkspace();
    if ("error" in auth) return auth.error;

    const url = new URL(request.url);
    const id = url.searchParams.get("id")?.trim();
    if (!id) {
      return jsonError(400, "missing_id", "Informe o ID do cupom.");
    }

    const { data: deleted, error } = await auth.service
      .from("store_coupons")
      .delete()
      .eq("id", id)
      .eq("organization_id", auth.workspace.organizationId)
      .select("id, code")
      .maybeSingle();

    if (error) {
      return toErrorResponse("admin.store.coupons.delete", error, "Não foi possível excluir o cupom.");
    }

    if (deleted) {
      await recordAdminAudit(auth.service, {
        organizationId: auth.workspace.organizationId,
        actorId: auth.user.id,
        action: "DELETE",
        tableName: "store_coupons",
        recordId: deleted.id,
        oldData: deleted,
      });
    }

    revalidateStorefront();
    return Response.json({ ok: true });
  } catch (err) {
    return toErrorResponse("admin.store.coupons.delete", err, "Erro ao excluir cupom.");
  }
}

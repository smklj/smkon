import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { recordAdminAudit } from "@/lib/admin/audit";
import type { Json } from "@/lib/supabase/database.types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;
  const canAccess = workspace.role === "owner" || workspace.role === "admin" || workspace.role === "analyst";
  if (!canAccess) return { response: jsonError(403, "forbidden", "Acesso restrito à equipe de atendimento.") } as const;
  const isSupervisor = workspace.role === "owner" || workspace.role === "admin";

  const service = createServiceClient();
  if (!service) return { response: jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SECRET_KEY.") } as const;
  return { supabase, workspace, userId: user.id, userEmail: user.email ?? "", isSupervisor, service } as const;
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export async function GET() {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const orgId = ctx.workspace.organizationId;

    await ctx.service.rpc("support_bootstrap_workspace", { p_organization_id: orgId });

    const [cannedRes, kbRes, incidentsRes, agentsRes, departmentsRes, categoriesRes, slaRes] = await Promise.all([
      ctx.service.from("support_canned_responses").select("*").eq("organization_id", orgId).order("title", { ascending: true }),
      ctx.service.from("support_kb_articles").select("*").eq("organization_id", orgId).order("updated_at", { ascending: false }),
      ctx.service.from("support_incidents").select("*").eq("organization_id", orgId).order("created_at", { ascending: false }),
      ctx.service.from("support_agents").select("*").eq("organization_id", orgId).order("display_name", { ascending: true }),
      ctx.service.from("support_departments").select("*").eq("organization_id", orgId).order("name", { ascending: true }),
      ctx.service.from("support_categories").select("*").eq("organization_id", orgId).order("position", { ascending: true }),
      ctx.service.from("support_sla_config").select("*").eq("organization_id", orgId).maybeSingle(),
    ]);

    return NextResponse.json({
      cannedResponses: cannedRes.data ?? [],
      kbArticles: kbRes.data ?? [],
      incidents: incidentsRes.data ?? [],
      agents: agentsRes.data ?? [],
      departments: departmentsRes.data ?? [],
      categories: categoriesRes.data ?? [],
      slaConfig: slaRes.data ?? null,
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.get", err, "Falha ao carregar recursos da Central de Suporte.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const orgId = ctx.workspace.organizationId;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.kind !== "string") return jsonError(400, "invalid_body", "Tipo de recurso obrigatório.");

    if (body.kind === "canned") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const textBody = typeof body.body === "string" ? body.body.trim() : "";
      const shortcut = typeof body.shortcut === "string" && body.shortcut.trim() ? body.shortcut.trim().toLowerCase() : null;
      const categorySlug = typeof body.category_slug === "string" && body.category_slug.trim() ? body.category_slug.trim() : null;
      if (title.length < 2 || textBody.length < 3) return jsonError(400, "invalid_canned", "Título e texto obrigatórios.");

      const { data, error } = await ctx.service
        .from("support_canned_responses")
        .insert({
          organization_id: orgId,
          title,
          body: textBody,
          shortcut,
          category_slug: categorySlug,
          created_by: ctx.userId,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (body.kind === "kb") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const textBody = typeof body.body === "string" ? body.body.trim() : "";
      const slug = slugify(typeof body.slug === "string" && body.slug.trim() ? body.slug : title);
      const visibility = body.visibility === "internal" ? "internal" : "public";
      const categorySlug = typeof body.category_slug === "string" && body.category_slug.trim() ? body.category_slug.trim() : "outros";
      if (title.length < 4 || textBody.length < 10 || slug.length < 2) {
        return jsonError(400, "invalid_kb", "Título (4+), slug e conteúdo (10+) obrigatórios.");
      }

      const { data, error } = await ctx.service
        .from("support_kb_articles")
        .insert({
          organization_id: orgId,
          slug,
          title,
          body: textBody,
          category_slug: categorySlug,
          visibility,
          is_published: body.is_published !== false,
          updated_by: ctx.userId,
        })
        .select("*")
        .single();
      if (error) throw error;

      await recordAdminAudit(ctx.service, {
        organizationId: orgId,
        actorId: ctx.userId,
        action: "INSERT",
        tableName: "support_kb_articles",
        recordId: data.id,
        newData: { title: data.title, visibility: data.visibility },
      });
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (body.kind === "incident") {
      if (!ctx.isSupervisor) return jsonError(403, "forbidden", "Apenas supervisores/admins abrem incidentes.");
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const severity = ["low", "medium", "high", "critical"].includes(String(body.severity)) ? String(body.severity) : "high";
      const publicNotice = typeof body.public_notice === "string" && body.public_notice.trim() ? body.public_notice.trim().slice(0, 600) : null;
      if (title.length < 4 || description.length < 4) return jsonError(400, "invalid_incident", "Título e descrição obrigatórios.");

      const { data, error } = await ctx.service
        .from("support_incidents")
        .insert({
          organization_id: orgId,
          title,
          description,
          severity,
          public_notice: publicNotice,
          show_public_banner: body.show_public_banner === true,
          affected_category_slug: typeof body.affected_category_slug === "string" ? body.affected_category_slug.trim() : null,
          created_by: ctx.userId,
        })
        .select("*")
        .single();
      if (error) throw error;

      await recordAdminAudit(ctx.service, {
        organizationId: orgId,
        actorId: ctx.userId,
        action: "INSERT",
        tableName: "support_incidents",
        recordId: data.id,
        newData: data,
      });
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (body.kind === "agent_presence") {
      const status = ["online", "busy", "away", "offline"].includes(String(body.availability_status))
        ? String(body.availability_status)
        : "online";
      const displayName =
        typeof body.display_name === "string" && body.display_name.trim().length >= 2
          ? body.display_name.trim().slice(0, 100)
          : ctx.userEmail.split("@")[0] || "Atendente";

      const { data, error } = await ctx.service
        .from("support_agents")
        .upsert(
          {
            organization_id: orgId,
            user_id: ctx.userId,
            display_name: displayName,
            support_role: ctx.isSupervisor ? "supervisor" : "agent",
            availability_status: status,
            last_seen_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,user_id" },
        )
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data });
    }

    if (body.kind === "sla_config") {
      if (!ctx.isSupervisor) return jsonError(403, "forbidden", "Apenas owner/admin altera SLA e horário comercial.");
      const startHour = Math.max(0, Math.min(22, Number(body.start_hour ?? 9)));
      const endHour = Math.max(startHour + 1, Math.min(24, Number(body.end_hour ?? 18)));
      const firstHours = Math.max(1, Math.min(240, Number(body.first_response_business_hours ?? 9)));
      const resHours = Math.max(1, Math.min(720, Number(body.resolution_business_hours ?? 27)));
      const holidays = Array.isArray(body.holidays)
        ? body.holidays.filter((h): h is string => typeof h === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h))
        : [];

      const { data, error } = await ctx.service
        .from("support_sla_config")
        .upsert(
          {
            organization_id: orgId,
            start_hour: startHour,
            end_hour: endHour,
            first_response_business_hours: firstHours,
            resolution_business_hours: resHours,
            holidays: holidays as unknown as Json,
            auto_assign_enabled: body.auto_assign_enabled !== false,
            updated_by: ctx.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id" },
        )
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data });
    }

    return jsonError(400, "unknown_kind", "Tipo de recurso desconhecido.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.post", err, "Falha ao salvar recurso de suporte.");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!body || !UUID_RE.test(id)) return jsonError(400, "invalid_id", "ID inválido.");

    if (body.kind === "incident") {
      if (!ctx.isSupervisor) return jsonError(403, "forbidden", "Apenas supervisores/admins atualizam incidentes.");
      const status = ["investigating", "identified", "monitoring", "resolved"].includes(String(body.status))
        ? String(body.status)
        : "monitoring";

      const { data, error } = await ctx.service
        .from("support_incidents")
        .update({
          status,
          show_public_banner: status === "resolved" ? false : body.show_public_banner === true,
          resolved_at: status === "resolved" ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId)
        .select("*")
        .single();
      if (error) throw error;

      // Resolução em lote opcional de tickets vinculados ao incidente
      if (status === "resolved" && body.resolveLinkedTickets === true) {
        await ctx.service
          .from("support_tickets")
          .update({ status: "resolved", resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("incident_id", id)
          .eq("organization_id", ctx.workspace.organizationId);
      }

      return NextResponse.json({ item: data });
    }

    return jsonError(400, "unknown_kind", "Tipo não suportado em PATCH.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.patch", err, "Falha ao atualizar recurso.");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;

    const kind = request.nextUrl.searchParams.get("kind") || "";
    const id = request.nextUrl.searchParams.get("id")?.trim() || "";
    if (!UUID_RE.test(id)) return jsonError(400, "invalid_id", "ID inválido.");

    if (kind === "canned") {
      const { error } = await ctx.service
        .from("support_canned_responses")
        .delete()
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    if (kind === "kb") {
      const { error } = await ctx.service
        .from("support_kb_articles")
        .delete()
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    return jsonError(400, "unknown_kind", "Tipo não suportado em DELETE.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.delete", err, "Falha ao excluir recurso.");
  }
}

import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import {
  ensureSupportBootstrap,
  getSupportSettings,
  type AnySupabase,
} from "@/lib/support/repository";
import {
  isValidArticleStatus,
  isValidIncidentSeverity,
  isValidIncidentStatus,
  isValidIncidentType,
  isValidUuid,
} from "@/lib/support/validation";
import { TICKET_PRIORITIES } from "@/lib/support/types";

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function GET() {
  try {
    const ctx = await requirePanelPermission("support.tickets.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    await ensureSupportBootstrap(db, organizationId);

    const [
      settings,
      queuesRes,
      categoriesRes,
      agentsRes,
      templatesRes,
      articlesRes,
      incidentsRes,
      slaRulesRes,
      notificationsRes,
    ] = await Promise.all([
      getSupportSettings(db, organizationId),
      db.from("support_queues").select("*").eq("organization_id", organizationId).order("name").limit(100),
      db.from("support_categories").select("*").eq("organization_id", organizationId).order("sort_order").limit(100),
      db.from("support_agents").select("*").eq("organization_id", organizationId).order("display_name").limit(100),
      db.from("support_templates").select("*").eq("organization_id", organizationId).order("category").limit(200),
      db.from("support_articles").select("*").eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(200),
      db.from("support_incidents").select("*").eq("organization_id", organizationId).order("started_at", { ascending: false }).limit(100),
      db.from("support_sla_rules").select("*").eq("organization_id", organizationId).order("priority").limit(100),
      db
        .from("support_notifications")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const firstError =
      queuesRes.error ||
      categoriesRes.error ||
      agentsRes.error ||
      templatesRes.error ||
      articlesRes.error ||
      incidentsRes.error ||
      slaRulesRes.error ||
      notificationsRes.error;
    if (firstError) throw firstError;

    return NextResponse.json({
      settings,
      queues: queuesRes.data ?? [],
      categories: categoriesRes.data ?? [],
      agents: agentsRes.data ?? [],
      templates: templatesRes.data ?? [],
      articles: articlesRes.data ?? [],
      incidents: incidentsRes.data ?? [],
      slaRules: slaRulesRes.data ?? [],
      notifications: notificationsRes.data ?? [],
      canManage: ctx.can("support.manage"),
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.get", err, "Falha ao carregar configurações de suporte.");
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.manage");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const resource = String(body.resource || "");

    if (resource === "template") {
      const title = String(body.title || "").trim();
      const category = String(body.category || "geral").trim();
      const text = String(body.body || "").trim();
      if (title.length < 2 || text.length < 5) {
        return jsonError(400, "invalid_template", "Informe título e texto da resposta pronta.");
      }
      const { data, error } = await db
        .from("support_templates")
        .insert({
          organization_id: organizationId,
          category: category.slice(0, 60),
          title: title.slice(0, 120),
          body: text.slice(0, 6000),
          variables: ["cliente", "protocolo", "pedido", "prazo_estimado"],
          created_by: ctx.user.id,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (resource === "article") {
      const title = String(body.title || "").trim();
      const category = String(body.category || "geral").trim();
      const summary = String(body.summary || "").trim();
      const text = String(body.body || "").trim();
      const status = isValidArticleStatus(body.status) ? body.status : "draft";
      if (title.length < 3 || text.length < 10) {
        return jsonError(400, "invalid_article", "Informe título (mín. 3) e conteúdo (mín. 10 caracteres).");
      }
      const slug = `${toSlug(title) || "artigo"}-${randomBytes(2).toString("hex")}`;
      const { data, error } = await db
        .from("support_articles")
        .insert({
          organization_id: organizationId,
          slug,
          category: category.slice(0, 60),
          title: title.slice(0, 160),
          summary: summary.slice(0, 400),
          body: text.slice(0, 20000),
          status,
          approved_by: status === "published" ? ctx.user.id : null,
          approved_at: status === "published" ? new Date().toISOString() : null,
          created_by: ctx.user.id,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (resource === "incident") {
      const title = String(body.title || "").trim();
      const summary = String(body.summary || "").trim();
      const incidentType = isValidIncidentType(body.incident_type) ? body.incident_type : "instability";
      const severity = isValidIncidentSeverity(body.severity) ? body.severity : "medium";
      if (title.length < 3) return jsonError(400, "invalid_incident", "Informe o título do incidente.");
      const now = new Date();
      const code = `INC-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}-${randomBytes(2).toString("hex").toUpperCase()}`;
      const { data, error } = await db
        .from("support_incidents")
        .insert({
          organization_id: organizationId,
          code,
          title: title.slice(0, 160),
          summary: summary.slice(0, 4000),
          incident_type: incidentType,
          severity,
          status: "investigating",
          confirmed_by: ctx.user.id,
          created_by: ctx.user.id,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (resource === "queue") {
      const name = String(body.name || "").trim();
      const description = String(body.description || "").trim();
      if (name.length < 2) return jsonError(400, "invalid_queue", "Informe o nome da fila.");
      const slug = toSlug(name) || `fila-${randomBytes(2).toString("hex")}`;
      const { data, error } = await db
        .from("support_queues")
        .insert({
          organization_id: organizationId,
          slug,
          name: name.slice(0, 80),
          description: description.slice(0, 400),
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (resource === "sla_rule") {
      const name = String(body.name || "").trim();
      const priority = String(body.priority || "normal");
      const firstMin = Number(body.first_response_minutes || 540);
      const resMin = Number(body.resolution_minutes || 1620);
      if (name.length < 2 || !(TICKET_PRIORITIES as readonly string[]).includes(priority)) {
        return jsonError(400, "invalid_sla", "Informe nome e prioridade válidos.");
      }
      const { data, error } = await db
        .from("support_sla_rules")
        .insert({
          organization_id: organizationId,
          name: name.slice(0, 100),
          priority,
          first_response_minutes: Math.max(15, Math.min(43200, Math.round(firstMin))),
          resolution_minutes: Math.max(30, Math.min(129600, Math.round(resMin))),
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (resource === "agent") {
      const userId = String(body.user_id || ctx.user.id);
      const displayName = String(body.display_name || ctx.user.email || "Atendente").trim();
      if (!isValidUuid(userId) || displayName.length < 2) {
        return jsonError(400, "invalid_agent", "Usuário ou nome de exibição inválido.");
      }
      const { data: member } = await db
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", organizationId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!member) {
        return jsonError(400, "invalid_agent", "O usuário informado não pertence a este workspace.");
      }
      const { data, error } = await db
        .from("support_agents")
        .upsert(
          {
            organization_id: organizationId,
            user_id: userId,
            display_name: displayName.slice(0, 100),
            is_active: body.is_active !== false,
            is_available: body.is_available !== false,
            is_supervisor: Boolean(body.is_supervisor),
            max_concurrent_tickets: Math.max(1, Math.min(200, Number(body.max_concurrent_tickets || 15))),
            specialties: Array.isArray(body.specialties) ? body.specialties.map(String).slice(0, 10) : [],
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,user_id" },
        )
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ item: data }, { status: 201 });
    }

    return jsonError(400, "unknown_resource", "Recurso administrativo não suportado.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.post", err, "Falha ao salvar recurso de suporte.");
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.manage");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const resource = String(body.resource || "");

    if (resource === "settings") {
      const payload: Record<string, unknown> = {
        organization_id: organizationId,
        updated_by: ctx.user.id,
        updated_at: new Date().toISOString(),
      };
      if (typeof body.timezone === "string" && body.timezone.trim()) payload.timezone = body.timezone.trim().slice(0, 64);
      if (typeof body.out_of_hours_message === "string") payload.out_of_hours_message = body.out_of_hours_message.trim().slice(0, 1000);
      if (typeof body.auto_routing_enabled === "boolean") payload.auto_routing_enabled = body.auto_routing_enabled;
      if (typeof body.first_response_target_business_days === "number") {
        payload.first_response_target_business_days = Math.max(1, Math.min(10, Math.round(body.first_response_target_business_days)));
      }
      if (typeof body.standard_response_estimate_business_days === "number") {
        payload.standard_response_estimate_business_days = Math.max(1, Math.min(30, Math.round(body.standard_response_estimate_business_days)));
      }
      if (typeof body.allow_customer_reopen_days === "number") {
        payload.allow_customer_reopen_days = Math.max(0, Math.min(90, Math.round(body.allow_customer_reopen_days)));
      }
      if (body.business_hours && typeof body.business_hours === "object" && !Array.isArray(body.business_hours)) {
        payload.business_hours = body.business_hours;
      }
      if (Array.isArray(body.holidays)) {
        payload.holidays = body.holidays.slice(0, 60);
      }

      const { data, error } = await db
        .from("support_settings")
        .upsert(payload, { onConflict: "organization_id" })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ settings: data });
    }

    if (resource === "incident") {
      const id = String(body.id || "");
      if (!isValidUuid(id)) return jsonError(400, "invalid_id", "ID do incidente inválido.");
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (isValidIncidentStatus(body.status)) {
        patch.status = body.status;
        if (body.status === "resolved") patch.resolved_at = new Date().toISOString();
        if (body.status === "closed") patch.closed_at = new Date().toISOString();
      }
      if (typeof body.root_cause === "string") patch.root_cause = body.root_cause.slice(0, 4000);
      if (typeof body.resolution_notes === "string") patch.resolution_notes = body.resolution_notes.slice(0, 4000);

      const { data, error } = await db
        .from("support_incidents")
        .update(patch)
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonError(404, "not_found", "Incidente não encontrado.");
      return NextResponse.json({ item: data });
    }

    if (resource === "article") {
      const id = String(body.id || "");
      if (!isValidUuid(id)) return jsonError(400, "invalid_id", "ID do artigo inválido.");
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (isValidArticleStatus(body.status)) {
        patch.status = body.status;
        if (body.status === "published") {
          patch.approved_by = ctx.user.id;
          patch.approved_at = new Date().toISOString();
        }
      }
      if (typeof body.title === "string" && body.title.trim().length >= 3) patch.title = body.title.trim().slice(0, 160);
      if (typeof body.body === "string" && body.body.trim().length >= 10) patch.body = body.body.trim().slice(0, 20000);

      const { data, error } = await db
        .from("support_articles")
        .update(patch)
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonError(404, "not_found", "Artigo não encontrado.");
      return NextResponse.json({ item: data });
    }

    return jsonError(400, "unknown_resource", "Recurso inválido.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.patch", err, "Falha ao atualizar recurso.");
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.manage");
    if ("response" in ctx) return ctx.response;
    const db = ctx.supabase as AnySupabase;

    const url = new URL(request.url);
    const resource = url.searchParams.get("resource") || "";
    const id = url.searchParams.get("id") || "";
    if (!isValidUuid(id)) return jsonError(400, "invalid_id", "Identificador inválido.");

    if (resource === "template") {
      const { error } = await db
        .from("support_templates")
        .delete()
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    if (resource === "sla_rule") {
      const { error } = await db
        .from("support_sla_rules")
        .delete()
        .eq("id", id)
        .eq("organization_id", ctx.workspace.organizationId);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    return jsonError(400, "unknown_resource", "Exclusão não permitida para este recurso.");
  } catch (err) {
    return toErrorResponse("api.admin.support.resources.delete", err, "Falha ao excluir recurso.");
  }
}

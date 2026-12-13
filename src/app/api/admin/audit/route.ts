import { NextResponse, type NextRequest } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import {
  AUDIT_PAGE_SIZE,
  auditErrorMessage,
  auditRange,
  describeAuditRow,
  paginateAudit,
  parseAuditFilters,
  type AuditRow,
} from "@/lib/admin/audit";
import { isMissingSchemaObject } from "@/lib/tenancy/members";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/audit?from=AAAA-MM-DD&to=AAAA-MM-DD&kind=&entity=&actor=&record=&before=
 *
 * Trilha de auditoria do workspace (Marco A2). Com a sessão do usuário: `public.admin_list_audit`
 * confere a permissão (`audit.read` completa; `audit.read_finance` só tabelas financeiras e sem
 * e-mail de colega), filtra, pagina por id e redige dados pessoais e segredos. A rota redige de
 * novo e descreve cada linha (criação, edição, exclusão, status, credencial, aprovação).
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePanelPermission(["audit.read", "audit.read_finance"]);
    if ("response" in ctx) return ctx.response;

    const parsed = parseAuditFilters(request.nextUrl.searchParams);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.message, code: "invalid_filter", field: parsed.field }, { status: 400 });
    }
    const filters = parsed.value;
    const range = auditRange(filters);

    // A função existe na migration 20261212234700_admin_roles_audit.sql, ainda fora do database.types.ts.
    const untyped = ctx.supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
    };
    const { data, error } = await untyped.rpc("admin_list_audit", {
      p_organization_id: ctx.workspace.organizationId,
      p_from: range.from,
      p_to: range.to,
      p_kind: filters.kind,
      p_table: filters.entity,
      p_actor_id: filters.actorId,
      p_record_id: filters.recordId,
      p_before_id: filters.beforeId,
      p_limit: AUDIT_PAGE_SIZE + 1,
    });

    if (error) {
      if (isMissingSchemaObject(error)) {
        return jsonError(503, "audit_unavailable", "A auditoria precisa da migration do Marco A2 neste ambiente.");
      }
      const code = error.message?.trim() ?? "";
      const message = auditErrorMessage(code);
      if (message) return jsonError(code === "forbidden" ? 403 : 400, code, message);
      throw error;
    }

    const rows = (Array.isArray(data) ? data : []) as AuditRow[];
    const page = paginateAudit(rows, AUDIT_PAGE_SIZE);
    return NextResponse.json({
      entries: page.items.map(describeAuditRow),
      nextBeforeId: page.nextBeforeId,
      scope: ctx.can("audit.read") ? "full" : "finance",
    });
  } catch (err) {
    return toErrorResponse("api.admin.audit.get", err, "Falha ao consultar a auditoria.");
  }
}

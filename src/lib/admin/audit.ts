/**
 * Trilha de auditoria persistida para mutações administrativas server-side.
 *
 * A tabela `audit_log` é append-only (gatilho `reject_mutation` impede UPDATE/DELETE até de
 * service_role). Quando rotas admin escrevem com service_role, `auth.uid()` no banco é nulo;
 * registrar aqui garante ator real, ação, entidade e snapshot antes → depois.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { log } from "@/lib/observability/log";

export type AdminAuditEntry = {
  organizationId: string;
  actorId: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  tableName: string;
  recordId: string;
  oldData?: unknown;
  newData?: unknown;
};

export async function recordAdminAudit(
  serviceClient: SupabaseClient<Database>,
  entry: AdminAuditEntry,
): Promise<void> {
  try {
    const { error } = await serviceClient.from("audit_log").insert({
      organization_id: entry.organizationId,
      actor_id: entry.actorId,
      action: entry.action,
      table_name: entry.tableName,
      record_id: entry.recordId,
      old_data: entry.oldData === undefined ? null : (entry.oldData as Json),
      new_data: entry.newData === undefined ? null : (entry.newData as Json),
    });
    if (error) {
      log("warn", "admin.audit.insert_failed", {
        table: entry.tableName,
        recordId: entry.recordId,
        error: error.message,
      });
    }
  } catch (err) {
    log("warn", "admin.audit.unhandled", {
      table: entry.tableName,
      recordId: entry.recordId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

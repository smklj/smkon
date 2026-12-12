import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorFields, log } from "@/lib/observability/log";
import { createServiceClient } from "@/lib/supabase/service";
import { EMPTY_WORKSPACE, type WorkspaceConnection, type WorkspaceIntegrations } from "@/lib/integrations/center";

/**
 * Estado das conexões do workspace para a Central de Integrações. Só metadados
 * (status e data da última sincronização): nenhuma coluna de token é selecionada.
 *
 * - source_connections (Mercado Livre, Hotmart): pela sessão, sob RLS.
 * - metricool_credentials: só o service_role lê a tabela; selecionamos status e datas,
 *   filtrando pelo workspace da sessão, depois de a rota/página conferir owner/admin.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

export async function loadWorkspaceIntegrations(session: AnyClient, organizationId: string): Promise<WorkspaceIntegrations> {
  try {
    const service = createServiceClient() as AnyClient | null;
    const [connections, metricool] = await Promise.all([
      session
        .from("source_connections")
        .select("provider,status,last_synced_at,display_name,created_at")
        .eq("organization_id", organizationId)
        .in("provider", ["mercado_livre", "hotmart"])
        .order("created_at", { ascending: false }),
      service
        ? service
            .from("metricool_credentials")
            .select("status,last_synced_at")
            .eq("organization_id", organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (connections.error) throw connections.error;
    if (metricool.error) throw metricool.error;

    type Row = { provider: string; status: string; last_synced_at: string | null; display_name: string | null };
    const rows = (connections.data ?? []) as Row[];
    const toConnection = (row: Row): WorkspaceConnection => ({ status: row.status, lastSyncedAt: row.last_synced_at, label: row.display_name });
    const ml = rows.find((row) => row.provider === "mercado_livre");
    const mc = metricool.data as { status: string; last_synced_at: string | null } | null;

    return {
      readable: true,
      mercadoLivre: ml ? toConnection(ml) : null,
      hotmart: rows.filter((row) => row.provider === "hotmart").map(toConnection),
      metricool: mc ? { status: mc.status, lastSyncedAt: mc.last_synced_at } : null,
    };
  } catch (error) {
    log("error", "admin.integrations.workspace", errorFields(error));
    return EMPTY_WORKSPACE;
  }
}

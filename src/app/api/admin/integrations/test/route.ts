import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { log } from "@/lib/observability/log";
import { checkStoreRateLimit } from "@/lib/security/store-security";
import { integrationCenter } from "@/lib/integrations/center";
import { isConnectionTestId, runConnectionTest } from "@/lib/integrations/connection-test";
import { loadOrgCredentials } from "@/lib/integrations/metricool/executor";
import { loadWorkspaceIntegrations } from "@/lib/admin/integrations-workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/integrations/test  { id: ConnectionTestId }
 *
 * "Testar conexão" da Central de Integrações. Só owner/admin, no máximo 10 testes por minuto por
 * pessoa. O teste só roda se o catálogo disser que a integração tem credencial para testar.
 * Nada do provedor (corpo, cabeçalho) nem da credencial volta na resposta ou vai para o log.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return jsonError(401, "not_authenticated", "Não autenticado.");
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return jsonError(409, "no_workspace", "Workspace ainda não criado.");
    if (workspace.role !== "owner" && workspace.role !== "admin") {
      return jsonError(403, "forbidden", "Só owner ou admin testa integrações.");
    }

    const limit = checkStoreRateLimit(`admin-integration-test:${user.id}`, 10, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Muitos testes seguidos. Tente de novo em ${limit.retryAfterSec} s.`, code: "rate_limited" },
        { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
      );
    }

    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    const id = body?.id;
    if (!isConnectionTestId(id)) return jsonError(400, "invalid_test", "Teste de conexão desconhecido.");

    const env = process.env;
    const organizationId = workspace.organizationId;
    const workspaceState = await loadWorkspaceIntegrations(supabase, organizationId);
    const item = integrationCenter(env, workspaceState).find((candidate) => candidate.testId === id);
    if (!item) return jsonError(409, "test_unavailable", "Esta integração ainda não tem credencial para testar.");

    const result = await runConnectionTest(id, {
      env,
      fetch: (input, init) => fetch(input, init),
      supabaseService: async () => {
        const service = createServiceClient();
        if (!service) return { ok: false, rejected: false };
        const { error: queryError } = await service.from("organizations").select("id", { count: "exact", head: true }).limit(1);
        if (!queryError) return { ok: true };
        // Só erros de autenticação da chave contam como recusa; o resto é instabilidade do banco/API.
        const rejected =
          queryError.code === "PGRST301" ||
          /invalid api key|jwt|unauthorized|no api key|apikey/i.test(queryError.message ?? "");
        return { ok: false, rejected };
      },
      metricool: async () => {
        const service = createServiceClient();
        if (!service) throw new Error("Metricool credentials not configured for this organization.");
        const { blogId, client } = await loadOrgCredentials(service, organizationId);
        const accounts = await client.listConnectedAccounts(blogId);
        return { accounts: accounts.length };
      },
    });

    log(result.ok ? "info" : "warn", "admin.integrations.test", {
      organizationId,
      integration: item.id,
      code: result.code,
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
    });

    return NextResponse.json({ integration: item.id, testedAt: new Date().toISOString(), ...result });
  } catch (error) {
    return toErrorResponse("api.admin.integrations.test", error, "Não foi possível executar o teste agora.");
  }
}

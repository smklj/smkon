import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { errorFields, log } from "@/lib/observability/log";
import { checkStoreRateLimit, sha256Hex } from "@/lib/security/store-security";
import { validateMetricoolCredentials } from "@/lib/admin/integration-input";
import { createMetricoolClient } from "@/lib/integrations/metricool/client";
import { loadMetricoolKeyring, sealMetricoolToken } from "@/lib/integrations/metricool/credentials";
import { syncMetricoolAccountsForOrg } from "@/lib/integrations/metricool/service";
import { metricoolStatus } from "@/lib/integrations/connection-test";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PUT /api/admin/integrations/metricool  { blogId, userToken }
 *
 * Salva (ou troca) a credencial do Metricool do workspace. Ordem: valida o formato → confere o
 * token no próprio Metricool (nada inválido é salvo) → cifra em envelope AES-256-GCM amarrado ao
 * workspace e ao blog → grava por `metricool_set_credentials` (service_role) → sincroniza as contas.
 * O token nunca volta na resposta nem vai para o log.
 */
export async function PUT(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return jsonError(401, "not_authenticated", "Não autenticado.");
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return jsonError(409, "no_workspace", "Workspace ainda não criado.");
    if (workspace.role !== "owner" && workspace.role !== "admin") {
      return jsonError(403, "forbidden", "Só owner ou admin troca credenciais de integração.");
    }

    const limit = checkStoreRateLimit(`admin-metricool-save:${user.id}`, 5, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Muitas tentativas. Tente de novo em ${limit.retryAfterSec} s.`, code: "rate_limited" },
        { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
      );
    }

    const parsed = validateMetricoolCredentials(await request.json().catch(() => null));
    if (!parsed.ok) {
      return NextResponse.json({ error: "Revise os campos destacados.", code: "invalid_input", fieldErrors: parsed.fieldErrors }, { status: 400 });
    }
    const { blogId, userToken } = parsed.value;

    const service = createServiceClient();
    if (!service) return jsonError(503, "service_not_configured", "Chave de servidor do Supabase ausente: cadastre SUPABASE_SECRET_KEY.");

    let keyring;
    try {
      keyring = loadMetricoolKeyring();
    } catch {
      return jsonError(503, "encryption_key_missing", "Chave de cifragem ausente ou inválida: cadastre INTEGRATION_TOKEN_ENCRYPTION_KEY.");
    }

    const client = createMetricoolClient({ userToken });
    try {
      await client.listConnectedAccounts(blogId);
    } catch (verifyError) {
      const status = metricoolStatus(verifyError);
      if (status === 401 || status === 403) {
        return NextResponse.json(
          { error: "O Metricool recusou o token.", code: "credential_rejected", fieldErrors: { userToken: "Token recusado pelo Metricool." } },
          { status: 422 },
        );
      }
      if (status === 404) {
        return NextResponse.json(
          { error: "O Metricool não achou esse blog para o token.", code: "blog_not_found", fieldErrors: { blogId: "Blog não encontrado para este token." } },
          { status: 422 },
        );
      }
      return jsonError(502, "provider_unavailable", "Não foi possível confirmar o token no Metricool agora. Nada foi salvo.");
    }

    const organizationId = workspace.organizationId;
    const envelope = sealMetricoolToken(userToken, organizationId, blogId, keyring);
    // A função existe na migration 20261121200000_metricool_credentials.sql, mas não no database.types.ts gerado.
    const untyped = service as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string; code?: string } | null }>;
    };
    const { error: saveError } = await untyped.rpc("metricool_set_credentials", {
      p_organization_id: organizationId,
      p_blog_id: blogId,
      p_user_token_hash: sha256Hex(userToken),
      p_encrypted_token: envelope,
    });
    if (saveError) throw saveError;

    // Registro sem valores (a trilha de auditoria completa chega no Marco A2).
    log("info", "admin.integrations.metricool.saved", { organizationId, actorId: user.id, blogId });

    let synced: number | null = null;
    try {
      synced = (await syncMetricoolAccountsForOrg(organizationId, { client, blogId })).syncedCount;
    } catch (syncError) {
      log("warn", "admin.integrations.metricool.sync_after_save", errorFields(syncError));
    }

    return NextResponse.json({ ok: true, synced });
  } catch (error) {
    return toErrorResponse("api.admin.integrations.metricool", error, "Não foi possível salvar a credencial agora.");
  }
}

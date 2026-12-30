import { NextResponse } from "next/server";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { isMissingSchemaObject } from "@/lib/tenancy/members";
import { errorFields, log } from "@/lib/observability/log";
import { sha256Hex } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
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
 * workspace e ao blog → grava por `admin_set_metricool_credentials` (service_role; confere a
 * permissão do autor no banco e registra a troca na auditoria, sem valor) → sincroniza as contas.
 * O token nunca volta na resposta nem vai para o log.
 */
export async function PUT(request: Request) {
  try {
    // A2: permissão integrations.manage (dono, administrador); o banco confere de novo.
    const ctx = await requirePanelPermission("integrations.manage");
    if ("response" in ctx) return ctx.response;
    const { user, workspace } = ctx;

    const limit = await consumeStoreRateLimit({
      scope: "admin_metricool_save",
      subject: user.id,
      maxRequests: 5,
      windowMs: 60_000,
    });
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

    const service = createServiceClientAs(user.id);
    if (!service) return jsonError(503, "service_not_configured", "Serviço administrativo indisponível no momento.");

    let keyring;
    try {
      keyring = loadMetricoolKeyring();
    } catch {
      return jsonError(503, "encryption_key_missing", "Configuração de criptografia de integrações indisponível no servidor.");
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
    const credential = {
      p_organization_id: organizationId,
      p_blog_id: blogId,
      p_user_token_hash: sha256Hex(userToken),
      p_encrypted_token: envelope,
    };
    let { error: saveError } = await untyped.rpc("admin_set_metricool_credentials", { ...credential, p_actor_id: user.id });
    if (saveError && isMissingSchemaObject(saveError)) {
      // Banco ainda sem a migration do A2: grava pelo caminho antigo (sem trilha no banco) e avisa no log.
      log("warn", "admin.integrations.metricool.audit_unavailable", { organizationId });
      ({ error: saveError } = await untyped.rpc("metricool_set_credentials", credential));
    }
    if (saveError?.message?.includes("forbidden")) {
      return jsonError(403, "forbidden", "Seu papel não permite trocar credenciais de integração.");
    }
    if (saveError) throw saveError;

    // Sem valores: a trilha completa (quem, quando, quais campos) fica na auditoria do banco.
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

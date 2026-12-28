/**
 * "Testar conexão" da Central de Integrações (Agendamento 2 · Marco A1).
 *
 * Cada teste faz UMA chamada de leitura, sem custo e sem efeito colateral no provedor
 * (exceção documentada: o destino de logs recebe um registro de teste). O resultado nunca
 * carrega corpo de resposta, cabeçalho ou credencial: só código, mensagem fixa em pt-BR,
 * latência e detalhes escolhidos a dedo (ex.: "sandbox"). Dependências injetadas para teste.
 */
import { GATEWAY_BASE_URL } from "../agents/executor/transport.ts";
import type { ConnectionTestId } from "./center.ts";

type Env = Readonly<Record<string, string | undefined>>;
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ConnectionTestCode =
  | "ok"
  | "ok_unverified"
  | "missing_credential"
  | "credential_rejected"
  | "rate_limited"
  | "provider_unavailable"
  | "unexpected_status"
  | "timeout"
  | "unreachable"
  | "not_configured"
  | "stored_credential_unreadable";

export type ConnectionTestResult = {
  ok: boolean;
  code: ConnectionTestCode;
  message: string;
  latencyMs: number;
  /** HTTP status do provedor, quando houve resposta. */
  httpStatus?: number;
  details?: Record<string, string | number | boolean>;
};

export type ConnectionTestDeps = {
  env: Env;
  fetch: FetchLike;
  now?: () => number;
  timeoutMs?: number;
  /** Consulta de leitura com a chave de servidor (cliente de serviço do Supabase). */
  supabaseService?: () => Promise<{ ok: true } | { ok: false; rejected: boolean }>;
  /** Lista as contas do Metricool com a credencial cifrada do workspace. */
  metricool?: () => Promise<{ accounts: number }>;
};

export const CONNECTION_TEST_IDS: readonly ConnectionTestId[] = [
  "supabase_public",
  "supabase_service",
  "mercado_pago",
  "melhor_envio",
  "gemini",
  "openai_gateway",
  "metricool",
  "log_drain",
];

export function isConnectionTestId(value: unknown): value is ConnectionTestId {
  return typeof value === "string" && (CONNECTION_TEST_IDS as readonly string[]).includes(value);
}

const MESSAGES: Record<ConnectionTestCode, string> = {
  ok: "Conexão confirmada pelo provedor.",
  ok_unverified: "Provedor alcançável, mas a chave só é conferida na primeira chamada paga.",
  missing_credential: "Credencial ausente neste ambiente.",
  credential_rejected: "O provedor recusou a credencial. Gere uma nova e atualize o secret.",
  rate_limited: "O provedor limitou as chamadas agora. Tente de novo em alguns minutos.",
  provider_unavailable: "O provedor está fora do ar ou instável. Tente de novo em alguns minutos.",
  unexpected_status: "O provedor respondeu de um jeito inesperado.",
  timeout: "O provedor não respondeu a tempo.",
  unreachable: "Não foi possível alcançar o provedor a partir do servidor.",
  not_configured: "Este teste não está disponível neste ambiente.",
  stored_credential_unreadable: "A credencial salva não abre mais (chave de cifragem trocada ou dado corrompido). Salve o token de novo.",
};

const DEFAULT_TIMEOUT_MS = 8000;

function result(code: ConnectionTestCode, latencyMs: number, extra: Partial<ConnectionTestResult> = {}): ConnectionTestResult {
  return { ok: code === "ok" || code === "ok_unverified", code, message: MESSAGES[code], latencyMs, ...extra };
}

/** Classifica um status HTTP de erro. `rejectOn400` para provedores que respondem 400 a chave inválida (Google). */
export function classifyStatus(status: number, rejectOn400 = false): ConnectionTestCode {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 403 || (rejectOn400 && status === 400)) return "credential_rejected";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  return "unexpected_status";
}

const env1 = (env: Env, name: string) => env[name]?.trim() || "";

type Call = { url: string; init: RequestInit; rejectOn400?: boolean };

async function timed(
  deps: ConnectionTestDeps,
  call: Call,
): Promise<{ response: Response; latencyMs: number } | { failure: "timeout" | "unreachable"; latencyMs: number }> {
  const now = deps.now ?? Date.now;
  const started = now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await deps.fetch(call.url, { ...call.init, signal: controller.signal, cache: "no-store", redirect: "manual" });
    return { response, latencyMs: Math.max(0, Math.round(now() - started)) };
  } catch {
    return { failure: controller.signal.aborted ? "timeout" : "unreachable", latencyMs: Math.max(0, Math.round(now() - started)) };
  } finally {
    clearTimeout(timer);
  }
}

async function httpTest(
  deps: ConnectionTestDeps,
  call: Call,
  onOk?: (response: Response) => Promise<Record<string, string | number | boolean> | undefined>,
): Promise<ConnectionTestResult> {
  const outcome = await timed(deps, call);
  if ("failure" in outcome) return result(outcome.failure, outcome.latencyMs);
  const code = classifyStatus(outcome.response.status, call.rejectOn400);
  if (code !== "ok") return result(code, outcome.latencyMs, { httpStatus: outcome.response.status });
  let details: Record<string, string | number | boolean> | undefined;
  try {
    details = onOk ? await onOk(outcome.response) : undefined;
  } catch {
    details = undefined;
  }
  return result("ok", outcome.latencyMs, { httpStatus: outcome.response.status, ...(details ? { details } : {}) });
}

function missing(): ConnectionTestResult {
  return result("missing_credential", 0);
}

export async function runConnectionTest(id: ConnectionTestId, deps: ConnectionTestDeps): Promise<ConnectionTestResult> {
  const { env } = deps;
  switch (id) {
    case "supabase_public": {
      const url = env1(env, "NEXT_PUBLIC_SUPABASE_URL");
      const key = env1(env, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
      if (!url || !key) return missing();
      let health: string;
      try {
        health = new URL("/auth/v1/health", url).toString();
      } catch {
        return result("not_configured", 0);
      }
      return httpTest(deps, { url: health, init: { method: "GET", headers: { apikey: key, accept: "application/json" } } });
    }

    case "supabase_service": {
      if (!env1(env, "SUPABASE_SECRET_KEY")) return missing();
      if (!deps.supabaseService) return result("not_configured", 0);
      const now = deps.now ?? Date.now;
      const started = now();
      try {
        const outcome = await deps.supabaseService();
        const latencyMs = Math.max(0, Math.round(now() - started));
        if (outcome.ok) return result("ok", latencyMs);
        return result(outcome.rejected ? "credential_rejected" : "provider_unavailable", latencyMs);
      } catch {
        return result("unreachable", Math.max(0, Math.round(now() - started)));
      }
    }

    case "mercado_pago": {
      const token = env1(env, "MERCADO_PAGO_ACCESS_TOKEN");
      if (!token) return missing();
      return httpTest(
        deps,
        { url: "https://api.mercadopago.com/users/me", init: { method: "GET", headers: { authorization: `Bearer ${token}`, accept: "application/json" } } },
        async (response) => {
          const body = (await response.json()) as { site_id?: unknown };
          return {
            modo: token.startsWith("TEST-") ? "sandbox" : "produção",
            ...(typeof body.site_id === "string" && /^[A-Z]{3}$/.test(body.site_id) ? { site: body.site_id } : {}),
          };
        },
      );
    }

    case "melhor_envio": {
      const token = env1(env, "MELHOR_ENVIO_TOKEN");
      if (!token) return missing();
      const useSandbox = env1(env, "MELHOR_ENVIO_SANDBOX") === "true";
      const base = useSandbox ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";
      const userAgent = env1(env, "MELHOR_ENVIO_USER_AGENT") || "SMKON Commerce (contato@smkon.com.br)";
      return httpTest(deps, {
        url: `${base}/api/v2/me`,
        init: {
          method: "GET",
          headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": userAgent },
        },
      });
    }

    case "gemini": {
      const key = env1(env, "GEMINI_API_KEY");
      if (!key) return missing();
      return httpTest(
        deps,
        {
          url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
          init: { method: "GET", headers: { "x-goog-api-key": key, accept: "application/json" } },
          rejectOn400: true,
        },
      );
    }

    case "openai_gateway": {
      const key = env1(env, "AI_GATEWAY_API_KEY");
      if (!key) return missing();
      if (env1(env, "AGENT_MODEL_AUTH") === "oidc") return result("not_configured", 0);
      const headers = { authorization: `Bearer ${key}`, accept: "application/json" };
      const credits = await timed(deps, { url: `${GATEWAY_BASE_URL}/credits`, init: { method: "GET", headers } });
      if ("failure" in credits) return result(credits.failure, credits.latencyMs);
      if (credits.response.status !== 404) {
        const code = classifyStatus(credits.response.status);
        return result(code, credits.latencyMs, { httpStatus: credits.response.status });
      }
      // Sem endpoint autenticado gratuito: confirma só que o gateway responde, sem fingir que validou a chave.
      const models = await timed(deps, { url: `${GATEWAY_BASE_URL}/models`, init: { method: "GET", headers } });
      if ("failure" in models) return result(models.failure, models.latencyMs);
      const code = classifyStatus(models.response.status);
      return result(code === "ok" ? "ok_unverified" : code, credits.latencyMs + models.latencyMs, { httpStatus: models.response.status });
    }

    case "metricool": {
      if (!deps.metricool) return result("not_configured", 0);
      const now = deps.now ?? Date.now;
      const started = now();
      try {
        const { accounts } = await deps.metricool();
        return result("ok", Math.max(0, Math.round(now() - started)), { details: { contas: accounts } });
      } catch (error) {
        const latencyMs = Math.max(0, Math.round(now() - started));
        const status = metricoolStatus(error);
        if (status === null) return result("unreachable", latencyMs);
        if (status === 0) return result("missing_credential", latencyMs);
        if (status === -1) return result("stored_credential_unreadable", latencyMs);
        return result(classifyStatus(status), latencyMs, { httpStatus: status });
      }
    }

    case "log_drain": {
      const url = env1(env, "LOG_DRAIN_URL");
      if (!url) return missing();
      const token = env1(env, "LOG_DRAIN_TOKEN");
      const body = JSON.stringify({
        ts: new Date((deps.now ?? Date.now)()).toISOString(),
        level: "info",
        scope: "integrations.connection_test",
        message: "Teste de conexão da Central de Integrações do SMKON.",
        service: "smkon",
        ...(env1(env, "SMKON_ENV") ? { env: env1(env, "SMKON_ENV") } : {}),
      });
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (token) headers.authorization = `Bearer ${token}`;
      return httpTest(deps, { url, init: { method: "POST", headers, body } });
    }
  }
}

/**
 * Status HTTP de um erro do cliente do Metricool ("... failed with status 401").
 * 0 = credencial não configurada; -1 = envelope cifrado não abre (chave trocada/corrompido);
 * null = falha de rede/desconhecida.
 */
export function metricoolStatus(error: unknown): number | null {
  const message = error instanceof Error ? error.message : "";
  if (/credentials not configured/i.test(message)) return 0;
  if (/encrypted token|token authentication failed|decryption key|token payload|keyring|is not configured\./i.test(message)) return -1;
  const match = /status (\d{3})/.exec(message);
  return match ? Number(match[1]) : null;
}

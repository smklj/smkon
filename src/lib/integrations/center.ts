/**
 * Central de Integrações (Agendamento 2 · Marco A1).
 *
 * Função pura sobre o ambiente e o estado das conexões do workspace: diz, para cada conector,
 * se ele está "Conectado", "Pendente de credencial", com valor inválido, desligado, ou se ainda
 * não existe no código. Nenhum valor de segredo sai daqui: só nomes de variáveis e uma máscara
 * que não revela caracteres de segredo (valores públicos mostram só prefixo e final).
 *
 * Regra da casa (ADR-006): toda integração nova entra neste catálogo com status honesto e,
 * quando houver chamada de saída sem custo, um "Testar conexão" em ./connection-test.ts.
 */
import { loadTokenKeyring } from "./shared/token-envelope.ts";
import { loadMercadoLivreTokenKeyring } from "./mercado-livre/token-crypto.ts";
import { googleApiKey } from "../agents/executor/transport.ts";
import { readinessChecks, type ReadinessCheck } from "../readiness/checks.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type IntegrationCategory =
  | "nucleo"
  | "pagamento"
  | "frete"
  | "email"
  | "analytics"
  | "ia"
  | "redes"
  | "marketplaces"
  | "studio"
  | "observabilidade";

export const CATEGORY_LABEL: Record<IntegrationCategory, string> = {
  nucleo: "Núcleo e banco",
  pagamento: "Pagamento",
  frete: "Frete",
  email: "E-mail",
  analytics: "Analytics",
  ia: "Modelo de IA",
  redes: "Redes sociais",
  marketplaces: "Marketplaces e afiliados",
  studio: "APIs do Content Studio",
  observabilidade: "Observabilidade",
};

export const CATEGORY_ORDER: readonly IntegrationCategory[] = [
  "nucleo",
  "pagamento",
  "frete",
  "ia",
  "redes",
  "marketplaces",
  "studio",
  "email",
  "analytics",
  "observabilidade",
];

/**
 * connected            credencial presente e com formato válido (ou conta do workspace conectada)
 * pending_credential   falta credencial obrigatória
 * invalid              há valor, mas o formato ou o modo não funciona neste ambiente
 * off                  opcional ou desligado de propósito
 * not_implemented      não existe integração no código (a tela diz isso em vez de fingir)
 * local                roda no navegador do usuário, sem credencial
 */
export type IntegrationState = "connected" | "pending_credential" | "invalid" | "off" | "not_implemented" | "local";

export const STATE_LABEL: Record<IntegrationState, string> = {
  connected: "Conectado",
  pending_credential: "Pendente de credencial",
  invalid: "Valor inválido",
  off: "Desligado",
  not_implemented: "Sem integração",
  local: "No navegador",
};

export const STATE_TONE: Record<IntegrationState, "ok" | "warn" | "danger" | "neutral" | "info"> = {
  connected: "ok",
  pending_credential: "warn",
  invalid: "danger",
  off: "neutral",
  not_implemented: "neutral",
  local: "info",
};

/**
 * secret     segredo de servidor no Worker da Cloudflare (`npx wrangler secret put NOME`)
 * build      valor público NEXT_PUBLIC_* embutido no build (GitHub Secrets do workflow de deploy)
 * config     variável de texto do Worker que não é segredo
 * workspace  credencial do próprio workspace, cifrada no banco (tela desta Central)
 */
export type CredentialKind = "secret" | "build" | "config" | "workspace";

export const KIND_LABEL: Record<CredentialKind, string> = {
  secret: "Secret do Worker",
  build: "Variável de build",
  config: "Variável do Worker",
  workspace: "Credencial do workspace",
};

export type CredentialField = {
  name: string;
  kind: CredentialKind;
  required: boolean;
  present: boolean;
  /** false = presente com formato inválido. */
  valid: boolean;
  /** Máscara segura para exibir. Nunca contém caracteres de um segredo. */
  display: string;
};

/** Conectores com teste de conexão real implementado em ./connection-test.ts. */
export type ConnectionTestId =
  | "supabase_public"
  | "supabase_service"
  | "mercado_pago"
  | "melhor_envio"
  | "gemini"
  | "openai_gateway"
  | "metricool"
  | "log_drain";

export type IntegrationItem = {
  id: string;
  category: IntegrationCategory;
  title: string;
  /** O que a integração libera, em uma frase. */
  purpose: string;
  state: IntegrationState;
  fields: CredentialField[];
  /** Avisos honestos sobre o comportamento atual (modo simulação, variável ignorada...). */
  notes: string[];
  /** Presente só quando o teste existe e há credencial para testar. */
  testId?: ConnectionTestId;
  /** Teste existe, mas está bloqueado (motivo para a tela). */
  testBlockedReason?: string;
};

export type WorkspaceConnection = {
  status: "connected" | "pending" | "error" | "disconnected" | "revoked" | string;
  lastSyncedAt: string | null;
  label?: string | null;
};

/** Estado das conexões do workspace lido do banco. `null` = não foi possível ler (sem workspace/RLS). */
export type WorkspaceIntegrations = {
  metricool: WorkspaceConnection | null;
  mercadoLivre: WorkspaceConnection | null;
  hotmart: WorkspaceConnection[];
  readable: boolean;
};

export const EMPTY_WORKSPACE: WorkspaceIntegrations = { metricool: null, mercadoLivre: null, hotmart: [], readable: false };

const MASK = "••••••••";

const has = (env: Env, name: string) => typeof env[name] === "string" && env[name]!.trim().length > 0;

function isHttpUrl(value: string, httpsOnly = false): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    if (httpsOnly) return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    return url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Máscara para exibir uma credencial. Segredos nunca revelam caracteres (nem o final): só que estão
 * definidos e o tamanho em faixa. Valores públicos mostram a origem (URL) ou prefixo + 4 últimos.
 */
export function maskCredential(kind: CredentialKind, value: string | undefined): string {
  const raw = value?.trim() ?? "";
  if (!raw) return "não definida";
  if (kind === "secret" || kind === "workspace") return `${MASK} definida`;
  if (isHttpUrl(raw)) {
    try {
      return new URL(raw).origin;
    } catch {
      /* cai na regra abaixo */
    }
  }
  if (raw.length <= 12) return raw.length <= 6 ? raw : `${raw.slice(0, 2)}…${raw.slice(-2)}`;
  return `${raw.slice(0, 8)}…${raw.slice(-4)}`;
}

function field(env: Env, name: string, kind: CredentialKind, required: boolean, validate?: (value: string) => boolean): CredentialField {
  const present = has(env, name);
  const valid = !present || !validate ? true : validate(env[name]!.trim());
  return { name, kind, required, present, valid, display: maskCredential(kind, env[name]) };
}

function keyringValid(load: () => unknown): boolean {
  try {
    load();
    return true;
  } catch {
    return false;
  }
}

/** Estado a partir dos campos: inválido > pendente > conectado. */
function stateFromFields(fields: readonly CredentialField[]): IntegrationState {
  if (fields.some((f) => f.present && !f.valid)) return "invalid";
  if (fields.some((f) => f.required && !f.present)) return "pending_credential";
  return "connected";
}

function readinessState(check: ReadinessCheck | undefined): IntegrationState {
  if (!check) return "pending_credential";
  return check.status === "ready" ? "connected" : check.status === "invalid" ? "invalid" : check.status === "off" ? "off" : "pending_credential";
}

function readinessFields(check: ReadinessCheck | undefined, env: Env): CredentialField[] {
  if (!check) return [];
  const names = [...new Set([...check.missing, ...check.invalid])];
  return names.map((name) => ({
    name,
    kind: name.startsWith("NEXT_PUBLIC_") ? "build" : /KEY|SECRET|TOKEN/.test(name) ? "secret" : "config",
    required: check.missing.includes(name),
    present: has(env, name),
    valid: !check.invalid.includes(name),
    display: maskCredential(/KEY|SECRET|TOKEN/.test(name) ? "secret" : "config", env[name]),
  }));
}

function workspaceField(name: string, connection: WorkspaceConnection | null): CredentialField {
  const present = connection?.status === "connected";
  return { name, kind: "workspace", required: true, present, valid: true, display: present ? `${MASK} salva` : "não salva" };
}

function lastSync(connection: WorkspaceConnection | null): string | null {
  if (!connection?.lastSyncedAt) return null;
  const date = new Date(connection.lastSyncedAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

/** Catálogo completo da Central, na ordem de exibição dentro de cada categoria. */
export function integrationCenter(env: Env, workspace: WorkspaceIntegrations = EMPTY_WORKSPACE): IntegrationItem[] {
  const items: IntegrationItem[] = [];
  const readiness = readinessChecks(env);
  const byId = (id: string) => readiness.find((check) => check.id === id);
  const serviceField = field(env, "SUPABASE_SECRET_KEY", "secret", true);

  // ── Núcleo ────────────────────────────────────────────────────────────────
  {
    const fields = [
      field(env, "NEXT_PUBLIC_SUPABASE_URL", "build", true, (v) => isHttpUrl(v, true)),
      field(env, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "build", true, (v) => v.length >= 20 && !/\s/.test(v)),
    ];
    const state = stateFromFields(fields);
    items.push({
      id: "supabase",
      category: "nucleo",
      title: "Supabase (banco e login)",
      purpose: "Login, catálogo da loja, Content Studio, aprovação e todo dado do workspace.",
      state,
      fields,
      notes: [],
      testId: state === "connected" ? "supabase_public" : undefined,
      testBlockedReason: state === "connected" ? undefined : "Defina a URL e a chave publicável antes de testar.",
    });
  }
  {
    const fields = [serviceField];
    const state = stateFromFields(fields);
    items.push({
      id: "supabase-service",
      category: "nucleo",
      title: "Chave de servidor do Supabase",
      purpose: "Webhooks de venda, integrações cifradas, limite de tentativas de login, agentes e ações aprovadas.",
      state,
      fields,
      notes: [],
      testId: state === "connected" ? "supabase_service" : undefined,
      testBlockedReason: state === "connected" ? undefined : "Cadastre SUPABASE_SECRET_KEY antes de testar.",
    });
  }
  {
    const fields = [field(env, "NEXT_PUBLIC_SITE_URL", "build", true, (v) => isHttpUrl(v))];
    items.push({
      id: "site-url",
      category: "nucleo",
      title: "Endereço público do site",
      purpose: "Links de confirmação de conta, convites, retorno do pagamento e URL do webhook.",
      state: stateFromFields(fields),
      fields,
      notes: [],
    });
  }
  {
    const fields = [field(env, "STORE_TOKEN_ENCRYPTION_KEY", "secret", false, (v) => v.length >= 32)];
    const notes = has(env, "STORE_TOKEN_ENCRYPTION_KEY")
      ? []
      : has(env, "SUPABASE_SECRET_KEY")
        ? ["Sem chave própria, a assinatura usa SUPABASE_SECRET_KEY: trocar essa chave invalida os links de pedido já enviados."]
        : ["Sem chave própria nem SUPABASE_SECRET_KEY, a assinatura usa uma chave temporária por instância: links de pedido param de valer."];
    items.push({
      id: "store-signing",
      category: "nucleo",
      title: "Assinatura dos links de pedido",
      purpose: "Cookie que libera ao comprador a página do próprio pedido.",
      state: fields[0].present ? stateFromFields(fields) : has(env, "SUPABASE_SECRET_KEY") ? "connected" : "pending_credential",
      fields,
      notes,
    });
  }

  // ── Pagamento ─────────────────────────────────────────────────────────────
  {
    const token = env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ?? "";
    const fields = [
      field(env, "MERCADO_PAGO_ACCESS_TOKEN", "secret", true, (v) => /^(APP_USR|TEST)-[A-Za-z0-9-]{20,}$/.test(v)),
      field(env, "MERCADO_PAGO_WEBHOOK_SECRET", "secret", true, (v) => v.length >= 16),
    ];
    const state = stateFromFields(fields);
    const notes: string[] = [];
    if (!token) notes.push("Sem access token o checkout roda em modo simulação: o Pix exibido não é cobrado de verdade.");
    if (token.startsWith("TEST-")) notes.push("Token de teste (sandbox): nenhum pagamento real é cobrado.");
    if (!has(env, "MERCADO_PAGO_WEBHOOK_SECRET")) notes.push("Sem o segredo do webhook, toda notificação é recusada (401) e o pedido não muda para pago.");
    notes.push("URL do webhook para cadastrar no Mercado Pago: /api/webhooks/mercadopago.");
    items.push({
      id: "mercado-pago",
      category: "pagamento",
      title: "Mercado Pago (Pix e cartão)",
      purpose: "Cobrança do checkout da loja e confirmação do pagamento por webhook.",
      state,
      fields,
      notes,
      testId: token && fields[0].valid ? "mercado_pago" : undefined,
      testBlockedReason: token && fields[0].valid ? undefined : "Cadastre um MERCADO_PAGO_ACCESS_TOKEN válido antes de testar.",
    });
  }
  items.push({
    id: "stripe",
    category: "pagamento",
    title: "Stripe",
    purpose: "Pagamento internacional.",
    state: "not_implemented",
    fields: [],
    notes: [
      "STRIPE_SECRET_KEY e STRIPE_WEBHOOK_SECRET estão no .env.example, mas nenhum código usa: definir as variáveis não liga nada.",
    ],
  });

  // ── Frete ─────────────────────────────────────────────────────────────────
  {
    const fields = [field(env, "MELHOR_ENVIO_TOKEN", "secret", true, (v) => v.length >= 20 && !/\s/.test(v))];
    const state = stateFromFields(fields);
    const notes: string[] = [];
    if (!fields[0].present) notes.push("Sem token a loja mostra uma tabela estimada própria, marcada como estimativa para o comprador.");
    notes.push("A cotação usa sempre o ambiente de produção do Melhor Envio: MELHOR_ENVIO_SANDBOX não é lida pelo código, então token de sandbox falha.");
    items.push({
      id: "melhor-envio",
      category: "frete",
      title: "Melhor Envio",
      purpose: "Cotação real de Correios e transportadoras no carrinho e no checkout.",
      state,
      fields,
      notes,
      testId: state === "connected" ? "melhor_envio" : undefined,
      testBlockedReason: state === "connected" ? undefined : "Cadastre MELHOR_ENVIO_TOKEN antes de testar.",
    });
  }

  // ── Modelo de IA (ADR-005) ────────────────────────────────────────────────
  const oidc = env.AGENT_MODEL_AUTH?.trim() === "oidc";
  {
    const fields = [field(env, "GEMINI_API_KEY", "secret", false, (v) => googleApiKey({ GEMINI_API_KEY: v }) !== null)];
    const state = fields[0].present ? stateFromFields(fields) : "off";
    items.push({
      id: "gemini",
      category: "ia",
      title: "Gemini direto (Google AI Studio)",
      purpose: "Caminho recomendado na Cloudflare: modelos google/… chamados direto na conta Google.",
      state,
      fields,
      notes: fields[0].present ? [] : ["Opcional se houver gateway OpenAI-compatível; recomendado para modelos google/…"],
      testId: state === "connected" ? "gemini" : undefined,
      testBlockedReason: state === "connected" ? undefined : "Cadastre GEMINI_API_KEY antes de testar.",
    });
  }
  {
    const keyField = field(env, "AI_GATEWAY_API_KEY", "secret", false, (v) => v.length >= 20 && !/\s/.test(v));
    const authField: CredentialField = {
      name: "AGENT_MODEL_AUTH",
      kind: "config",
      required: false,
      present: has(env, "AGENT_MODEL_AUTH"),
      valid: !oidc,
      display: env.AGENT_MODEL_AUTH?.trim() || "não definida",
    };
    const fields = oidc ? [keyField, authField] : [keyField];
    const state = oidc ? "invalid" : keyField.present ? stateFromFields([keyField]) : "off";
    const notes = oidc
      ? ["AGENT_MODEL_AUTH=oidc dependia do token OIDC que só a Vercel injeta: indisponível na Cloudflare (ADR-005). Remova a variável e use GEMINI_API_KEY ou AI_GATEWAY_API_KEY."]
      : keyField.present
        ? []
        : ["Opcional se houver GEMINI_API_KEY. Necessário só para modelos que não são google/…"];
    notes.push("Hoje o destino é fixo em ai-gateway.vercel.sh (cobrado em créditos): com a regra de custo zero, prefira GEMINI_API_KEY.");
    items.push({
      id: "openai-gateway",
      category: "ia",
      title: "Gateway OpenAI-compatível",
      purpose: "Modelos de outros provedores por uma API compatível com OpenAI, com chave própria.",
      state,
      fields,
      notes,
      testId: !oidc && keyField.present && keyField.valid ? "openai_gateway" : undefined,
      testBlockedReason: oidc ? "Modo OIDC indisponível na Cloudflare." : keyField.present ? undefined : "Cadastre AI_GATEWAY_API_KEY antes de testar.",
    });
  }
  {
    const check = byId("ai-assist");
    items.push({
      id: "ai-model",
      category: "ia",
      title: "Modelo e teto de gasto",
      purpose: "Qual modelo a IA dos módulos e os agentes usam, e o teto mensal em USD.",
      state: readinessState(check),
      fields: readinessFields(check, env),
      notes: check?.hint ? [check.hint] : [],
    });
  }
  {
    const check = byId("agents");
    items.push({
      id: "agents-worker",
      category: "ia",
      title: "Worker dos agentes (Cron)",
      purpose: "Execução agendada dos agentes Planner → Executor → Verifier, sem publicar nada.",
      state: readinessState(check),
      fields: readinessFields(check, env),
      notes: check?.hint ? [check.hint] : [],
    });
  }

  // ── Redes sociais (Metricool) ─────────────────────────────────────────────
  {
    const keyPresent = has(env, "INTEGRATION_TOKEN_ENCRYPTION_KEY");
    const keyOk = keyPresent && keyringValid(() => loadTokenKeyring("INTEGRATION_TOKEN_ENCRYPTION_KEY", "INTEGRATION_TOKEN_ENCRYPTION_KEY_ID", env));
    const keyField: CredentialField = {
      name: "INTEGRATION_TOKEN_ENCRYPTION_KEY",
      kind: "secret",
      required: true,
      present: keyPresent,
      valid: !keyPresent || keyOk,
      display: maskCredential("secret", env.INTEGRATION_TOKEN_ENCRYPTION_KEY),
    };
    const envFields = [serviceField, keyField];
    const envState = stateFromFields(envFields);
    const accountField = workspaceField("Token e blog do Metricool", workspace.metricool);
    const fields = [...envFields, accountField];
    const state: IntegrationState = envState !== "connected" ? envState : accountField.present ? "connected" : "pending_credential";
    const notes: string[] = [];
    const synced = lastSync(workspace.metricool);
    if (accountField.present) notes.push(synced ? `Contas sincronizadas em ${synced}.` : "Credencial salva; contas ainda não sincronizadas.");
    else if (workspace.metricool && workspace.metricool.status !== "connected") notes.push("A credencial salva está com erro: salve um token novo.");
    notes.push("Publicação só depois da aprovação da versão exata (content_hash).");
    items.push({
      id: "metricool",
      category: "redes",
      title: "Metricool",
      purpose: "Contas sociais do workspace e publicação aprovada em Instagram, Facebook, TikTok, YouTube, Pinterest, LinkedIn e Threads.",
      state,
      fields,
      notes,
      testId: state === "connected" ? "metricool" : undefined,
      testBlockedReason: state === "connected" ? undefined : envState !== "connected" ? "Configure a chave de servidor e a chave de cifragem." : "Salve o token do Metricool antes de testar.",
    });
  }

  // ── Marketplaces e afiliados ──────────────────────────────────────────────
  {
    const mlKeyPresent = has(env, "MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY");
    const envFields = [
      serviceField,
      field(env, "MERCADO_LIVRE_CLIENT_ID", "config", true),
      field(env, "MERCADO_LIVRE_CLIENT_SECRET", "secret", true),
      field(env, "MERCADO_LIVRE_REDIRECT_URI", "config", true, (v) => isHttpUrl(v)),
      {
        name: "MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY",
        kind: "secret" as const,
        required: true,
        present: mlKeyPresent,
        valid: !mlKeyPresent || keyringValid(() => loadMercadoLivreTokenKeyring(env)),
        display: maskCredential("secret", env.MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY),
      },
    ];
    const envState = stateFromFields(envFields);
    const account = workspaceField("Conta de vendedor (OAuth)", workspace.mercadoLivre);
    const state: IntegrationState = envState !== "connected" ? envState : account.present ? "connected" : "pending_credential";
    const synced = lastSync(workspace.mercadoLivre);
    items.push({
      id: "mercado-livre",
      category: "marketplaces",
      title: "Mercado Livre",
      purpose: "Pedidos da conta de vendedor no ledger de vendas próprias, somente leitura.",
      state,
      fields: [...envFields, account],
      notes: [
        account.present ? (synced ? `Última sincronização em ${synced}.` : "Conectada; ainda não sincronizada.") : "Conecte a conta pelo botão de OAuth em Administração → Conexões do workspace.",
        "Sem teste avulso: a conta é validada no OAuth e a cada sincronização, com renovação de token.",
      ],
    });
  }
  {
    const connected = workspace.hotmart.filter((c) => c.status === "connected");
    const fields = [serviceField, { ...workspaceField("Conexão com segredo do webhook", connected[0] ?? null) }];
    const envState = stateFromFields([serviceField]);
    const state: IntegrationState = envState !== "connected" ? envState : connected.length ? "connected" : "pending_credential";
    const synced = lastSync(connected[0] ?? null);
    items.push({
      id: "hotmart",
      category: "marketplaces",
      title: "Hotmart",
      purpose: "Vendas de produtor e comissões de afiliado por webhook, com segredo próprio por conexão.",
      state,
      fields,
      notes: [
        connected.length ? (synced ? `Último evento em ${synced}.` : "Conexão criada; nenhum evento recebido ainda.") : "Crie a conexão e cole o segredo gerado no painel da Hotmart (webhook /api/webhooks/hotmart).",
        "Webhook só de entrada: não há chamada de saída para testar; o sinal de vida é o último evento recebido.",
      ],
    });
  }
  {
    const enabled = env.KIWIFY_WEBHOOK_ENABLED?.trim() === "true";
    const fields = [field(env, "KIWIFY_WEBHOOK_SECRET", "secret", enabled, (v) => v.length >= 16)];
    items.push({
      id: "kiwify",
      category: "marketplaces",
      title: "Kiwify",
      purpose: "Receptor de webhook de vendas.",
      state: enabled ? stateFromFields(fields) : "off",
      fields,
      notes: ["Ainda não grava vendas no ledger: fica desligado (KIWIFY_WEBHOOK_ENABLED) até a homologação."],
    });
  }
  items.push({
    id: "shopee-shein",
    category: "marketplaces",
    title: "Shopee e Shein (afiliados)",
    purpose: "Links de afiliado nos achados da loja.",
    state: "not_implemented",
    fields: [],
    notes: ["Sem API oficial integrada: o link de afiliado é informado à mão e nada é gerado pelo SMKON."],
  });

  // ── Content Studio ────────────────────────────────────────────────────────
  items.push({
    id: "studio-whisper",
    category: "studio",
    title: "Legenda automática (Whisper)",
    purpose: "Transcrição palavra a palavra no próprio navegador, sem custo e sem enviar o áudio.",
    state: "local",
    fields: [],
    notes: [],
  });
  {
    const fields = [field(env, "NEXT_PUBLIC_ORT_CDN_URL", "build", false, (v) => isHttpUrl(v, true))];
    items.push({
      id: "studio-ort-cdn",
      category: "studio",
      title: "Runtime ONNX (CDN própria)",
      purpose: "Origem do WASM do transcritor e da remoção de fundo (R2 com CORS).",
      state: fields[0].present ? stateFromFields(fields) : "off",
      fields,
      notes: fields[0].present ? [] : ["Opcional: sem a variável, o navegador baixa o runtime do jsDelivr."],
    });
  }
  items.push({
    id: "studio-publish",
    category: "studio",
    title: "Publicação do Studio",
    purpose: "Peças aprovadas saem pela fila de publicação via Metricool.",
    state: items.find((item) => item.id === "metricool")!.state,
    fields: [],
    notes: ["Depende do conector Metricool acima."],
  });

  // ── E-mail transacional (Resend) e analytics próprio (L5) ─────────────────
  {
    const fields = [
      field(env, "RESEND_API_KEY", "secret", true, (v) => v.length >= 16 && !/\s/.test(v)),
      field(env, "STORE_EMAIL_FROM", "config", true, (v) => /@/.test(v)),
    ];
    const state = stateFromFields(fields);
    items.push({
      id: "email",
      category: "email",
      title: "E-mail transacional (Resend)",
      purpose: "Confirmação de pedidos, entrega digital, código de rastreio e respostas da central de suporte.",
      state,
      fields,
      notes:
        state === "connected"
          ? ["Envio ativo via API HTTP do Resend. Confirmação de conta e convites continuam pelo Supabase Auth."]
          : ["Sem RESEND_API_KEY e STORE_EMAIL_FROM os e-mails da loja e do suporte não são disparados; o pedido segue visível em /loja/pedido/[codigo]."],
    });
  }
  {
    const state = serviceField.present ? "connected" : "pending_credential";
    items.push({
      id: "analytics",
      category: "analytics",
      title: "Funil da loja (próprio)",
      purpose: "Eventos view_item → add_to_cart → begin_checkout → purchase gravados no Supabase com consentimento LGPD.",
      state,
      fields: [serviceField],
      notes: ["Coleta first-party sem tracker de terceiros (/api/store/analytics), condicionada ao consentimento no banner de cookies."],
    });
  }

  // ── Observabilidade ───────────────────────────────────────────────────────
  {
    const fields = [
      field(env, "LOG_DRAIN_URL", "secret", false, (v) => isHttpUrl(v, true)),
      field(env, "LOG_DRAIN_TOKEN", "secret", false),
    ];
    const state = fields[0].present ? stateFromFields(fields) : "off";
    items.push({
      id: "log-drain",
      category: "observabilidade",
      title: "Destino externo de logs",
      purpose: "Cópia dos logs (já com campos sensíveis redigidos) para um endpoint HTTPS.",
      state,
      fields,
      notes: fields[0].present ? [] : ["Opcional: sem a variável, os logs ficam no Workers Observability."],
      testId: state === "connected" ? "log_drain" : undefined,
      testBlockedReason: state === "connected" ? undefined : "Defina LOG_DRAIN_URL (https) antes de testar.",
    });
  }

  return items;
}

export function centerSummary(items: readonly IntegrationItem[]) {
  const counted = items.filter((item) => item.state !== "off" && item.state !== "not_implemented" && item.state !== "local");
  return {
    connected: counted.filter((item) => item.state === "connected").length,
    total: counted.length,
    attention: counted.filter((item) => item.state === "pending_credential" || item.state === "invalid").length,
  };
}

export function groupByCategory(items: readonly IntegrationItem[]): { category: IntegrationCategory; label: string; items: IntegrationItem[] }[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABEL[category],
    items: items.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);
}

/** Status resumido dos provedores que a Loja usa (para a aba de configurações da loja). */
export function storeProviderStatus(env: Env): { id: string; title: string; state: IntegrationState; note: string }[] {
  const items = integrationCenter(env);
  return ["mercado-pago", "melhor-envio"].map((id) => {
    const item = items.find((candidate) => candidate.id === id)!;
    return { id, title: item.title, state: item.state, note: item.notes[0] ?? item.purpose };
  });
}

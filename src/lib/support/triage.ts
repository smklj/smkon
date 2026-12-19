/**
 * Triagem inteligente assistiva, detecção de duplicidades/incidentes, templates seguros
 * e sanitização de diagnóstico técnico (OS 01).
 *
 * A IA/triagem é estritamente assistiva: sugere, nunca executa ações comerciais ou críticas
 * sem confirmação humana.
 */
import type { TechnicalDiagnostics, TicketPriority } from "./types.ts";

export type TriageSuggestion = {
  suggestedCategorySlug: string;
  suggestedPriority: TicketPriority;
  confidence: "low" | "medium" | "high";
  reasons: string[];
};

const CATEGORY_KEYWORDS: Array<{
  slug: string;
  priority: TicketPriority;
  patterns: RegExp[];
  reason: string;
}> = [
  {
    slug: "pagamentos",
    priority: "high",
    patterns: [/\bpix\b/i, /\bcart[aã]o\b/i, /\bcobran[cç]a\b/i, /\bestorno\b/i, /\breembolso\b/i, /\bpagamento\b/i, /\bduplicad[oa]\b/i],
    reason: "Menção a pagamento, PIX, cartão ou estorno",
  },
  {
    slug: "trocas-devolucoes",
    priority: "high",
    patterns: [/\btroca\b/i, /\bdevolu[cç][aã]o\b/i, /\bdefeito\b/i, /\bquebrad[oa]\b/i, /\barrependimento\b/i, /\bgarantia\b/i],
    reason: "Solicitação relacionada a troca, defeito ou devolução",
  },
  {
    slug: "entregas",
    priority: "normal",
    patterns: [/\brastreio\b/i, /\bentrega\b/i, /\bcorreios\b/i, /\btransportadora\b/i, /\batrasad[oa]\b/i, /\benvio\b/i, /\bfrete\b/i],
    reason: "Dúvida ou ocorrência de entrega/rastreamento",
  },
  {
    slug: "tecnico",
    priority: "high",
    patterns: [/\berro\b/i, /\bbug\b/i, /\bfora do ar\b/i, /\bn[aã]o carrega\b/i, /\bcheckout\b/i, /\btravou\b/i, /\b500\b/, /\b404\b/],
    reason: "Relato de erro ou instabilidade técnica no site",
  },
  {
    slug: "cadastro-login",
    priority: "normal",
    patterns: [/\blogin\b/i, /\bsenha\b/i, /\bcadastro\b/i, /\bn[aã]o consigo entrar\b/i, /\bacesso\b/i],
    reason: "Dificuldade de cadastro, login ou acesso",
  },
  {
    slug: "pedidos",
    priority: "normal",
    patterns: [/\bpedido\b/i, /\bsmk-/i, /\bnota fiscal\b/i, /\bstatus\b/i, /\bcompra\b/i],
    reason: "Consulta relacionada a pedido",
  },
  {
    slug: "produtos",
    priority: "normal",
    patterns: [/\bproduto\b/i, /\bcompat[ií]vel\b/i, /\bespecifica[cç][aã]o\b/i, /\binfoproduto\b/i, /\bdownload\b/i],
    reason: "Dúvida sobre características ou uso de produto",
  },
];

const URGENT_SIGNALS = [
  /\bcobrado duas vezes\b/i,
  /\bfraude\b/i,
  /\bsite fora do ar\b/i,
  /\bningu[eé]m consegue comprar\b/i,
  /\bprocon\b/i,
  /\burgente\b/i,
];

export function analyzeTicketTriage(subject: string, description: string): TriageSuggestion {
  const text = `${subject}\n${description}`;
  const reasons: string[] = [];
  let bestSlug = "outros";
  let bestPriority: TicketPriority = "normal";
  let maxHits = 0;

  for (const rule of CATEGORY_KEYWORDS) {
    const hits = rule.patterns.filter((re) => re.test(text)).length;
    if (hits > maxHits) {
      maxHits = hits;
      bestSlug = rule.slug;
      bestPriority = rule.priority;
      reasons.length = 0;
      reasons.push(rule.reason);
    }
  }

  const hasUrgent = URGENT_SIGNALS.some((re) => re.test(text));
  if (hasUrgent) {
    bestPriority = "urgent";
    reasons.push("Sinal de urgência operacional ou cobrança crítica detectado");
  }

  const confidence: TriageSuggestion["confidence"] =
    maxHits >= 2 || hasUrgent ? "high" : maxHits === 1 ? "medium" : "low";

  if (reasons.length === 0) {
    reasons.push("Classificação padrão sugerida para revisão humana");
  }

  return {
    suggestedCategorySlug: bestSlug,
    suggestedPriority: bestPriority,
    confidence,
    reasons,
  };
}

/**
 * Detecta possíveis duplicidades para o mesmo cliente (mesmo e-mail + mesmo pedido ou assunto muito parecido).
 */
export function findPotentialDuplicates(
  target: { id?: string; customer_email: string; order_code: string | null; subject: string },
  existing: ReadonlyArray<{ id: string; protocol: string; customer_email: string; order_code: string | null; subject: string; status: string }>,
): Array<{ id: string; protocol: string; reason: string }> {
  const email = target.customer_email.trim().toLowerCase();
  const targetTokens = new Set(
    target.subject
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4),
  );

  const matches: Array<{ id: string; protocol: string; reason: string }> = [];

  for (const item of existing) {
    if (target.id && item.id === target.id) continue;
    if (item.status === "closed") continue;
    if (item.customer_email.trim().toLowerCase() !== email) continue;

    if (target.order_code && item.order_code && target.order_code === item.order_code) {
      matches.push({ id: item.id, protocol: item.protocol, reason: `Mesmo pedido (${item.order_code}) em aberto` });
      continue;
    }

    if (targetTokens.size >= 2) {
      const itemTokens = item.subject
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4);
      const overlap = itemTokens.filter((t) => targetTokens.has(t)).length;
      if (overlap >= 2 && overlap / targetTokens.size >= 0.5) {
        matches.push({ id: item.id, protocol: item.protocol, reason: "Assunto semelhante do mesmo cliente" });
      }
    }
  }

  return matches;
}

/**
 * Detecta possível incidente coletivo (3+ clientes distintos na mesma categoria crítica em 2 horas).
 * Apenas sugere ao humano; confirmação é sempre manual.
 */
export function detectIncidentSuggestion(
  recentTickets: ReadonlyArray<{ customer_email: string; category_slug: string; created_at: string; incident_id: string | null }>,
  now = new Date(),
): { suggested: boolean; categorySlug: string | null; distinctCustomers: number } {
  const twoHoursAgo = now.getTime() - 2 * 60 * 60 * 1000;
  const criticalCategories = new Set(["tecnico", "pagamentos", "cadastro-login", "pedidos"]);
  const byCategory = new Map<string, Set<string>>();

  for (const t of recentTickets) {
    if (t.incident_id) continue;
    if (!criticalCategories.has(t.category_slug)) continue;
    if (new Date(t.created_at).getTime() < twoHoursAgo) continue;
    const set = byCategory.get(t.category_slug) ?? new Set<string>();
    set.add(t.customer_email.toLowerCase());
    byCategory.set(t.category_slug, set);
  }

  let bestCat: string | null = null;
  let bestCount = 0;
  for (const [cat, customers] of byCategory.entries()) {
    if (customers.size > bestCount) {
      bestCount = customers.size;
      bestCat = cat;
    }
  }

  return {
    suggested: bestCount >= 3,
    categorySlug: bestCount >= 3 ? bestCat : null,
    distinctCustomers: bestCount,
  };
}

/**
 * Substitui variáveis seguras em respostas prontas. Nunca executa código nem interpola segredos.
 */
export function renderSupportTemplate(
  body: string,
  variables: {
    cliente?: string;
    protocolo?: string;
    pedido?: string | null;
    prazo_estimado?: string;
  },
): string {
  const safeMap: Record<string, string> = {
    cliente: (variables.cliente || "cliente").trim(),
    protocolo: (variables.protocolo || "").trim(),
    pedido: (variables.pedido || "não informado").trim(),
    prazo_estimado: (variables.prazo_estimado || "até 1 dia útil").trim(),
  };

  return body.replace(/\{\{\s*(cliente|protocolo|pedido|prazo_estimado)\s*\}\}/g, (_, key: string) => safeMap[key] ?? "");
}

const SENSITIVE_DIAGNOSTIC_PATTERN = /password|senha|token|secret|cookie|authorization|card|cartao|cvv|cpf/i;

/**
 * Higieniza diagnóstico técnico: mantém apenas campos permitidos e descarta qualquer dado sensível.
 */
export function sanitizeDiagnostics(raw: unknown): TechnicalDiagnostics {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const clean: TechnicalDiagnostics = {};

  const pick = (key: keyof TechnicalDiagnostics, maxLen: number) => {
    const val = obj[key];
    if (typeof val !== "string") return;
    const trimmed = val.trim().slice(0, maxLen);
    if (!trimmed || SENSITIVE_DIAGNOSTIC_PATTERN.test(trimmed)) return;
    clean[key] = trimmed;
  };

  pick("page_url", 300);
  pick("reported_at", 40);
  pick("browser", 120);
  pick("os", 80);
  pick("device", 80);
  pick("error_code", 80);

  return clean;
}

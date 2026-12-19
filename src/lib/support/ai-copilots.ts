/**
 * Inteligência Artificial Assistiva para Central de Suporte (OS-01).
 *
 * Regras absolutas:
 * - Nunca envia resposta automática ao cliente sem revisão humana.
 * - Funciona em 2 níveis:
 *   1) Heurística determinística local (custo R$ 0, latência < 1ms): triagem de categoria/prioridade,
 *      detecção de tickets similares/duplicados e sugestão inicial de rascunho.
 *   2) Refinamento opcional via `src/lib/ai/assist.ts` (respeitando GEMINI_API_KEY + AI_MONTHLY_BUDGET_USD)
 *      quando solicitado pelo atendente no painel.
 */
import type { SupportTicketPriority } from "./types.ts";

export type TriageSuggestion = {
  suggestedCategory: string;
  suggestedPriority: SupportTicketPriority;
  confidence: "high" | "medium" | "low";
  rationale: string;
  suggestedReplyDraft: string;
};

const CATEGORY_RULES: ReadonlyArray<{
  slug: string;
  priority: SupportTicketPriority;
  keywords: readonly string[];
  draft: string;
}> = [
  {
    slug: "pagamentos",
    priority: "high",
    keywords: ["pix", "cartao", "cartão", "boleto", "cobrança", "cobranca", "estorno", "reembolso", "pagamento", "duplicado"],
    draft: "Olá {{cliente_nome}}, recebemos seu contato sob o protocolo {{protocolo}}. Nossa equipe financeira está verificando a transação informada e retornaremos com a confirmação em até 1 dia útil.",
  },
  {
    slug: "problemas-tecnicos",
    priority: "high",
    keywords: ["erro", "bug", "travou", "nao carrega", "não carrega", "tela branca", "500", "404", "site fora", "falha"],
    draft: "Olá {{cliente_nome}}, agradecemos por reportar o ocorrido (protocolo {{protocolo}}). Encaminhamos os detalhes técnicos para nossa equipe de engenharia validar e corrigir o quanto antes.",
  },
  {
    slug: "trocas-devolucoes",
    priority: "high",
    keywords: ["troca", "devolucao", "devolução", "arrependimento", "defeito", "quebrado", "garantia"],
    draft: "Olá {{cliente_nome}}, registramos sua solicitação de troca/devolução no protocolo {{protocolo}}. Vamos validar os dados do pedido {{pedido_codigo}} e enviar as instruções do processo.",
  },
  {
    slug: "entregas",
    priority: "normal",
    keywords: ["rastreio", "correios", "entrega", "atraso", "transportadora", "cep", "chegou"],
    draft: "Olá {{cliente_nome}}, estamos consultando a movimentação logística do seu pedido {{pedido_codigo}} (protocolo {{protocolo}}) e traremos a atualização do rastreamento.",
  },
  {
    slug: "cadastro-login",
    priority: "normal",
    keywords: ["senha", "login", "entrar", "conta", "cadastro", "email", "acesso"],
    draft: "Olá {{cliente_nome}}, recebemos sua solicitação sobre acesso/cadastro (protocolo {{protocolo}}). Vamos verificar seu registro com segurança e orientar os próximos passos.",
  },
  {
    slug: "pedidos",
    priority: "normal",
    keywords: ["pedido", "compra", "nota fiscal", "cancelar", "smk-"],
    draft: "Olá {{cliente_nome}}, localizamos sua solicitação referente ao pedido {{pedido_codigo}} (protocolo {{protocolo}}). Nossa equipe está analisando o status atualizado.",
  },
  {
    slug: "duvidas-produtos",
    priority: "low",
    keywords: ["tamanho", "cor", "estoque", "compatibilidade", "especificacao", "especificação", "funciona"],
    draft: "Olá {{cliente_nome}}, obrigado pelo interesse nos produtos da SMKON (protocolo {{protocolo}}). Seguem os detalhes sobre sua dúvida:",
  },
];

export function suggestTicketTriage(input: {
  subject: string;
  description: string;
  currentCategory?: string;
}): TriageSuggestion {
  const haystack = `${input.subject} ${input.description}`.toLowerCase();
  const urgentSignals = ["urgente", "cobrado duas vezes", "fraude", "site fora do ar", "não consigo pagar", "nao consigo pagar"];
  const isUrgent = urgentSignals.some((w) => haystack.includes(w));

  let bestRule: (typeof CATEGORY_RULES)[number] | null = null;
  let bestHits = 0;

  for (const rule of CATEGORY_RULES) {
    const hits = rule.keywords.filter((kw) => haystack.includes(kw)).length;
    if (hits > bestHits) {
      bestHits = hits;
      bestRule = rule;
    }
  }

  if (!bestRule) {
    return {
      suggestedCategory: input.currentCategory || "outros",
      suggestedPriority: isUrgent ? "urgent" : "normal",
      confidence: "low",
      rationale: "Nenhuma palavra-chave específica predominante; mantida triagem padrão.",
      suggestedReplyDraft:
        "Olá {{cliente_nome}}, recebemos seu chamado sob o protocolo {{protocolo}}. Nossa equipe está analisando sua mensagem e retornará em até 1 dia útil.",
    };
  }

  return {
    suggestedCategory: bestRule.slug,
    suggestedPriority: isUrgent ? "urgent" : bestRule.priority,
    confidence: bestHits >= 2 ? "high" : "medium",
    rationale: `Identificado(s) ${bestHits} termo(s) característico(s) da categoria "${bestRule.slug}"${isUrgent ? " com sinal de urgência" : ""}.`,
    suggestedReplyDraft: bestRule.draft,
  };
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3),
  );
}

/** Detecta possíveis tickets duplicados ou incidentes semelhantes por similaridade de Jaccard. */
export function findSimilarTickets<T extends { id: string; protocol: string; subject: string; customer_email?: string }>(
  target: { subject: string; description: string; customerEmail?: string },
  candidates: readonly T[],
  threshold = 0.25,
): Array<T & { similarity: number }> {
  const targetTokens = tokenize(`${target.subject} ${target.description}`);
  if (targetTokens.size === 0) return [];

  const matches: Array<T & { similarity: number }> = [];
  for (const c of candidates) {
    const candTokens = tokenize(c.subject);
    if (candTokens.size === 0) continue;
    let intersection = 0;
    for (const t of candTokens) {
      if (targetTokens.has(t)) intersection += 1;
    }
    const union = new Set([...targetTokens, ...candTokens]).size;
    let score = union > 0 ? intersection / union : 0;
    if (target.customerEmail && c.customer_email?.toLowerCase() === target.customerEmail.toLowerCase()) {
      score = Math.min(1, score + 0.15);
    }
    if (score >= threshold) {
      matches.push({ ...c, similarity: Math.round(score * 100) / 100 });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 5);
}

export function summarizeTicketConversation(params: {
  protocol: string;
  subject: string;
  status: string;
  messages: ReadonlyArray<{ sender_type: string; body: string; is_internal_note?: boolean }>;
}): string {
  const publicMsgs = params.messages.filter((m) => !m.is_internal_note);
  const customerCount = publicMsgs.filter((m) => m.sender_type === "customer").length;
  const agentCount = publicMsgs.filter((m) => m.sender_type === "agent").length;
  const lastMsg = publicMsgs.at(-1);
  const lastPreview = lastMsg ? lastMsg.body.slice(0, 160).trim() : "Sem mensagens registradas.";
  return `Protocolo ${params.protocol} (${params.status}) — Assunto: "${params.subject}". Troca atual: ${customerCount} mensagem(ns) do cliente e ${agentCount} resposta(s) da equipe. Última interação: "${lastPreview}${lastMsg && lastMsg.body.length > 160 ? "..." : ""}"`;
}

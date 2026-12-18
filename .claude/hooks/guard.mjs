#!/usr/bin/env node
/**
 * Hook PreToolUse do Claude Code: faz valer, na prática, as regras de autorização do SMKON.
 *
 * - deny: o que nunca é feito por agente (push direto na main, force push, ler .env com segredos).
 * - ask:  o que exige autorização explícita do owner (merge de PR, migration remota, SQL que
 *         altera dados, deploy de produção). Em sessão sem pessoa (agendada), "ask" fica parado: é o esperado.
 *
 * Entrada (stdin): JSON do Claude Code { tool_name, tool_input }.
 * Saída: JSON com hookSpecificOutput.permissionDecision, ou nada (segue o fluxo normal).
 * `decide()` é puro para ser testado em tests/unit/claude-guard.test.ts.
 */

import { pathToFileURL } from "node:url";

const MAIN = "(?:main|master)";
/** `git push`, também com opções globais antes do subcomando (git -C pasta push, git -c x=y push). */
const GIT_PUSH = String.raw`\bgit(?:\s+-[cC]\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+push\b`;

/** @type {Array<{ decision: "deny" | "ask", pattern: RegExp, reason: string }>} */
const BASH_RULES = [
  {
    decision: "deny",
    pattern: new RegExp(String.raw`${GIT_PUSH}[^\n;&|]*?(?:\s|:)${MAIN}(?=\s|$|[;&|])`),
    reason: "Push direto na main é proibido: abra branch e PR (merge só com autorização do owner).",
  },
  {
    decision: "deny",
    pattern: new RegExp(String.raw`${GIT_PUSH}[^\n;&|]*?\s(?:--force(?!-with-lease)\b|-f\b)`),
    reason: "Force push reescreve histórico: proibido. Use um commit novo.",
  },
  {
    decision: "ask",
    pattern: /\bgh\s+pr\s+merge\b/,
    reason: "Merge de PR exige autorização explícita do owner nesta conversa.",
  },
  {
    decision: "ask",
    pattern: /\bgh\s+api\b[^\n]*\/pulls\/\d+\/merge\b/,
    reason: "Merge de PR exige autorização explícita do owner nesta conversa.",
  },
  {
    decision: "deny",
    pattern: /(?:^|[\s;&|])(?:cat|less|more|head|tail|bat|source|\.)\s+[^\s;&|]*\.env(?!\.example)(?:\.[\w-]+)?(?=\s|$|[;&|])/,
    reason: "Arquivos .env têm segredos: não leia nem exiba. Use os nomes em .env.example.",
  },
  {
    decision: "ask",
    pattern: /\bsupabase\s+(?:db\s+push|migration\s+up|db\s+reset\s+--linked)\b/,
    reason: "Migration no Supabase remoto exige autorização explícita do owner.",
  },
  {
    decision: "ask",
    pattern: /\bgh\s+(?:workflow\s+run\s+migrations(?:\.yml)?\b|api\b[^\n]*actions\/workflows\/migrations\.yml\/dispatches\b)/,
    reason: "Disparar o workflow de migration remota exige autorização explícita do owner.",
  },
  {
    decision: "ask",
    pattern: /\bvercel\b[^\n;&|]*(?:--prod\b|\bpromote\b|--target[= ]production\b)/,
    reason: "Deploy de produção exige autorização explícita do owner.",
  },
];

const DESTRUCTIVE_SQL = /\b(?:drop|truncate|delete|alter|update|insert|grant|revoke|create|comment\s+on)\b/i;

/**
 * @param {{ tool_name?: string, tool_input?: Record<string, unknown> }} input
 * @returns {{ decision: "deny" | "ask", reason: string } | null}
 */
export function decide(input) {
  const tool = input?.tool_name ?? "";
  const args = input?.tool_input ?? {};

  if (tool === "Bash") {
    const command = typeof args.command === "string" ? args.command : "";
    for (const rule of BASH_RULES) {
      if (rule.pattern.test(command)) return { decision: rule.decision, reason: rule.reason };
    }
    return null;
  }

  if (tool === "Read" || tool === "Edit" || tool === "Write") {
    const path = typeof args.file_path === "string" ? args.file_path : "";
    if (/(?:^|\/)\.env(?!\.example$)(?:\.[\w-]+)?$/.test(path)) {
      return { decision: "deny", reason: "Arquivos .env têm segredos: não leia nem altere. Use os nomes em .env.example." };
    }
    return null;
  }

  if (/^mcp__.*supabase.*__apply_migration$/i.test(tool)) {
    return { decision: "ask", reason: "Migration no Supabase remoto exige autorização explícita do owner (staging antes de produção)." };
  }

  if (/^mcp__.*supabase.*__execute_sql$/i.test(tool)) {
    const query = typeof args.query === "string" ? args.query : "";
    // Comentários não contam: só o SQL que roda.
    const code = query.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");
    if (DESTRUCTIVE_SQL.test(code)) {
      return { decision: "ask", reason: "SQL que altera dados ou estrutura no banco remoto exige autorização do owner. Leitura (select) é liberada." };
    }
    return null;
  }

  if (/^mcp__.*github.*__actions_run_trigger$/i.test(tool)) {
    const serialized = JSON.stringify(args);
    if (/migrations\.yml/.test(serialized) && /"apply"/.test(serialized)) {
      return { decision: "ask", reason: "Disparar migration remota (modo apply) exige autorização explícita do owner (staging antes de produção)." };
    }
    return null;
  }

  if (/^mcp__.*vercel.*__(?:request_promote|request_rollback)$/i.test(tool)) {
    return { decision: "ask", reason: "Promover ou reverter produção exige autorização explícita do owner." };
  }

  return null;
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let input;
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    return; // entrada inesperada: não bloqueia o fluxo normal
  }
  const result = decide(input);
  if (!result) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: result.decision,
        permissionDecisionReason: `[SMKON] ${result.reason}`,
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

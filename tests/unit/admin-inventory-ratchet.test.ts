/**
 * Agendamento 2 · Marco A0 — inventário do Painel convertido em trava ("catraca").
 *
 * O inventário tela a tela (docs/STATUS_AGENDAMENTOS.md, seção "Agendamento 2") listou dívidas
 * concretas no escopo do Painel. Este teste conta cada padrão problemático e falha se a contagem
 * SUBIR. Quando uma rodada corrigir um item, ela baixa o número da linha correspondente aqui
 * (a catraca só anda para baixo). O alvo de todas as linhas é zero.
 *
 * Também fixa uma invariante que já vale hoje: toda rota em src/app/api/admin exige sessão e
 * papel owner/admin antes de tocar no banco.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const SCOPE = [
  "src/app/(app)/painel",
  "src/app/(app)/admin",
  "src/components/admin",
  "src/lib/admin",
  "src/app/api/admin",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // admin/studio pertence ao Agendamento 3.
      if (relative(ROOT, full).replaceAll("\\", "/") === "src/app/(app)/admin/studio") continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

const files = SCOPE.flatMap((dir) => walk(join(ROOT, dir)));
const sources = files.map((file) => ({ file: relative(ROOT, file).replaceAll("\\", "/"), text: readFileSync(file, "utf8") }));

function count(pattern: RegExp): { total: number; where: string[] } {
  const where: string[] = [];
  let total = 0;
  for (const { file, text } of sources) {
    const n = text.match(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`))?.length ?? 0;
    if (n > 0) where.push(`${file} (${n})`);
    total += n;
  }
  return { total, where };
}

/** Linha de base medida em 05/12/2026 (Marco A0); baixada no A0.1 (06/12/2026), no A1 (12/12/2026) e no A3 (13/12/2026). Só pode diminuir. */
const RATCHET: { id: string; why: string; pattern: RegExp; max: number }[] = [
  {
    id: "alert-nativo",
    why: "feedback por window.alert em vez de toast/feedback padronizado (A3)",
    pattern: /\balert\(/,
    max: 4,
  },
  {
    id: "classe-btn-inexistente",
    why: 'className="btn ..." não existe no CSS do app (o padrão é "button button-*"): botões sem estilo',
    pattern: /className="btn /,
    max: 5,
  },
  {
    id: "catch-silencioso",
    why: "catch vazio/ignorado: erro de rede vira estado vazio falso, sem retry",
    pattern: /catch \{\s*\n\s*\/\/ (Ignora|Fallback)|\.catch\(\(\) => \{\}\)/,
    max: 0,
  },
  {
    id: "status-de-provedor-fixo",
    why: 'status "Ativo" escrito à mão para Mercado Pago/Melhor Envio, sem checar credencial (A1)',
    pattern: /Status dos Provedores Integrados/,
    max: 0,
  },
  {
    id: "score-fabricado",
    why: "produto criado no painel recebe score 9.0 e motivo 'Verificado pela curadoria' sem evidência",
    pattern: /Verificado pela curadoria oficial SMKON/,
    max: 0,
  },
  {
    id: "patch-sem-allowlist",
    why: "PATCH de produto espalha o corpo inteiro no update com service role (mass assignment)",
    pattern: /\.\.\.updates,/,
    max: 0,
  },
  {
    id: "foto-de-marca-como-produto",
    why: "imagem da marca usada como foto de produto (a vitrine tem /brand/sem-foto.svg)",
    pattern: /brand-identity-board\.jpg/,
    max: 0,
  },
  {
    id: "tabela-fora-do-padrao",
    why: "tabela montada à mão com style inline, sem busca/ordenação/paginação nem números à direita (use DataTable, A3)",
    pattern: /<table style=\{\{/,
    max: 0,
  },
  {
    id: "promessa-de-marco-futuro",
    why: 'texto na tela prometendo recurso de marco futuro ("chegam no padrão de tabela (A3)", "em breve")',
    pattern: /chegam no padrão de tabela|[Ee]m breve/,
    max: 0,
  },
  {
    id: "status-de-pedido-livre",
    why: "PATCH de pedido grava qualquer string de status, sem máquina de transições",
    pattern: /if \(status\) updatePayload\.status = status;/,
    max: 0,
  },
];

for (const item of RATCHET) {
  test(`catraca do Painel: ${item.id} não aumenta (máx. ${item.max})`, () => {
    const { total, where } = count(item.pattern);
    assert.ok(
      total <= item.max,
      `${item.id}: ${total} ocorrência(s), máximo ${item.max} — ${item.why}.\n  ${where.join("\n  ")}`,
    );
  });
}

test("toda rota de src/app/api/admin exige sessão e permissão por ação (A2)", () => {
  const routes = sources.filter(({ file }) => file.startsWith("src/app/api/admin/") && file.endsWith("/route.ts"));
  assert.ok(routes.length > 0, "nenhuma rota de admin encontrada");
  for (const { file, text } of routes) {
    assert.match(text, /requirePanelPermission\(/, `${file}: não passa pela porta de permissão`);
    // Papel direto na rota é o padrão antigo: a decisão fica na matriz (src/lib/admin/permissions.ts).
    assert.doesNotMatch(text, /role (===|!==) "/, `${file}: confere papel direto em vez de permissão`);
  }
  const gate = sources.find(({ file }) => file === "src/lib/admin/access.ts");
  assert.ok(gate, "src/lib/admin/access.ts não encontrado");
  assert.match(gate.text, /auth\.getUser\(\)/, "porta não lê o usuário da sessão");
  assert.match(gate.text, /jsonError\(401/, "porta não responde 401 sem sessão");
  assert.match(gate.text, /jsonError\(403/, "porta não responde 403 sem permissão");
  assert.match(gate.text, /canAny\(workspace\.role/, "porta não consulta a matriz de permissões");
});

test("toda escrita com service role em src/app/api/admin filtra pelo workspace da sessão", () => {
  const routes = sources.filter(({ file }) => file.startsWith("src/app/api/admin/") && file.endsWith("/route.ts"));
  for (const { file, text } of routes) {
    const writes = text.match(/\.(update|delete)\(/g)?.length ?? 0;
    const scoped = text.match(/\.eq\("organization_id", (ctx|auth)\.workspace\.organizationId\)/g)?.length ?? 0;
    assert.ok(scoped >= writes, `${file}: ${writes} update/delete para ${scoped} filtro(s) por organization_id`);
  }
});

test("pedidos no painel: sem service role; status só pela função do banco", () => {
  const route = sources.find(({ file }) => file === "src/app/api/admin/store/orders/route.ts");
  assert.ok(route, "rota de pedidos do admin não encontrada");
  assert.doesNotMatch(route.text, /createServiceClient/, "pedidos devem usar a sessão (RLS + store_admin_update_order)");
  assert.doesNotMatch(route.text, /\.update\(/, "status/rastreio só por store_admin_update_order");
  assert.match(route.text, /rpc\("store_admin_update_order"/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBriefingCost, summarizeBriefing, type BriefingMissionRow } from "../../src/lib/agents/briefing.ts";

const NOW = new Date("2026-11-28T15:00:00Z");
const mission = (over: Partial<BriefingMissionRow>): BriefingMissionRow => ({
  name: "Radar", enabled: true, next_run_at: null, last_skip_reason: null, last_skipped_at: null, ...over,
});

test("briefing vazio diz que não houve execução e não pede nada", () => {
  const b = summarizeBriefing({ runs: [], missions: [], drafts: [], usage: [], now: NOW });
  assert.equal(b.headline, "Nenhuma execução de agente nas últimas 24 h.");
  assert.deepEqual(b.attention, []);
  assert.equal(b.costUsd, 0);
  assert.deepEqual(b.missions, { active: 0, next: null, skipped: [] });
});

test("conta execuções por estado e as que vieram de missões", () => {
  const b = summarizeBriefing({
    runs: [
      { status: "succeeded", mission_id: "m1" },
      { status: "succeeded", mission_id: null },
      { status: "failed" },
      { status: "killed" },
      { status: "executing", mission_id: "m2" },
      { status: "cancelled" },
    ],
    missions: null, drafts: null, usage: null, now: NOW,
  });
  assert.deepEqual(b.runs, { total: 6, fromMissions: 2, succeeded: 2, failed: 2, active: 1, cancelled: 1 });
  assert.equal(b.headline, "Nas últimas 24 h os agentes fizeram 6 execuções (2 concluídas, 2 com falha, 1 em andamento).");
  assert.deepEqual(b.attention, ["2 execuções falharam: veja o motivo em Agentes"]);
});

test("fontes ausentes viram indisponível, não zero", () => {
  const b = summarizeBriefing({ runs: [], missions: null, drafts: null, usage: null, now: NOW });
  assert.equal(b.drafts, null);
  assert.equal(b.costUsd, null);
  assert.equal(b.missions, null);
  assert.equal(formatBriefingCost(null), "—");
});

test("rascunhos de agentes aguardando aprovação entram na manchete e na lista de atenção", () => {
  const b = summarizeBriefing({
    runs: [{ status: "succeeded" }],
    missions: [], drafts: [{ status: "draft" }, { status: "draft" }, { status: "approved" }], usage: [], now: NOW,
  });
  assert.deepEqual(b.drafts, { created: 3, awaiting: 2 });
  assert.match(b.headline, /Criaram 3 rascunhos; 2 esperam sua aprovação\./);
  assert.equal(b.attention[0], "2 rascunhos de agentes para revisar no Content Studio");
});

test("custo soma sem erro de ponto flutuante", () => {
  const b = summarizeBriefing({
    runs: [], missions: null, drafts: null,
    usage: [{ cost_usd: "0.000100" }, { cost_usd: 0.0002 }, { cost_usd: "0.0003" }, { cost_usd: "x" }],
    now: NOW,
  });
  assert.equal(b.costUsd, 0.0006);
});

test("próxima missão é a ativa mais cedo; pulos só das últimas 24 h e com motivo legível", () => {
  const b = summarizeBriefing({
    runs: [], drafts: null, usage: null, now: NOW,
    missions: [
      mission({ name: "Tarde", next_run_at: "2026-11-28T21:00:00Z" }),
      mission({ name: "Manhã", next_run_at: "2026-11-29T11:00:00Z" }),
      mission({ name: "Cedo", next_run_at: "2026-11-28T18:00:00Z" }),
      mission({ name: "Pausada", enabled: false, next_run_at: null, last_skip_reason: "owner_not_allowed", last_skipped_at: "2026-11-28T10:00:00Z" }),
      mission({ name: "Antiga", last_skip_reason: "kill_switch", last_skipped_at: "2026-11-26T10:00:00Z" }),
    ],
  });
  assert.equal(b.missions?.active, 4);
  assert.deepEqual(b.missions?.next, { name: "Cedo", at: "2026-11-28T18:00:00Z" });
  assert.equal(b.missions?.skipped.length, 1);
  assert.equal(b.missions?.skipped[0]?.name, "Pausada");
  assert.ok(b.attention.some((item) => item.startsWith('Missão "Pausada" pulou: o responsável deixou de ser owner ou admin')));
});

test("singular nas mensagens", () => {
  const b = summarizeBriefing({
    runs: [{ status: "failed" }], missions: [], drafts: [{ status: "draft" }], usage: [], now: NOW,
  });
  assert.equal(b.headline, "Nas últimas 24 h os agentes fizeram 1 execução (1 com falha). Criaram 1 rascunho; 1 espera sua aprovação.");
  assert.deepEqual(b.attention, ["1 rascunho de agente para revisar no Content Studio", "1 execução falhou: veja o motivo em Agentes"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { decide } from "../../.claude/hooks/guard.mjs";

const bash = (command: string) => decide({ tool_name: "Bash", tool_input: { command } });

test("guard: push na main e force push são negados", () => {
  assert.equal(bash("git push origin main")?.decision, "deny");
  assert.equal(bash("git push -u origin HEAD:main")?.decision, "deny");
  assert.equal(bash("git -C x push origin master && echo ok")?.decision, "deny");
  assert.equal(bash("git push --force origin feature/x")?.decision, "deny");
  assert.equal(bash("git push -f origin feature/x")?.decision, "deny");
});

test("guard: push de branch de trabalho segue liberado", () => {
  assert.equal(bash("git -c push.negotiate=true push -u origin feature/fabrica-r1-referencias"), null);
  assert.equal(bash("git push origin feature/main-menu"), null);
  assert.equal(bash("git push --force-with-lease origin feature/x"), null);
});

test("guard: merge de PR pede autorização do owner", () => {
  assert.equal(bash("gh pr merge 128 --squash")?.decision, "ask");
  assert.equal(bash("gh api -X PUT repos/smklj/smkon/pulls/128/merge")?.decision, "ask");
  assert.equal(bash("gh api repos/smklj/smkon/pulls/128"), null);
});

test("guard: .env com segredo não é lido; .env.example sim", () => {
  assert.equal(bash("cat .env.local")?.decision, "deny");
  assert.equal(bash("cat .env")?.decision, "deny");
  assert.equal(bash("cat .env.example"), null);
});

test("guard: migration remota e deploy de produção pedem autorização", () => {
  assert.equal(bash("npx supabase db push")?.decision, "ask");
  assert.equal(bash("vercel deploy --prod")?.decision, "ask");
  assert.equal(bash("vercel deploy"), null);
  assert.equal(decide({ tool_name: "mcp__Supabase__apply_migration", tool_input: {} })?.decision, "ask");
  assert.equal(decide({ tool_name: "mcp__Vercel__request_promote", tool_input: {} })?.decision, "ask");
});

test("guard: SQL de leitura é liberado; SQL que altera pede autorização", () => {
  const sql = (query: string) => decide({ tool_name: "mcp__Supabase__execute_sql", tool_input: { query } });
  assert.equal(sql("select count(*) from public.products"), null);
  assert.equal(sql("-- drop table x\nselect 1"), null);
  assert.equal(sql("delete from public.products where id = '1'")?.decision, "ask");
  assert.equal(sql("alter table public.x add column y int")?.decision, "ask");
});

test("guard: ferramenta Read também não abre .env com segredo", () => {
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: "/repo/.env.local" } })?.decision, "deny");
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: "/repo/.env.example" } }), null);
});

test("guard: outras ferramentas não são afetadas", () => {
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: "src/lib/scene/types.ts" } }), null);
  assert.equal(decide({ tool_name: "mcp__Supabase__list_migrations", tool_input: {} }), null);
});

test("guard: executado como hook devolve a decisão no formato do Claude Code", () => {
  const run = spawnSync(process.execPath, [".claude/hooks/guard.mjs"], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push origin main" } }),
    encoding: "utf8",
  });
  assert.equal(run.status, 0);
  const out = JSON.parse(run.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");

  const allowed = spawnSync(process.execPath, [".claude/hooks/guard.mjs"], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm run test:unit" } }),
    encoding: "utf8",
  });
  assert.equal(allowed.status, 0);
  assert.equal(allowed.stdout, "");
});

test("guard: workflow de migration remota pede autorização no modo apply", () => {
  assert.equal(bash("gh workflow run migrations.yml -f environment=staging")?.decision, "ask");
  assert.equal(bash("gh api -X POST repos/smklj/smkon/actions/workflows/migrations.yml/dispatches")?.decision, "ask");
  const trigger = (inputs: Record<string, string>) =>
    decide({
      tool_name: "mcp__github__actions_run_trigger",
      tool_input: { method: "run_workflow", workflow_id: "migrations.yml", ref: "main", inputs },
    });
  assert.equal(trigger({ environment: "staging", migration: "x.sql", mode: "apply" })?.decision, "ask");
  assert.equal(trigger({ environment: "staging", migration: "x.sql", mode: "dry-run" }), null);
  assert.equal(
    decide({ tool_name: "mcp__github__actions_run_trigger", tool_input: { workflow_id: "e2e.yml", inputs: { mode: "apply" } } }),
    null,
  );
});

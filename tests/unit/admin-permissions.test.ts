import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INVITABLE_PANEL_ROLES,
  PANEL_ROLES,
  PANEL_ROLE_LABEL,
  PERMISSIONS,
  STORE_ADMIN_PERMISSIONS,
  can,
  canAny,
  isPanelRole,
  permissionPairs,
  permissionsFor,
  visibleStoreTabs,
} from "../../src/lib/admin/permissions.ts";
import { MEMBER_ROLES, ROLE_LABEL, isMemberRole } from "../../src/lib/tenancy/members.ts";
import { INVITABLE_ROLES } from "../../src/lib/invitations/token.ts";
import { AUDIT_SENSITIVE_KEY_PATTERN, FINANCE_AUDIT_TABLES } from "../../src/lib/admin/audit.ts";

const MIGRATION = readFileSync(
  new URL("../../supabase/migrations/20261212234700_admin_roles_audit.sql", import.meta.url),
  "utf8",
);
const SUPPORT_MIGRATION = readFileSync(
  new URL("../../supabase/migrations/20261219010000_support_center_foundation.sql", import.meta.url),
  "utf8",
);

test("dono tem todas as permissões; administrador só não muda papéis", () => {
  for (const permission of PERMISSIONS) assert.equal(can("owner", permission), true, permission);
  assert.equal(can("admin", "members.manage"), false);
  for (const permission of PERMISSIONS.filter((item) => item !== "members.manage")) {
    assert.equal(can("admin", permission), true, permission);
  }
});

test("atendente atende pedido e suporte, e não vê receita nem trilha", () => {
  assert.deepEqual([...permissionsFor("support")].sort(), [
    "store.customers.read",
    "store.orders.read",
    "store.orders.update",
    "support.tickets.read",
    "support.tickets.write",
  ]);
  assert.equal(can("support", "store.revenue.read"), false);
  assert.equal(can("support", "support.manage"), false);
  assert.equal(can("support", "audit.read"), false);
  assert.equal(can("support", "audit.read_finance"), false);
});

test("financeiro vê receita e trilha financeira, não muda pedido nem vê cliente", () => {
  assert.deepEqual([...permissionsFor("finance")].sort(), ["audit.read_finance", "store.orders.read", "store.revenue.read"]);
  assert.equal(can("finance", "store.orders.update"), false);
  assert.equal(can("finance", "store.customers.read"), false);
  assert.equal(can("finance", "audit.read"), false);
});

test("editor (analyst no banco) não ganha o catálogo da loja no A2; leitor nada", () => {
  // Ampliar o privilégio de um papel existente exige decisão do owner (PENDENCIAS_MANUAIS.md).
  assert.deepEqual([...permissionsFor("analyst")], []);
  assert.equal(PANEL_ROLE_LABEL.analyst, "Editor");
  assert.deepEqual([...permissionsFor("viewer")], []);
});

test("papel desconhecido ou ausente falha fechado", () => {
  for (const role of [undefined, null, "", "superuser", "member", "OWNER"]) {
    assert.deepEqual([...permissionsFor(role)], [], String(role));
    assert.equal(can(role, "store.orders.read"), false);
    assert.equal(isPanelRole(role), false);
  }
  assert.equal(canAny("support", ["audit.read", "store.orders.update"]), true);
  assert.equal(canAny("viewer", STORE_ADMIN_PERMISSIONS), false);
});

test("abas da Gestão da Loja seguem a permissão", () => {
  assert.deepEqual(visibleStoreTabs("owner"), ["produtos", "pedidos", "metricas", "cupons", "aparencia", "orcamentos"]);
  assert.deepEqual(visibleStoreTabs("support"), ["pedidos"]);
  assert.deepEqual(visibleStoreTabs("finance"), ["pedidos", "metricas"]);
  assert.deepEqual(visibleStoreTabs("analyst"), []);
  assert.deepEqual(visibleStoreTabs("viewer"), []);
});

test("membership, convites e rótulos usam a mesma lista de papéis", () => {
  assert.deepEqual([...MEMBER_ROLES], [...PANEL_ROLES]);
  assert.equal(isMemberRole("support"), true);
  assert.equal(isMemberRole("finance"), true);
  assert.equal(ROLE_LABEL.owner, "Dono");
  assert.equal(INVITABLE_PANEL_ROLES.includes("owner"), false);
  assert.deepEqual([...INVITABLE_ROLES].sort(), [...INVITABLE_PANEL_ROLES].sort());
});

test("a matriz do banco (seed da migration) é espelho exato da matriz do TS", () => {
  const baseBlock = MIGRATION.split("-- seed:role_permissions:start")[1]?.split("-- seed:role_permissions:end")[0] ?? "";
  const supportBlock =
    SUPPORT_MIGRATION.split("-- seed:support_role_permissions:start")[1]?.split("-- seed:support_role_permissions:end")[0] ?? "";
  const combined = `${baseBlock}\n${supportBlock}`;
  const sqlPairs = [...combined.matchAll(/\('([a-z]+)', '([a-z_.]+)'\)/g)].map((match) => `${match[1]}:${match[2]}`).sort();
  const tsPairs = permissionPairs().map(([role, permission]) => `${role}:${permission}`).sort();
  assert.ok(sqlPairs.length > 0, "seed encontrado");
  assert.deepEqual(sqlPairs, tsPairs);
});

test("papéis do check constraint e da matriz no banco batem com o TS", () => {
  const roles = PANEL_ROLES.map((role) => `'${role}'`).join(", ");
  assert.ok(MIGRATION.includes(`check (role in (${roles}))`), "organization_members/role_permissions");
  const invitable = INVITABLE_PANEL_ROLES.map((role) => `'${role}'`).join(", ");
  assert.ok(MIGRATION.includes(`check (role in (${invitable}))`), "organization_invitations");
});

test("tabelas financeiras e padrão de redação iguais no banco e no TS", () => {
  const finance = FINANCE_AUDIT_TABLES.map((table) => `'${table}'`).join(", ");
  assert.equal(MIGRATION.split(`table_name in (${finance})`).length - 1, 2, "policy e função usam a mesma lista");
  assert.ok(MIGRATION.includes(`e.key <> 'content_hash' and e.key ~* '${AUDIT_SENSITIVE_KEY_PATTERN}'`));
});

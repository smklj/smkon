/**
 * Harness visual da Auditoria e da matriz de papéis (Agendamento 2 · A2): renderiza os componentes
 * reais (AuditLog, RolesPanel) com o CSS do app, sem login. A rota /api/admin/audit é simulada
 * com linhas no formato de public.admin_list_audit, descritas pelo mesmo describeAuditRow da rota.
 */
import "../../../../src/app/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuditLog } from "@/components/admin/audit/AuditLog";
import { RolesPanel } from "@/components/admin/RolesPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { describeAuditRow, paginateAudit, type AuditRow } from "@/lib/admin/audit";

const scenario = new URLSearchParams(location.search).get("cenario") ?? "cheio";

const ACTORS = [
  { id: "a2000000-0000-4000-8000-00000000000a", email: "samuel@smkon.com.br", role: "owner" },
  { id: "a2000000-0000-4000-8000-0000000000a4", email: "atendimento.loja.oficial@smkon.com.br", role: "support" },
  { id: "a2000000-0000-4000-8000-0000000000a3", email: "editor@smkon.com.br", role: "analyst" },
];

function sample(index: number): AuditRow {
  const at = new Date(Date.UTC(2026, 11, 12, 23, 40) - index * 47 * 60_000).toISOString();
  const actor = ACTORS[index % ACTORS.length];
  const base = { id: 500 - index, occurred_at: at, actor_id: actor.id, actor_email: actor.email, actor_role: actor.role, record_id: `a2000000-0000-4000-8000-${String(index).padStart(12, "0")}` };
  switch (index % 5) {
    case 0:
      return { ...base, action: "UPDATE", table_name: "store_orders", old_data: { status: "paid", payment_status: "approved", tracking_code: null }, new_data: { order_code: `SMK-A2PED${index}`, status: "preparing", payment_status: "approved", total_cents: 8990, tracking_code: null } };
    case 1:
      return { ...base, action: "CREDENTIAL", table_name: "metricool_credentials", old_data: null, new_data: { provider: "metricool", operation: "rotated", fields: ["user_token_hash", "encrypted_token"] } };
    case 2:
      return { ...base, action: "UPDATE", table_name: "products", old_data: { name: "Caneca térmica preta 500 ml com tampa", price_cents: 8990, stock_quantity: 4, updated_at: "1" }, new_data: { name: "Caneca térmica preta 500 ml com tampa e alça", price_cents: 7990, stock_quantity: 12, updated_at: "2" } };
    case 3:
      return { ...base, action: "INSERT", table_name: "store_coupons", old_data: null, new_data: { code: "NATAL10", discount_type: "percent", discount_value: 10, customer_email: "nao-deveria@aparecer.com" } };
    default:
      return { ...base, action: "DELETE", table_name: "organization_invitations", old_data: { email: "convidado@exemplo.com", role: "finance" }, new_data: null };
  }
}

let failedOnce = false;
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, location.href);
  if (url.pathname === "/api/admin/audit") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (scenario === "erro" && !failedOnce) {
      failedOnce = true;
      return new Response(JSON.stringify({ error: "Falha ao consultar a auditoria.", code: "internal_error" }), { status: 500 });
    }
    if (scenario === "vazio") return new Response(JSON.stringify({ entries: [], nextBeforeId: null, scope: "full" }), { status: 200 });
    const before = Number(url.searchParams.get("before") ?? "0");
    const kind = url.searchParams.get("kind");
    let rows = Array.from({ length: 56 }, (_, index) => sample(index));
    if (before) rows = rows.filter((row) => row.id < before);
    let entries = rows.map(describeAuditRow);
    if (kind) entries = entries.filter((entry) => entry.kind === kind);
    const page = paginateAudit(entries, 50);
    return new Response(JSON.stringify({ entries: page.items, nextBeforeId: page.nextBeforeId, scope: "full" }), { status: 200 });
  }
  return realFetch(input, init);
};

const members = ACTORS.map((actor) => ({ userId: actor.id, email: actor.email, role: actor.role }));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="page" style={{ padding: "24px clamp(16px, 3vw, 40px)" }}>
      <PageHeader
        eyebrow="08 · Segurança e admin"
        title="Auditoria"
        description="Quem fez o quê e quando. Registro só de inclusão: ninguém edita nem apaga, nem o dono."
        actions={<a className="link" href="/admin">Voltar à Administração</a>}
      />
      <section className="panel" aria-label="Trilha de auditoria">
        <AuditLog
          initialFilters={{ from: null, to: null, kind: null, entity: null, actorId: null, recordId: null, beforeId: null }}
          members={scenario === "financeiro" ? null : members}
          scope={scenario === "financeiro" ? "finance" : "full"}
        />
      </section>
      <section className="panel" aria-label="Papéis e permissões" id="papeis">
        <h2 style={{ marginTop: 0 }}>Papéis e permissões</h2>
        <RolesPanel />
      </section>
    </div>
  </StrictMode>,
);

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuditLog, type AuditMemberOption } from "@/components/admin/audit/AuditLog";
import { PageHeader } from "@/components/ui/PageHeader";
import { parseAuditFilters } from "@/lib/admin/audit";
import { can, canAny } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace, listMembers } from "@/lib/tenancy/service";

export const metadata: Metadata = {
  title: "Auditoria",
  description: "Quem fez o quê no workspace: criações, edições, exclusões, status e credenciais.",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

function toParams(raw: Awaited<SearchParams>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && key !== "before") params.set(key, first);
  }
  return params;
}

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/auditoria");
  const workspace = await findWorkspace(supabase, user.id);

  const header = (
    <PageHeader
      eyebrow="08 · Segurança e admin"
      title="Auditoria"
      description="Quem fez o quê e quando. Registro só de inclusão: ninguém edita nem apaga, nem o dono."
      actions={
        <Link className="link" href="/admin">
          Voltar à Administração
        </Link>
      }
    />
  );

  if (!workspace || !canAny(workspace.role, ["audit.read", "audit.read_finance"])) {
    return (
      <div className="page">
        {header}
        <section className="panel">
          <div className="empty">
            <p className="empty-title">Acesso restrito</p>
            <p>A auditoria é do dono, dos administradores e (só a parte financeira) do Financeiro.</p>
            <Link className="button button-secondary empty-action" href="/painel">
              Ir para o Painel
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const full = can(workspace.role, "audit.read");
  const parsed = parseAuditFilters(toParams(await searchParams));
  const initialFilters = parsed.ok
    ? parsed.value
    : { from: null, to: null, kind: null, entity: null, actorId: null, recordId: null, beforeId: null };

  let members: AuditMemberOption[] | null = null;
  if (full) {
    try {
      const result = await listMembers(supabase, workspace.organizationId);
      if (result.state === "ok") {
        members = result.members.map((member) => ({ userId: member.userId, email: member.email, role: member.role }));
      }
    } catch {
      // Sem a lista, o filtro "Quem" some; a trilha continua.
      members = null;
    }
  }

  return (
    <div className="page">
      {header}
      <section className="panel" aria-label="Trilha de auditoria">
        <AuditLog initialFilters={initialFilters} members={members} scope={full ? "full" : "finance"} />
      </section>
    </div>
  );
}

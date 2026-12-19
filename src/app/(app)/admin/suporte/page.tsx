import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { can } from "@/lib/admin/permissions";
import { SupportAdminClient } from "./SupportAdminClient";

export const metadata: Metadata = {
  title: "Central de Suporte | SMKON Admin",
  description: "Operação completa de atendimento ao cliente: tickets, filas, SLA, incidentes, base de conhecimento e satisfação.",
};

export default async function AdminSuportePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole = "viewer";
  let userId = "";

  if (user) {
    userId = user.id;
    const ws = await findWorkspace(supabase, user.id);
    if (ws) userRole = ws.role;
  }

  if (!can(userRole, "support.tickets.read")) {
    return (
      <div className="page">
        <PageHeader eyebrow="10 · Central de Suporte" title="Central de Suporte" />
        <p className="feedback-error" role="alert">
          Seu papel não tem acesso à Central de Suporte. Peça ao dono do workspace para ajustar seu papel em Administração.
        </p>
        <Link className="link" href="/painel">
          Voltar ao painel
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="10 · Central de Suporte"
        title="Central de Atendimento"
        description="Tickets, filas, SLA em dias úteis, respostas prontas, base de conhecimento, incidentes, satisfação e auditoria."
        actions={
          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <Link className="button button-secondary" href="/loja/suporte" target="_blank">
              Abrir Central Pública ↗
            </Link>
            <Link className="link" href="/admin/auditoria">
              Auditoria
            </Link>
            <Link className="link" href="/admin">
              Administração
            </Link>
          </div>
        }
      />

      <SupportAdminClient
        currentUserId={userId}
        canWrite={can(userRole, "support.tickets.write")}
        canManage={can(userRole, "support.manage")}
      />
    </div>
  );
}


import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { SupportDashboardClient } from "@/components/admin/support/SupportDashboardClient";

export const metadata: Metadata = {
  title: "Central de Suporte | SMKON Admin",
  description: "Central profissional de atendimento: tickets, chat, filas, SLA comercial, base de conhecimento, incidentes, CSAT e QA.",
};

export default async function AdminSuportePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const workspace = user ? await findWorkspace(supabase, user.id) : null;
  const canOperate =
    workspace?.role === "owner" || workspace?.role === "admin" || workspace?.role === "analyst";

  if (!workspace || !canOperate) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="10 · Central de Suporte"
          title="Central de Suporte"
          description="Área restrita à equipe de atendimento e administradores do workspace."
          actions={<Link className="link" href="/painel">Voltar à Visão Geral</Link>}
        />
        <section className="panel">
          <p className="feedback feedback-error" role="alert">
            Seu papel atual ({workspace?.role ?? "sem workspace"}) não possui permissão para operar a Central de Suporte.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="10 · Central de Suporte"
        title="Central de Atendimento Profissional"
        description="Tickets, filas, SLA comercial, notas internas isoladas, respostas prontas, base de conhecimento, incidentes, CSAT e IA assistiva."
        actions={
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <Link className="button button-secondary button-small" href="/loja/suporte" target="_blank">
              Portal do Cliente ↗
            </Link>
            <Link className="link" href="/admin/loja">
              Gestão da Loja
            </Link>
          </div>
        }
      />
      <SupportDashboardClient
        userRole={workspace.role}
        isSupervisor={workspace.role === "owner" || workspace.role === "admin"}
      />
    </div>
  );
}

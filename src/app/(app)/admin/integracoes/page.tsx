import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { IntegrationCenter } from "@/components/admin/integrations/IntegrationCenter";
import { PageHeader } from "@/components/ui/PageHeader";
import { loadWorkspaceIntegrations } from "@/lib/admin/integrations-workspace";
import { integrationCenter } from "@/lib/integrations/center";
import { ALL_PROVIDER_ADAPTERS } from "@/lib/integrations/adapters";
import { runSecurityAdminDiagnostics } from "@/lib/integrations/core/diagnostics";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { can } from "@/lib/admin/permissions";

export const metadata: Metadata = {
  title: "Central de Integrações",
  description: "Status real de cada conector, credenciais mascaradas e teste de conexão.",
};

export const dynamic = "force-dynamic";

export default async function IntegrationCenterPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/integracoes");
  const workspace = await findWorkspace(supabase, user.id);
  // A2: permissão integrations.manage (dono, administrador).
  const isAdmin = workspace ? can(workspace.role, "integrations.manage") : false;

  const header = (
    <PageHeader
      eyebrow="08 · Segurança e admin"
      title="Central de Integrações"
      description="O que está conectado de verdade neste ambiente, o que falta configurar e um teste real de cada conector."
      actions={
        <Link className="link" href="/admin">
          Voltar à Administração
        </Link>
      }
    />
  );

  if (!workspace || !isAdmin) {
    return (
      <div className="page">
        {header}
        <section className="panel">
          <div className="empty">
            <p className="empty-title">Acesso restrito</p>
            <p>Só o dono ou um administrador do workspace vê e testa integrações. Peça acesso a quem administra o workspace.</p>
            <Link className="button button-secondary empty-action" href="/painel">
              Ir para o Painel
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const workspaceState = await loadWorkspaceIntegrations(supabase, workspace.organizationId);
  const items = integrationCenter(process.env, workspaceState);
  const diagnostics = runSecurityAdminDiagnostics(process.env);
  const hubsMeta = ALL_PROVIDER_ADAPTERS.map((adapter) => ({
    id: adapter.id,
    displayName: adapter.displayName,
    category: adapter.category,
    authType: adapter.authType,
    requiresExternalApproval: adapter.requiresExternalApproval,
    developerPortalUrl: adapter.developerPortalUrl,
  }));

  return (
    <div className="page">
      {header}
      <IntegrationCenter items={items} workspace={workspaceState} diagnostics={diagnostics} hubsMeta={hubsMeta} />
    </div>
  );
}

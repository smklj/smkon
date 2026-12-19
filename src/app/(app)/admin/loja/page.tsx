import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { getStoreSettings } from "@/lib/store/repository";
import { inspectStoreProviders } from "@/lib/readiness/store-checks";
import { StoreAdminClient } from "./StoreAdminClient";

export const metadata: Metadata = {
  title: "Gestão da Loja Virtual | SMKON Admin",
  description: "Gerenciamento completo de produtos físicos, digitais, variações, pedidos, cupons e configurações da loja.",
};

export default async function AdminLojaPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const workspace = user ? await findWorkspace(supabase, user.id) : null;
  const isAdmin = workspace?.role === "owner" || workspace?.role === "admin";

  if (!workspace || !isAdmin) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="09 · Loja Virtual & Comercial"
          title="Gestão da Loja Virtual"
          description="Área restrita a administradores (owner ou admin) do workspace."
          actions={
            <Link className="link" href="/painel">
              Voltar à Visão Geral
            </Link>
          }
        />
        <section className="panel">
          <p className="feedback feedback-error" role="alert">
            Seu papel atual ({workspace?.role ?? "sem workspace"}) não possui permissão para administrar a Loja Virtual.
          </p>
        </section>
      </div>
    );
  }

  const initialSettings = await getStoreSettings(workspace.organizationId);
  const initialProviders = inspectStoreProviders(process.env);

  return (
    <div className="page">
      <PageHeader
        eyebrow="09 · Loja Virtual & Comercial"
        title="Gestão da Loja Virtual"
        description="Produtos, variações, pedidos com máquina de estados, cupons e configurações sincronizadas com a vitrine."
        actions={
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <Link className="button button-secondary button-small" href="/loja" target="_blank">
              Abrir Loja Pública ↗
            </Link>
            <Link className="link" href="/admin">
              Admin Geral
            </Link>
          </div>
        }
      />

      <StoreAdminClient
        workspaceId={workspace.organizationId}
        userRole={workspace.role}
        initialSettings={initialSettings}
        initialProviders={initialProviders}
      />
    </div>
  );
}

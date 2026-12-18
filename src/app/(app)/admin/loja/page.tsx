import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { getStoreSettings } from "@/lib/store/repository";
import { STATE_LABEL, STATE_TONE, storeProviderStatus } from "@/lib/integrations/center";
import { can, canAny, STORE_ADMIN_PERMISSIONS, visibleStoreTabs, type StoreTab } from "@/lib/admin/permissions";
import { ORDER_TABLE_SPEC } from "@/lib/admin/store-orders";
import { defaultTableState, parseTableState } from "@/lib/admin/table";
import { StoreAdminClient } from "./StoreAdminClient";

export const metadata: Metadata = {
  title: "Gestão da Loja Virtual | SMKON Admin",
  description: "Gerenciamento completo de produtos físicos, digitais, achados Shopee, pedidos e aparência da loja.",
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

function toParams(raw: Awaited<SearchParams>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string") params.set(key, first);
  }
  return params;
}

export default async function AdminLojaPage({ searchParams }: { searchParams: SearchParams }) {
  const params = toParams(await searchParams);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let workspaceId = "default";
  let userRole = "member";

  if (user) {
    const ws = await findWorkspace(supabase, user.id);
    if (ws) {
      workspaceId = ws.organizationId;
      userRole = ws.role;
    }
  }

  // A2: a página só abre para quem tem alguma permissão da loja; cada aba e cada rota conferem a sua.
  if (!canAny(userRole, STORE_ADMIN_PERMISSIONS)) {
    return (
      <div className="page">
        <PageHeader eyebrow="09 · Loja Virtual & Comercial" title="Gestão da Loja Virtual" />
        <p className="feedback-error" role="alert">
          Seu papel não tem acesso à Gestão da Loja. Peça ao dono do workspace para ajustar seu papel em Administração.
        </p>
        <Link className="link" href="/painel">Voltar ao painel</Link>
      </div>
    );
  }

  const initialSettings = await getStoreSettings(workspaceId);
  // A3: aba e tabela de pedidos vêm da URL; valor inválido volta ao padrão (a API valida de novo).
  const tabs = visibleStoreTabs(userRole);
  const requestedTab = params.get("aba");
  const initialTab = tabs.find((tab) => tab === requestedTab) ?? null;
  const parsedOrders = parseTableState(ORDER_TABLE_SPEC, params, { strict: false });
  const initialOrderState = parsedOrders.ok ? parsedOrders.value : defaultTableState(ORDER_TABLE_SPEC);
  // Só quem gerencia integrações recebe o status (nomes de variáveis); nunca valores.
  const providerStatus =
    can(userRole, "integrations.manage")
      ? storeProviderStatus(process.env).map((item) => ({
          id: item.id,
          title: item.title,
          label: STATE_LABEL[item.state],
          tone: STATE_TONE[item.state],
          note: item.note,
        }))
      : [];

  return (
    <div className="page">
      <PageHeader
        eyebrow="09 · Loja Virtual & Comercial"
        title="Gestão da Loja Virtual"
        description="Controle de produtos próprios, infoprodutos, achados da Shopee, pedidos, logística e pagamentos."
        actions={
          <div style={{ display: "flex", gap: "10px" }}>
            <Link className="store-btn store-btn-secondary" href="/loja" target="_blank" style={{ padding: "8px 14px", fontSize: "13px" }}>
              Abrir Loja Pública ↗
            </Link>
            <Link className="link" href="/admin" style={{ alignSelf: "center", fontSize: "13px" }}>
              Voltar ao Admin Geral
            </Link>
          </div>
        }
      />

      <StoreAdminClient
        workspaceId={workspaceId}
        userRole={userRole}
        initialSettings={initialSettings}
        providerStatus={providerStatus}
        initialTab={initialTab as StoreTab | null}
        initialOrderState={initialOrderState}
      />
    </div>
  );
}

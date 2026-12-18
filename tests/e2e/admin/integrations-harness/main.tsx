/**
 * Harness visual da Central de Integrações (A1): renderiza os componentes reais com o CSS do app,
 * sem login. Os dados vêm de integrationCenter() calculado no Node (data.json) e o fetch das rotas
 * de admin é simulado (a rota real exige sessão de owner/admin).
 */
import "../../../../src/app/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { IntegrationCenter } from "@/components/admin/integrations/IntegrationCenter";
import { StoreProviderStatus, type StoreProviderStatusItem } from "@/components/admin/store/StoreProviderStatus";
import type { IntegrationItem, WorkspaceIntegrations } from "@/lib/integrations/center";
import { Toaster } from "@/components/ui/Toaster";
import { PageHeader } from "@/components/ui/PageHeader";
import rawData from "./data.json";

type Scenario = { items: IntegrationItem[]; workspace: WorkspaceIntegrations; store: StoreProviderStatusItem[] };
// O JSON vem de integrationCenter() (gen-data.ts); o TypeScript só infere string nos campos de união.
const data = rawData as unknown as { parcial: Scenario; vazio: Scenario };
const scenario = new URLSearchParams(location.search).get("cenario") === "vazio" ? data.vazio : data.parcial;

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url.endsWith("/api/admin/integrations/test")) {
    const { id } = JSON.parse(String(init?.body ?? "{}"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const body =
      id === "melhor_envio"
        ? { ok: false, code: "credential_rejected", message: "O provedor recusou a credencial. Gere uma nova e atualize o secret.", latencyMs: 212, httpStatus: 401 }
        : { ok: true, code: "ok", message: "Conexão confirmada pelo provedor.", latencyMs: 184, httpStatus: 200, details: id === "mercado_pago" ? { modo: "sandbox", site: "MLB" } : undefined };
    return new Response(JSON.stringify({ integration: id, testedAt: new Date().toISOString(), ...body }), { status: 200 });
  }
  if (url.endsWith("/api/admin/integrations/metricool")) {
    return new Response(JSON.stringify({ error: "O Metricool recusou o token.", code: "credential_rejected", fieldErrors: { userToken: "Token recusado pelo Metricool." } }), { status: 422 });
  }
  return realFetch(input, init);
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="page" style={{ padding: "24px clamp(16px, 3vw, 40px)" }}>
      <PageHeader
        eyebrow="08 · Segurança e admin"
        title="Central de Integrações"
        description="O que está conectado de verdade neste ambiente, o que falta configurar e um teste real de cada conector."
        actions={<a className="link" href="/admin">Voltar à Administração</a>}
      />
      <IntegrationCenter items={scenario.items} workspace={scenario.workspace} />
      <section className="panel" aria-label="Aba Aparência da Loja (trecho)">
        <StoreProviderStatus items={scenario.store} />
      </section>
    </div>
    <Toaster />
  </StrictMode>,
);

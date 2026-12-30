"use client";

import Link from "next/link";
import { useState } from "react";
import { centerSummary, type IntegrationItem, type WorkspaceIntegrations } from "@/lib/integrations/center";

type Props = {
  items: IntegrationItem[];
  workspace: WorkspaceIntegrations;
};

export function IntegrationMetricsBar({ items, workspace }: Props) {
  const summary = centerSummary(items);
  const testableItems = items.filter((item) => Boolean(item.testId));
  const readinessPct = summary.total > 0 ? Math.round((summary.connected / summary.total) * 100) : 0;

  const [testingAll, setTestingAll] = useState(false);
  const [syncingMetricool, setSyncingMetricool] = useState(false);
  const [syncingMl, setSyncingMl] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const metricoolConnected = workspace.metricool?.status === "connected";
  const mlConnected = workspace.mercadoLivre?.status === "connected";

  async function handleTestAll() {
    if (!testableItems.length || testingAll) return;
    setTestingAll(true);
    setFeedback(null);
    let okCount = 0;
    let failCount = 0;
    let rateLimited = false;
    try {
      for (const item of testableItems) {
        const res = await fetch("/api/admin/integrations/test", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: item.testId }),
        });
        if (res.status === 429) {
          rateLimited = true;
          break;
        }
        const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (res.ok && data?.ok) okCount += 1;
        else failCount += 1;
      }
      setFeedback({
        tone: !rateLimited && failCount === 0 ? "ok" : "error",
        text: rateLimited
          ? `Limite de testes atingido (HTTP 429) após ${okCount + failCount} de ${testableItems.length} conector(es). Aguarde 1 minuto para continuar.`
          : `Teste em lote concluído: ${okCount} aprovada(s) e ${failCount} com falha de ${testableItems.length} conector(es).`,
      });
    } catch {
      setFeedback({ tone: "error", text: "Falha de rede ao executar o teste em lote das integrações." });
    } finally {
      setTestingAll(false);
    }
  }

  async function handleSyncMetricool() {
    if (syncingMetricool) return;
    setSyncingMetricool(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/metricool/sync", { method: "POST" });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        setFeedback({ tone: "error", text: data?.error || "Não foi possível sincronizar o Metricool agora." });
      } else {
        setFeedback({ tone: "ok", text: data?.message || "Sincronização do Metricool executada com sucesso." });
      }
    } catch {
      setFeedback({ tone: "error", text: "Falha de rede ao sincronizar o Metricool." });
    } finally {
      setSyncingMetricool(false);
    }
  }

  async function handleSyncMercadoLivre() {
    if (syncingMl) return;
    setSyncingMl(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/mercado-livre/sync", { method: "POST" });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        setFeedback({ tone: "error", text: data?.error || "Não foi possível sincronizar o Mercado Livre agora." });
      } else {
        setFeedback({ tone: "ok", text: data?.message || "Sincronização do Mercado Livre executada com sucesso." });
      }
    } catch {
      setFeedback({ tone: "error", text: "Falha de rede ao sincronizar o Mercado Livre." });
    } finally {
      setSyncingMl(false);
    }
  }

  return (
    <section className="panel" aria-label="Métricas e ações das integrações">
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: "12px",
          marginBottom: "14px",
        }}
      >
        <div className="panel" style={{ padding: "12px 14px", margin: 0 }}>
          <span className="eyebrow">Conectadas</span>
          <p style={{ fontSize: "24px", fontWeight: 700, fontVariantNumeric: "tabular-nums", marginTop: "4px" }}>
            {summary.connected} / {summary.total}
          </p>
        </div>
        <div className="panel" style={{ padding: "12px 14px", margin: 0 }}>
          <span className="eyebrow">Prontidão</span>
          <p style={{ fontSize: "24px", fontWeight: 700, fontVariantNumeric: "tabular-nums", marginTop: "4px" }}>
            {readinessPct}%
          </p>
        </div>
        <div className="panel" style={{ padding: "12px 14px", margin: 0 }}>
          <span className="eyebrow">Atenção</span>
          <p style={{ fontSize: "24px", fontWeight: 700, fontVariantNumeric: "tabular-nums", marginTop: "4px" }}>
            {summary.attention}
          </p>
        </div>
        <div className="panel" style={{ padding: "12px 14px", margin: 0 }}>
          <span className="eyebrow">Testáveis agora</span>
          <p style={{ fontSize: "24px", fontWeight: 700, fontVariantNumeric: "tabular-nums", marginTop: "4px" }}>
            {testableItems.length}
          </p>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <button
          type="button"
          className="button button-primary"
          onClick={handleTestAll}
          disabled={testingAll || testableItems.length === 0}
        >
          {testingAll ? "Testando conexões..." : `Testar todas (${testableItems.length})`}
        </button>

        {metricoolConnected ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleSyncMetricool}
            disabled={syncingMetricool}
          >
            {syncingMetricool ? "Sincronizando Metricool..." : "Sincronizar Metricool"}
          </button>
        ) : null}

        {mlConnected ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleSyncMercadoLivre}
            disabled={syncingMl}
          >
            {syncingMl ? "Sincronizando Mercado Livre..." : "Sincronizar Mercado Livre"}
          </button>
        ) : (
          <Link href="/admin#integracoes-titulo" className="button button-secondary">
            Conectar Mercado Livre (OAuth)
          </Link>
        )}
      </div>

      {feedback ? (
        <p
          className={`feedback ${feedback.tone === "ok" ? "feedback-ok" : "feedback-error"}`}
          role="status"
          style={{ marginTop: "12px" }}
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import type { QuoteAdminConfig } from "@/lib/store/quote-engine";
import type {
  ExternalIntegrationItem,
  FunctionalModuleItem,
  SolutionItem,
} from "@/lib/store/quote-catalog";
import type { StoredQuoteProposal } from "@/lib/store/quote-repository";
import { formatProposalBRL, printProposalPdf } from "@/components/store/quotes/ProposalPrintDocument";

type AdminQuotesResponse = {
  config: QuoteAdminConfig;
  catalog: {
    solutions: SolutionItem[];
    modules: FunctionalModuleItem[];
    integrations: ExternalIntegrationItem[];
  };
  proposals: StoredQuoteProposal[];
};

export function QuotesAdminPanel() {
  const [data, setData] = useState<AdminQuotesResponse | null>(null);
  const [config, setConfig] = useState<QuoteAdminConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [subTab, setSubTab] = useState<"geral" | "solucoes" | "modulos" | "integracoes" | "propostas">("geral");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/store/quotes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Erro ${r.status}`))))
      .then((res: AdminQuotesResponse) => {
        if (!active) return;
        setData(res);
        setConfig(res.config);
      })
      .catch((err) => {
        if (active) setNotice({ type: "err", text: err?.message || "Erro ao carregar painel de orçamentos." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/store/quotes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error || "Não foi possível salvar." });
      } else {
        setConfig(json.config);
        setNotice({ type: "ok", text: "Tabela de preços e regras do simulador salvas com sucesso." });
      }
    } catch {
      setNotice({ type: "err", text: "Erro de rede ao salvar configuração." });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p style={{ padding: 16, color: "var(--muted)" }}>Carregando configuração do simulador...</p>;
  }
  if (!config || !data) {
    return <p style={{ padding: 16, color: "var(--danger, #C33D3D)" }}>{notice?.text || "Sem dados."}</p>;
  }

  const q = search.trim().toLowerCase();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Simulador de Orçamentos &amp; Tabela de Preços</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>
            Centralize preços-base, módulos, integrações, margens internas e acompanhe propostas emitidas.
          </p>
        </div>
        <button type="button" className="store-btn store-btn-primary" onClick={handleSave} disabled={saving}>
          {saving ? "Salvando..." : "Salvar Alterações"}
        </button>
      </div>

      {notice && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 8,
            background: notice.type === "ok" ? "#ECFDF3" : "#FDF2F2",
            color: notice.type === "ok" ? "#067647" : "#B42318",
            fontSize: 13,
          }}
        >
          {notice.text}
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {(
          [
            ["geral", "Regras, Margens e Termos"],
            ["solucoes", `Soluções (${data.catalog.solutions.length})`],
            ["modulos", `Módulos (${data.catalog.modules.length})`],
            ["integracoes", `Integrações (${data.catalog.integrations.length})`],
            ["propostas", `Propostas Emitidas (${data.proposals.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`orc-tab ${subTab === id ? "is-active" : ""}`}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === "geral" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
          <label className="orc-field">
            <span>Margem comercial interna (%) — oculta do cliente</span>
            <input
              type="number"
              className="orc-input"
              min={0}
              max={100}
              value={config.commercialMarginPercent}
              onChange={(e) => setConfig({ ...config, commercialMarginPercent: Number(e.target.value) })}
            />
          </label>
          <label className="orc-field">
            <span>Desconto máximo autorizado (%)</span>
            <input
              type="number"
              className="orc-input"
              min={0}
              max={50}
              value={config.maxAuthorizedDiscountPercent}
              onChange={(e) => setConfig({ ...config, maxAuthorizedDiscountPercent: Number(e.target.value) })}
            />
          </label>
          <label className="orc-field">
            <span>Validade padrão da proposta (dias)</span>
            <input
              type="number"
              className="orc-input"
              min={1}
              max={90}
              value={config.proposalValidityDays}
              onChange={(e) => setConfig({ ...config, proposalValidityDays: Number(e.target.value) })}
            />
          </label>
          <label className="orc-field">
            <span>Valor por tela/página extra (R$)</span>
            <input
              type="number"
              className="orc-input"
              value={Math.round(config.pageExtraCents / 100)}
              onChange={(e) => setConfig({ ...config, pageExtraCents: Math.max(0, Number(e.target.value)) * 100 })}
            />
          </label>
          <label className="orc-field">
            <span>Implantação / Deploy (R$)</span>
            <input
              type="number"
              className="orc-input"
              value={Math.round(config.deployServiceCents / 100)}
              onChange={(e) => setConfig({ ...config, deployServiceCents: Math.max(0, Number(e.target.value)) * 100 })}
            />
          </label>
          <label className="orc-field">
            <span>Manutenção mensal opcional (R$)</span>
            <input
              type="number"
              className="orc-input"
              value={Math.round(config.maintenanceMonthlyCents / 100)}
              onChange={(e) =>
                setConfig({ ...config, maintenanceMonthlyCents: Math.max(0, Number(e.target.value)) * 100 })
              }
            />
          </label>
          <label className="orc-field">
            <span>Suporte dedicado mensal opcional (R$)</span>
            <input
              type="number"
              className="orc-input"
              value={Math.round(config.supportMonthlyCents / 100)}
              onChange={(e) => setConfig({ ...config, supportMonthlyCents: Math.max(0, Number(e.target.value)) * 100 })}
            />
          </label>
          <label className="orc-field" style={{ gridColumn: "1 / -1" }}>
            <span>Condições comerciais da proposta</span>
            <textarea
              rows={2}
              className="orc-input"
              value={config.commercialTerms}
              onChange={(e) => setConfig({ ...config, commercialTerms: e.target.value })}
            />
          </label>
          <label className="orc-field" style={{ gridColumn: "1 / -1" }}>
            <span>Garantia e política de suporte</span>
            <textarea
              rows={2}
              className="orc-input"
              value={config.warrantyAndSupportTerms}
              onChange={(e) => setConfig({ ...config, warrantyAndSupportTerms: e.target.value })}
            />
          </label>
        </div>
      )}

      {(subTab === "solucoes" || subTab === "modulos" || subTab === "integracoes") && (
        <input
          type="search"
          className="orc-input"
          style={{ maxWidth: 340 }}
          placeholder="Filtrar por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      {subTab === "solucoes" && (
        <div className="orc-table-wrap">
          <table className="orc-table">
            <thead>
              <tr>
                <th>Solução</th>
                <th>Complexidade</th>
                <th>Preço Base (R$)</th>
                <th>Ativa</th>
              </tr>
            </thead>
            <tbody>
              {data.catalog.solutions
                .filter((s) => !q || s.name.toLowerCase().includes(q))
                .map((s) => {
                  const cents = config.solutionPriceOverrides[s.id] ?? s.baseCents;
                  const active = config.solutionActiveOverrides[s.id] ?? s.active ?? true;
                  return (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong></td>
                      <td>{s.complexity}</td>
                      <td>
                        <input
                          type="number"
                          className="orc-input"
                          style={{ maxWidth: 130 }}
                          value={Math.round(cents / 100)}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              solutionPriceOverrides: {
                                ...config.solutionPriceOverrides,
                                [s.id]: Math.max(0, Number(e.target.value)) * 100,
                              },
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              solutionActiveOverrides: {
                                ...config.solutionActiveOverrides,
                                [s.id]: e.target.checked,
                              },
                            })
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "modulos" && (
        <div className="orc-table-wrap">
          <table className="orc-table">
            <thead>
              <tr>
                <th>Módulo</th>
                <th>Complexidade</th>
                <th>Valor (R$)</th>
                <th>Ativo</th>
              </tr>
            </thead>
            <tbody>
              {data.catalog.modules
                .filter((m) => !q || m.name.toLowerCase().includes(q))
                .map((m) => {
                  const cents = config.modulePriceOverrides[m.id] ?? m.priceCents;
                  const active = config.moduleActiveOverrides[m.id] ?? m.active ?? true;
                  return (
                    <tr key={m.id}>
                      <td><strong>{m.name}</strong></td>
                      <td>{m.complexity}</td>
                      <td>
                        <input
                          type="number"
                          className="orc-input"
                          style={{ maxWidth: 130 }}
                          value={Math.round(cents / 100)}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              modulePriceOverrides: {
                                ...config.modulePriceOverrides,
                                [m.id]: Math.max(0, Number(e.target.value)) * 100,
                              },
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              moduleActiveOverrides: {
                                ...config.moduleActiveOverrides,
                                [m.id]: e.target.checked,
                              },
                            })
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "integracoes" && (
        <div className="orc-table-wrap">
          <table className="orc-table">
            <thead>
              <tr>
                <th>Integração</th>
                <th>Tipo</th>
                <th>Custo Dev (R$)</th>
                <th>Ativa</th>
              </tr>
            </thead>
            <tbody>
              {data.catalog.integrations
                .filter((i) => !q || i.name.toLowerCase().includes(q))
                .map((i) => {
                  const cents = config.integrationPriceOverrides[i.id] ?? i.devCostCents;
                  const active = config.integrationActiveOverrides[i.id] ?? i.active ?? true;
                  return (
                    <tr key={i.id}>
                      <td><strong>{i.name}</strong></td>
                      <td>{i.implementationType}</td>
                      <td>
                        <input
                          type="number"
                          className="orc-input"
                          style={{ maxWidth: 130 }}
                          value={Math.round(cents / 100)}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              integrationPriceOverrides: {
                                ...config.integrationPriceOverrides,
                                [i.id]: Math.max(0, Number(e.target.value)) * 100,
                              },
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              integrationActiveOverrides: {
                                ...config.integrationActiveOverrides,
                                [i.id]: e.target.checked,
                              },
                            })
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "propostas" && (
        <div className="orc-table-wrap">
          <table className="orc-table">
            <thead>
              <tr>
                <th>Protocolo</th>
                <th>Cliente</th>
                <th>Projeto / Solução</th>
                <th>Investimento</th>
                <th>Prazo</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {data.proposals.map((p) => (
                <tr key={p.protocol}>
                  <td><strong>{p.protocol}</strong></td>
                  <td>
                    {p.client.name}
                    {p.client.company ? ` (${p.client.company})` : ""}
                  </td>
                  <td>{p.client.projectName || p.result.solutionName}</td>
                  <td>{formatProposalBRL(p.result.totalInvestmentCents)}</td>
                  <td>{p.result.estimatedDays}d úteis</td>
                  <td>
                    <button
                      type="button"
                      className="orc-pill"
                      onClick={() => printProposalPdf(p)}
                    >
                      Abrir PDF
                    </button>
                  </td>
                </tr>
              ))}
              {data.proposals.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ color: "var(--muted)" }}>
                    Nenhuma proposta emitida ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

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

function safeNonNegNumber(raw: string, fallback = 0): number {
  const normalized = raw.replace(",", ".").trim();
  if (!normalized) return fallback;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, n);
}

function centsToReaisNumber(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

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
      const json = (await res.json().catch(() => null)) as { error?: string; config?: QuoteAdminConfig } | null;
      if (!res.ok) {
        setNotice({ type: "err", text: json?.error || "Não foi possível salvar." });
      } else {
        if (json?.config) setConfig(json.config);
        setNotice({ type: "ok", text: "Tabela de preços e regras do simulador salvas com sucesso." });
      }
    } catch {
      setNotice({ type: "err", text: "Erro de rede ao salvar configuração." });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="skeleton-list" aria-busy="true" aria-label="Carregando configuração do simulador">
        <span />
        <span />
        <span />
      </div>
    );
  }
  if (!config || !data) {
    return (
      <p className="feedback feedback-error" role="alert">
        {notice?.text || "Sem dados do simulador."}
      </p>
    );
  }

  const q = search.trim().toLowerCase();

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, color: "var(--text)" }}>Simulador de Orçamentos &amp; Tabela de Preços</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            Centralize preços-base, módulos, integrações, margens internas e acompanhe propostas emitidas.
          </p>
        </div>
        <button type="button" className="button button-primary" onClick={handleSave} disabled={saving} aria-busy={saving}>
          {saving ? "Salvando…" : "Salvar alterações"}
        </button>
      </div>

      {notice && (
        <p
          className={`feedback ${notice.type === "ok" ? "feedback-ok" : "feedback-error"}`}
          role={notice.type === "ok" ? "status" : "alert"}
        >
          {notice.text}
        </p>
      )}

      <div className="store-subtabs" role="tablist" aria-label="Áreas do simulador de orçamentos">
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
            id={`quotes-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            aria-controls={`quotes-panel-${id}`}
            className={`button button-small ${subTab === id ? "button-primary" : "button-secondary"}`}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === "geral" && (
        <div id="quotes-panel-geral" role="tabpanel" aria-labelledby="quotes-tab-geral" className="form-grid">
          <label className="field">
            <span>Margem comercial interna (%) — oculta do cliente</span>
            <input
              type="number"
              min={0}
              max={100}
              value={config.commercialMarginPercent}
              onChange={(e) =>
                setConfig({ ...config, commercialMarginPercent: Math.min(100, safeNonNegNumber(e.target.value)) })
              }
            />
          </label>
          <label className="field">
            <span>Desconto máximo autorizado (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={config.maxAuthorizedDiscountPercent}
              onChange={(e) =>
                setConfig({ ...config, maxAuthorizedDiscountPercent: Math.min(50, safeNonNegNumber(e.target.value)) })
              }
            />
          </label>
          <label className="field">
            <span>Validade padrão da proposta (dias)</span>
            <input
              type="number"
              min={1}
              max={90}
              value={config.proposalValidityDays}
              onChange={(e) =>
                setConfig({ ...config, proposalValidityDays: Math.max(1, Math.min(90, Math.round(safeNonNegNumber(e.target.value, 1)))) })
              }
            />
          </label>
          <label className="field">
            <span>Valor por tela/página extra (R$)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={centsToReaisNumber(config.pageExtraCents)}
              onChange={(e) => setConfig({ ...config, pageExtraCents: Math.round(safeNonNegNumber(e.target.value) * 100) })}
            />
          </label>
          <label className="field">
            <span>Implantação / Deploy (R$)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={centsToReaisNumber(config.deployServiceCents)}
              onChange={(e) => setConfig({ ...config, deployServiceCents: Math.round(safeNonNegNumber(e.target.value) * 100) })}
            />
          </label>
          <label className="field">
            <span>Manutenção mensal opcional (R$)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={centsToReaisNumber(config.maintenanceMonthlyCents)}
              onChange={(e) =>
                setConfig({ ...config, maintenanceMonthlyCents: Math.round(safeNonNegNumber(e.target.value) * 100) })
              }
            />
          </label>
          <label className="field">
            <span>Suporte dedicado mensal opcional (R$)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={centsToReaisNumber(config.supportMonthlyCents)}
              onChange={(e) =>
                setConfig({ ...config, supportMonthlyCents: Math.round(safeNonNegNumber(e.target.value) * 100) })
              }
            />
          </label>
          <label className="field field-wide">
            <span>Condições comerciais da proposta</span>
            <textarea
              rows={2}
              value={config.commercialTerms}
              onChange={(e) => setConfig({ ...config, commercialTerms: e.target.value })}
            />
          </label>
          <label className="field field-wide">
            <span>Garantia e política de suporte</span>
            <textarea
              rows={2}
              value={config.warrantyAndSupportTerms}
              onChange={(e) => setConfig({ ...config, warrantyAndSupportTerms: e.target.value })}
            />
          </label>
        </div>
      )}

      {(subTab === "solucoes" || subTab === "modulos" || subTab === "integracoes") && (
        <label className="field" style={{ maxWidth: 360 }}>
          <span>Filtrar por nome</span>
          <input
            type="search"
            placeholder="Digite para filtrar…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}

      {subTab === "solucoes" && (
        <div id="quotes-panel-solucoes" role="tabpanel" aria-labelledby="quotes-tab-solucoes" className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th>Solução</th>
                <th style={{ width: 140 }}>Complexidade</th>
                <th style={{ width: 160 }}>Preço Base (R$)</th>
                <th style={{ width: 88 }}>Ativa</th>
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
                      <td data-label="Solução"><strong className="dt-primary">{s.name}</strong></td>
                      <td data-label="Complexidade">{s.complexity}</td>
                      <td data-label="Preço Base (R$)">
                        <div className="inline-form">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`Preço base de ${s.name}`}
                            style={{ maxWidth: 130 }}
                            value={centsToReaisNumber(cents)}
                            onChange={(e) =>
                              setConfig({
                                ...config,
                                solutionPriceOverrides: {
                                  ...config.solutionPriceOverrides,
                                  [s.id]: Math.round(safeNonNegNumber(e.target.value) * 100),
                                },
                              })
                            }
                          />
                        </div>
                      </td>
                      <td data-label="Ativa">
                        <input
                          type="checkbox"
                          aria-label={`Ativar solução ${s.name}`}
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
        <div id="quotes-panel-modulos" role="tabpanel" aria-labelledby="quotes-tab-modulos" className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th>Módulo</th>
                <th style={{ width: 140 }}>Complexidade</th>
                <th style={{ width: 160 }}>Valor (R$)</th>
                <th style={{ width: 88 }}>Ativo</th>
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
                      <td data-label="Módulo"><strong className="dt-primary">{m.name}</strong></td>
                      <td data-label="Complexidade">{m.complexity}</td>
                      <td data-label="Valor (R$)">
                        <div className="inline-form">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`Valor do módulo ${m.name}`}
                            style={{ maxWidth: 130 }}
                            value={centsToReaisNumber(cents)}
                            onChange={(e) =>
                              setConfig({
                                ...config,
                                modulePriceOverrides: {
                                  ...config.modulePriceOverrides,
                                  [m.id]: Math.round(safeNonNegNumber(e.target.value) * 100),
                                },
                              })
                            }
                          />
                        </div>
                      </td>
                      <td data-label="Ativo">
                        <input
                          type="checkbox"
                          aria-label={`Ativar módulo ${m.name}`}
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
        <div id="quotes-panel-integracoes" role="tabpanel" aria-labelledby="quotes-tab-integracoes" className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th>Integração</th>
                <th style={{ width: 160 }}>Tipo</th>
                <th style={{ width: 160 }}>Custo Dev (R$)</th>
                <th style={{ width: 88 }}>Ativa</th>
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
                      <td data-label="Integração"><strong className="dt-primary">{i.name}</strong></td>
                      <td data-label="Tipo">{i.implementationType}</td>
                      <td data-label="Custo Dev (R$)">
                        <div className="inline-form">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`Custo da integração ${i.name}`}
                            style={{ maxWidth: 130 }}
                            value={centsToReaisNumber(cents)}
                            onChange={(e) =>
                              setConfig({
                                ...config,
                                integrationPriceOverrides: {
                                  ...config.integrationPriceOverrides,
                                  [i.id]: Math.round(safeNonNegNumber(e.target.value) * 100),
                                },
                              })
                            }
                          />
                        </div>
                      </td>
                      <td data-label="Ativa">
                        <input
                          type="checkbox"
                          aria-label={`Ativar integração ${i.name}`}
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
        <div id="quotes-panel-propostas" role="tabpanel" aria-labelledby="quotes-tab-propostas" className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th style={{ width: 170 }}>Protocolo</th>
                <th>Cliente</th>
                <th>Projeto / Solução</th>
                <th className="dt-num" style={{ width: 140 }}>Investimento</th>
                <th style={{ width: 100 }}>Prazo</th>
                <th className="dt-num" style={{ width: 120 }}>Ação</th>
              </tr>
            </thead>
            <tbody>
              {data.proposals.map((p) => (
                <tr key={p.protocol}>
                  <td data-label="Protocolo"><strong className="dt-primary dt-code">{p.protocol}</strong></td>
                  <td data-label="Cliente">
                    {p.client.name}
                    {p.client.company ? ` (${p.client.company})` : ""}
                  </td>
                  <td data-label="Projeto">{p.client.projectName || p.result.solutionName}</td>
                  <td data-label="Investimento" className="dt-num">{formatProposalBRL(p.result.totalInvestmentCents)}</td>
                  <td data-label="Prazo">{p.result.estimatedDays}d úteis</td>
                  <td data-label="Ação" className="dt-num">
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => printProposalPdf(p)}
                    >
                      Abrir PDF
                    </button>
                  </td>
                </tr>
              ))}
              {data.proposals.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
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

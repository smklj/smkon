"use client";

import React from "react";
import type { StoredQuoteProposal } from "@/lib/store/quote-repository";

export function formatProposalBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateBR(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

/**
 * Gera um documento comercial A4 diagramado para impressão / exportação em PDF
 * (não é captura de tela da interface).
 */
export function printProposalPdf(proposal: StoredQuoteProposal): void {
  const { client, result, protocol, createdAt, validUntil } = proposal;

  const breakdownRows = result.breakdown
    .map(
      (item) => `
      <tr>
        <td>
          <strong>${escapeHtml(item.label)}</strong>
          ${item.note ? `<div class="muted">${escapeHtml(item.note)}</div>` : ""}
        </td>
        <td class="num">${item.recurring ? `${formatProposalBRL(item.amountCents)}/mês` : formatProposalBRL(item.amountCents)}</td>
      </tr>`,
    )
    .join("");

  const stageRows = result.stages
    .map(
      (stage) => `
      <tr>
        <td><strong>Etapa ${stage.step} — ${escapeHtml(stage.name)}</strong></td>
        <td>${escapeHtml(stage.deliverable)}</td>
        <td class="num">${stage.days} dias úteis</td>
        <td class="num">${formatProposalBRL(stage.investmentCents)}</td>
      </tr>`,
    )
    .join("");

  const integrationsRows =
    result.integrations.length > 0
      ? result.integrations
          .map(
            (integ) => `
        <tr>
          <td><strong>${escapeHtml(integ.name)}</strong></td>
          <td>${escapeHtml(integ.implementationType)}</td>
          <td class="num">${formatProposalBRL(integ.devCostCents)}</td>
          <td>${escapeHtml(integ.externalRecurringHint)}</td>
        </tr>`,
          )
          .join("")
      : `<tr><td colspan="4" class="muted">Nenhuma integração externa adicional selecionada.</td></tr>`;

  const modulesHtml = [
    ...result.includedModules.map(
      (m) => `<li><strong>${escapeHtml(m.name)}</strong> <span class="badge">Incluído no pacote base</span></li>`,
    ),
    ...result.billedModules.map(
      (m) => `<li><strong>${escapeHtml(m.name)}</strong> — ${formatProposalBRL(m.priceCents)}</li>`,
    ),
  ].join("");

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Proposta Comercial ${escapeHtml(protocol)} — SMKON Engineering</title>
  <style>
    @page { size: A4; margin: 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #141414;
      background: #ffffff;
      margin: 0;
      font-size: 11px;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #B8964A;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .brand {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #141414;
    }
    .brand span { color: #B8964A; }
    .subtitle { font-size: 10px; color: #626262; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 2px; }
    .meta { text-align: right; font-size: 10.5px; color: #3a3a3a; }
    .meta strong { color: #141414; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
    .card {
      border: 1px solid #E8E5DF;
      border-radius: 8px;
      padding: 12px;
      background: #FAF9F6;
    }
    .card h3 {
      margin: 0 0 8px;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #8A6B2F;
    }
    .section { margin-bottom: 16px; page-break-inside: avoid; }
    .section h2 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #141414;
      border-left: 3px solid #B8964A;
      padding-left: 8px;
      margin: 0 0 10px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    th, td { border-bottom: 1px solid #E8E5DF; padding: 7px 8px; text-align: left; vertical-align: top; }
    th { background: #F4EFE2; color: #141414; font-weight: 700; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .muted { color: #626262; font-size: 9.5px; }
    .total-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #80611F;
      color: #ffffff;
      border-radius: 8px;
      padding: 14px 16px;
      margin-top: 10px;
    }
    .total-box .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #DFD2B2; }
    .total-box .val { font-size: 20px; font-weight: 800; color: #F4EFE2; }
    ul { margin: 0; padding-left: 16px; }
    li { margin-bottom: 4px; }
    .badge {
      display: inline-block;
      background: #F4EFE2;
      color: #8A6B2F;
      border: 1px solid #DFD2B2;
      border-radius: 999px;
      padding: 1px 6px;
      font-size: 9px;
      font-weight: 600;
    }
    .footer {
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1px solid #E8E5DF;
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      color: #626262;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SMKON <span>ENGINEERING</span></div>
      <div class="subtitle">Proposta Comercial de Engenharia de Software</div>
    </div>
    <div class="meta">
      <div><strong>Protocolo:</strong> ${escapeHtml(protocol)}</div>
      <div><strong>Emissão:</strong> ${escapeHtml(formatDateBR(createdAt))}</div>
      <div><strong>Validade:</strong> ${escapeHtml(formatDateBR(validUntil))} (${result.validityDays} dias)</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="card">
      <h3>Dados do Cliente</h3>
      <div><strong>${escapeHtml(client.name)}</strong></div>
      ${client.company ? `<div>Empresa: ${escapeHtml(client.company)}</div>` : ""}
      ${client.email ? `<div>E-mail: ${escapeHtml(client.email)}</div>` : ""}
      ${client.phone ? `<div>Telefone/WhatsApp: ${escapeHtml(client.phone)}</div>` : ""}
    </div>
    <div class="card">
      <h3>Identificação do Projeto</h3>
      <div><strong>${escapeHtml(client.projectName || result.solutionName)}</strong></div>
      <div>Solução: ${escapeHtml(result.solutionName)} (${escapeHtml(result.categoryName)})</div>
      <div>Complexidade: ${escapeHtml(result.complexity.toUpperCase())} · Prazo: ${result.estimatedDays} dias úteis</div>
      <div>Stack sugerida: ${escapeHtml(result.recommendedStack.join(" · "))}</div>
    </div>
  </div>

  ${
    client.objectives || client.description
      ? `<div class="section">
          <h2>Objetivo e Escopo Contratado</h2>
          ${client.objectives ? `<p><strong>Objetivo:</strong> ${escapeHtml(client.objectives)}</p>` : ""}
          ${client.description ? `<p><strong>Descrição:</strong> ${escapeHtml(client.description)}</p>` : ""}
        </div>`
      : ""
  }

  <div class="section">
    <h2>Composição do Investimento (10 Pilares)</h2>
    <table>
      <thead>
        <tr>
          <th>Componente de Engenharia</th>
          <th class="num">Valor</th>
        </tr>
      </thead>
      <tbody>${breakdownRows}</tbody>
    </table>
    <div class="total-box">
      <div>
        <div class="label">Investimento Total Estimado</div>
        <div class="muted" style="color:#DFD2B2;">Faixa de referência: ${formatProposalBRL(result.minEstimateCents)} – ${formatProposalBRL(result.maxEstimateCents)}</div>
      </div>
      <div class="val">${formatProposalBRL(result.totalInvestmentCents)}</div>
    </div>
    ${
      result.monthlyRecurringCents > 0
        ? `<p class="muted" style="margin-top:6px;"><strong>Custos recorrentes opcionais (SMKON):</strong> ${formatProposalBRL(result.monthlyRecurringCents)}/mês (manutenção evolutiva e/ou suporte dedicado).</p>`
        : ""
    }
  </div>

  <div class="section">
    <h2>Cronograma e Investimento por Etapa</h2>
    <table>
      <thead>
        <tr>
          <th>Etapa</th>
          <th>Entregável Principal</th>
          <th class="num">Prazo</th>
          <th class="num">Parcela</th>
        </tr>
      </thead>
      <tbody>${stageRows}</tbody>
    </table>
  </div>

  <div class="section">
    <h2>Módulos Funcionais</h2>
    ${modulesHtml ? `<ul>${modulesHtml}</ul>` : `<p class="muted">Escopo focado nos recursos nativos da solução selecionada.</p>`}
  </div>

  <div class="section">
    <h2>Integrações e Serviços Externos</h2>
    <table>
      <thead>
        <tr>
          <th>Serviço</th>
          <th>Tipo</th>
          <th class="num">Desenvolvimento</th>
          <th>Custo Recorrente de Terceiros (pago direto ao provedor)</th>
        </tr>
      </thead>
      <tbody>${integrationsRows}</tbody>
    </table>
  </div>

  <div class="section">
    <h2>Condições Comerciais, Garantia e Suporte</h2>
    <p><strong>Condições comerciais:</strong> ${escapeHtml(result.commercialTerms)}</p>
    <p><strong>Garantia e suporte:</strong> ${escapeHtml(result.warrantyAndSupportTerms)}</p>
    ${client.notes ? `<p><strong>Observações adicionais:</strong> ${escapeHtml(client.notes)}</p>` : ""}
  </div>

  <div class="footer">
    <div>SMKON Engineering · Proposta gerada pelo Configurador Inteligente</div>
    <div>Protocolo ${escapeHtml(protocol)}</div>
  </div>
</body>
</html>`;

  const win = window.open("", "_blank", "width=960,height=780");
  if (!win) {
    window.print();
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 260);
}

export function ProposalPreviewCard({ proposal }: { proposal: StoredQuoteProposal }) {
  const { client, result, protocol, createdAt, validUntil } = proposal;
  return (
    <div className="orc-proposal-doc">
      <div className="orc-proposal-head">
        <div>
          <span className="orc-kicker">PROPOSTA COMERCIAL · {protocol}</span>
          <h3 className="orc-proposal-title">{client.projectName || result.solutionName}</h3>
          <p className="orc-muted">
            {result.solutionName} ({result.categoryName}) · Cliente: <strong>{client.name}</strong>
            {client.company ? ` · ${client.company}` : ""}
          </p>
        </div>
        <div className="orc-proposal-dates">
          <div>Emissão: <strong>{formatDateBR(createdAt)}</strong></div>
          <div>Validade: <strong>{formatDateBR(validUntil)}</strong> ({result.validityDays} dias)</div>
        </div>
      </div>

      <div className="orc-proposal-totals">
        <div>
          <span className="orc-muted">Investimento estimado</span>
          <strong className="orc-big-price">{formatProposalBRL(result.totalInvestmentCents)}</strong>
          <span className="orc-muted">
            Faixa: {formatProposalBRL(result.minEstimateCents)} – {formatProposalBRL(result.maxEstimateCents)}
          </span>
        </div>
        <div>
          <span className="orc-muted">Prazo estimado</span>
          <strong className="orc-mid-price">{result.estimatedDays} dias úteis</strong>
          {result.monthlyRecurringCents > 0 && (
            <span className="orc-muted">Recorrência opcional: {formatProposalBRL(result.monthlyRecurringCents)}/mês</span>
          )}
        </div>
      </div>

      <div className="orc-table-wrap">
        <table className="orc-table">
          <thead>
            <tr>
              <th>Pilar de Engenharia</th>
              <th style={{ textAlign: "right" }}>Investimento</th>
            </tr>
          </thead>
          <tbody>
            {result.breakdown.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.label}</strong>
                  {row.note && <div className="orc-muted">{row.note}</div>}
                </td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {row.recurring ? `${formatProposalBRL(row.amountCents)}/mês` : formatProposalBRL(row.amountCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="orc-stages-grid">
        {result.stages.map((st) => (
          <div key={st.step} className="orc-stage-card">
            <span className="orc-stage-step">Etapa {st.step} · {st.days}d</span>
            <strong>{st.name}</strong>
            <p className="orc-muted">{st.deliverable}</p>
            <div className="orc-stage-val">{formatProposalBRL(st.investmentCents)}</div>
          </div>
        ))}
      </div>

      {result.integrations.length > 0 && (
        <div className="orc-proposal-block">
          <h4>Integrações e Custos de Terceiros</h4>
          <ul className="orc-list">
            {result.integrations.map((integ) => (
              <li key={integ.id}>
                <strong>{integ.name}</strong> ({integ.implementationType}) — Dev: {formatProposalBRL(integ.devCostCents)} ·{" "}
                <span className="orc-muted">Terceiros: {integ.externalRecurringHint}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="orc-proposal-block">
        <h4>Condições Comerciais e Garantia</h4>
        <p className="orc-muted">{result.commercialTerms}</p>
        <p className="orc-muted">{result.warrantyAndSupportTerms}</p>
      </div>
    </div>
  );
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  createVerifiedSupportCookieValue,
  generateSupportProtocol,
  hasValidSupportAccessCookie,
  safeSupportProtocol,
} from "../../src/lib/support/protocol.ts";
import { canTransitionTicketStatus } from "../../src/lib/support/state-machine.ts";
import {
  addBusinessHours,
  computeTicketSlaDeadlines,
  DEFAULT_BUSINESS_HOURS,
  describeSupportAvailability,
  evaluateTicketSla,
} from "../../src/lib/support/sla-engine.ts";
import { selectBestAgentForTicket } from "../../src/lib/support/distribution.ts";
import { renderCannedTemplate } from "../../src/lib/support/templates.ts";
import { sanitizeDiagnosticPayload } from "../../src/lib/support/diagnostics.ts";
import { findSimilarTickets, suggestTicketTriage, summarizeTicketConversation } from "../../src/lib/support/ai-copilots.ts";
import { sha256Hex } from "../../src/lib/security/store-security.ts";

test("OS-01 Protocolo e Cookie HMAC: gera formato único e isola clientes", () => {
  const proto = generateSupportProtocol(new Date("2026-12-19T14:00:00Z"));
  assert.match(proto, /^SMK-SUP-20261219-[A-Z0-9]{6}$/);
  assert.equal(safeSupportProtocol(proto.toLowerCase()), proto);
  assert.equal(safeSupportProtocol("../etc/passwd"), null);

  const rawTok = "b".repeat(48);
  const hash = sha256Hex(rawTok);
  assert.equal(hasValidSupportAccessCookie({ protocol: proto, accessTokenHash: hash, cookieValue: rawTok }), true);

  const hmac = createVerifiedSupportCookieValue(proto, "cliente@smkon.com.br");
  assert.equal(
    hasValidSupportAccessCookie({ protocol: proto, customerEmail: "cliente@smkon.com.br", cookieValue: hmac }),
    true,
  );
  assert.equal(
    hasValidSupportAccessCookie({ protocol: proto, customerEmail: "outro@smkon.com.br", cookieValue: hmac }),
    false,
  );
});

test("OS-01 Máquina de Estados: cliente só reabre dentro do prazo e não fecha nem muda prioridade", () => {
  const within = canTransitionTicketStatus("resolved", "awaiting_agent", "customer", {
    resolvedAt: "2026-12-18T12:00:00Z",
    reopenWindowDays: 7,
    now: new Date("2026-12-19T12:00:00Z"),
  });
  assert.equal(within.ok, true);

  const expired = canTransitionTicketStatus("resolved", "awaiting_agent", "customer", {
    resolvedAt: "2026-12-01T12:00:00Z",
    reopenWindowDays: 7,
    now: new Date("2026-12-19T12:00:00Z"),
  });
  assert.equal(expired.ok, false);

  const forbidden = canTransitionTicketStatus("open", "closed", "customer");
  assert.equal(forbidden.ok, false);
});

test("OS-01 Motor de SLA Comercial: pula fins de semana e feriados, pausa em awaiting_customer", () => {
  // Sexta-feira 18/12/2026 às 17:00 BRT (= 20:00 UTC), + 2h úteis → Segunda 21/12/2026 às 10:00 BRT (= 13:00 UTC)
  const friday17Brt = new Date("2026-12-18T20:00:00.000Z");
  const due = addBusinessHours(friday17Brt, 2, DEFAULT_BUSINESS_HOURS);
  assert.equal(due.toISOString(), "2026-12-21T13:00:00.000Z");

  // Com feriado na segunda 21/12, pula para terça 22/12 às 10:00 BRT
  const dueHoliday = addBusinessHours(friday17Brt, 2, {
    ...DEFAULT_BUSINESS_HOURS,
    holidays: ["2026-12-21"],
  });
  assert.equal(dueHoliday.toISOString(), "2026-12-22T13:00:00.000Z");

  const deadlines = computeTicketSlaDeadlines(friday17Brt, DEFAULT_BUSINESS_HOURS);
  assert.equal(
    evaluateTicketSla({
      status: "awaiting_customer",
      firstResponseDueAt: deadlines.firstResponseDueAt,
      resolutionDueAt: deadlines.resolutionDueAt,
      firstHumanResponseAt: null,
      now: new Date("2027-01-01T00:00:00Z"),
    }),
    "paused",
  );

  const offHours = describeSupportAvailability({
    onlineAgentCount: 0,
    now: new Date("2026-12-19T15:00:00Z"), // Sábado
  });
  assert.equal(offHours.humanAvailable, false);
  assert.match(offHours.headline, /Fora do horário comercial/);
});

test("OS-01 Distribuição Inteligente: prioriza especialidade e menor carga entre atendentes online", () => {
  const best = selectBestAgentForTicket(
    [
      {
        userId: "a1",
        displayName: "Ana",
        availabilityStatus: "online",
        isActive: true,
        departmentSlugs: ["geral"],
        specialties: ["pedidos"],
        maxConcurrentTickets: 10,
        activeTicketCount: 8,
      },
      {
        userId: "a2",
        displayName: "Bruno",
        availabilityStatus: "online",
        isActive: true,
        departmentSlugs: ["pagamentos"],
        specialties: ["pagamentos"],
        maxConcurrentTickets: 10,
        activeTicketCount: 2,
      },
      {
        userId: "a3",
        displayName: "Carlos",
        availabilityStatus: "offline",
        isActive: true,
        departmentSlugs: ["pagamentos"],
        specialties: ["pagamentos"],
        maxConcurrentTickets: 10,
        activeTicketCount: 0,
      },
    ],
    { departmentSlug: "pagamentos", categorySlug: "pagamentos" },
  );
  assert.equal(best?.userId, "a2");
});

test("OS-01 Templates, Diagnóstico Sanitizado e IA Assistiva (triagem + duplicidade + resumo)", () => {
  const rendered = renderCannedTemplate("Olá {{cliente_nome}}, protocolo {{protocolo}} do pedido {{pedido_codigo}}.", {
    cliente_nome: "João",
    protocolo: "SMK-SUP-20261219-ABC123",
    pedido_codigo: "SMK-999111",
  });
  assert.equal(rendered, "Olá João, protocolo SMK-SUP-20261219-ABC123 do pedido SMK-999111.");

  const diag = sanitizeDiagnosticPayload({
    pagePath: "/loja/checkout?token=secret123",
    action: "submit Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig CPF 123.456.789-00",
    errorCode: "500",
  });
  assert.equal(diag?.pagePath, "/loja/checkout");
  assert.ok(!diag?.action?.includes("eyJ"), "JWT deve ser redigido");
  assert.ok(!diag?.action?.includes("123.456.789-00"), "CPF deve ser redigido");

  const triage = suggestTicketTriage({
    subject: "Cobrado duas vezes no PIX",
    description: "Fiz o pagamento PIX e apareceu cobrança duplicada urgente",
  });
  assert.equal(triage.suggestedCategory, "pagamentos");
  assert.equal(triage.suggestedPriority, "urgent");

  const similar = findSimilarTickets(
    { subject: "Erro no pagamento PIX", description: "PIX não confirmou", customerEmail: "a@b.com" },
    [
      { id: "1", protocol: "SMK-SUP-1", subject: "Erro no pagamento PIX hoje", customer_email: "a@b.com" },
      { id: "2", protocol: "SMK-SUP-2", subject: "Cor da camiseta tamanho M", customer_email: "x@y.com" },
    ],
  );
  assert.equal(similar.length, 1);
  assert.equal(similar[0].id, "1");

  const summary = summarizeTicketConversation({
    protocol: "SMK-SUP-1",
    subject: "Teste",
    status: "open",
    messages: [
      { sender_type: "customer", body: "Preciso de ajuda", is_internal_note: false },
      { sender_type: "agent", body: "Nota secreta", is_internal_note: true },
    ],
  });
  assert.ok(!summary.includes("Nota secreta"), "Resumo não deve vazar nota interna");
});

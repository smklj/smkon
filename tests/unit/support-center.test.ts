import assert from "node:assert/strict";
import test from "node:test";
import { addBusinessMinutes, evaluateTicketSla, isWithinBusinessHours } from "../../src/lib/support/sla.ts";
import { evaluateEscalationRecommendation, selectBestAgent, type RoutingCandidate } from "../../src/lib/support/routing.ts";
import {
  analyzeTicketTriage,
  detectIncidentSuggestion,
  findPotentialDuplicates,
  renderSupportTemplate,
  sanitizeDiagnostics,
} from "../../src/lib/support/triage.ts";
import {
  generateTicketProtocol,
  validateAdminTicketPatch,
  validateAttachmentUpload,
  validateCreateCustomerTicket,
  validateCsatPayload,
} from "../../src/lib/support/validation.ts";
import { createSupportAccessToken, verifySupportAccessToken } from "../../src/lib/support/access-token.ts";

test("expediente: reconhece horário comercial, fim de semana e feriados em Brasília", () => {
  // Segunda-feira 10:00 BRT = 13:00 UTC
  const mondayMorning = new Date("2026-12-21T13:00:00Z");
  assert.equal(isWithinBusinessHours(mondayMorning), true);

  // Segunda-feira 20:00 BRT = 23:00 UTC (fora do expediente)
  const mondayNight = new Date("2026-12-21T23:00:00Z");
  assert.equal(isWithinBusinessHours(mondayNight), false);

  // Domingo 11:00 BRT = 14:00 UTC
  const sunday = new Date("2026-12-20T14:00:00Z");
  assert.equal(isWithinBusinessHours(sunday), false);

  // Feriado cadastrado em dia útil
  assert.equal(
    isWithinBusinessHours(mondayMorning, {
      holidays: [{ date: "2026-12-21", label: "Feriado teste" }],
    }),
    false,
  );
});

test("SLA: soma minutos úteis pulando noite e fim de semana", () => {
  // Sexta-feira 17:00 BRT (20:00 UTC) + 120 min úteis -> Segunda 10:00 BRT (13:00 UTC)
  const friday17 = new Date("2026-12-18T20:00:00Z");
  const due = addBusinessMinutes(friday17, 120, { timezone: "America/Sao_Paulo" });
  assert.equal(due.toISOString(), "2026-12-21T13:00:00.000Z");
});

test("SLA: classifica no prazo, em risco, vencido e pausado aguardando cliente", () => {
  const created = "2026-12-18T12:00:00Z";
  const due = "2026-12-18T16:00:00Z";

  const onTrack = evaluateTicketSla(
    {
      status: "in_progress",
      created_at: created,
      first_response_due_at: due,
      first_responded_at: null,
      resolution_due_at: "2026-12-19T16:00:00Z",
      resolved_at: null,
    },
    new Date("2026-12-18T13:00:00Z"),
  );
  assert.equal(onTrack.firstResponse, "on_track");
  assert.equal(onTrack.isOverdue, false);

  const breached = evaluateTicketSla(
    {
      status: "waiting_support",
      created_at: created,
      first_response_due_at: due,
      first_responded_at: null,
      resolution_due_at: due,
      resolved_at: null,
    },
    new Date("2026-12-18T17:00:00Z"),
  );
  assert.equal(breached.firstResponse, "breached");
  assert.equal(breached.isOverdue, true);

  const paused = evaluateTicketSla(
    {
      status: "waiting_customer",
      created_at: created,
      first_response_due_at: due,
      first_responded_at: "2026-12-18T13:00:00Z",
      resolution_due_at: due,
      resolved_at: null,
    },
    new Date("2026-12-18T17:00:00Z"),
  );
  assert.equal(paused.firstResponse, "met");
  assert.equal(paused.resolution, "paused");
  assert.equal(paused.isOverdue, false);
});

test("distribuição inteligente: respeita disponibilidade, limite, fila, especialidade e carga", () => {
  const agents: RoutingCandidate[] = [
    {
      organization_id: "org-1",
      user_id: "agent-busy",
      display_name: "Lotado",
      is_active: true,
      is_available: true,
      is_supervisor: false,
      max_concurrent_tickets: 5,
      specialties: ["pagamentos"],
      queue_ids: ["q-pedidos"],
      active_ticket_count: 5,
    },
    {
      organization_id: "org-1",
      user_id: "agent-off",
      display_name: "Indisponível",
      is_active: true,
      is_available: false,
      is_supervisor: false,
      max_concurrent_tickets: 10,
      specialties: ["pagamentos"],
      queue_ids: ["q-pedidos"],
      active_ticket_count: 0,
    },
    {
      organization_id: "org-1",
      user_id: "agent-general",
      display_name: "Geral",
      is_active: true,
      is_available: true,
      is_supervisor: false,
      max_concurrent_tickets: 10,
      specialties: ["outros"],
      queue_ids: ["q-geral"],
      active_ticket_count: 1,
    },
    {
      organization_id: "org-1",
      user_id: "agent-specialist",
      display_name: "Especialista",
      is_active: true,
      is_available: true,
      is_supervisor: false,
      max_concurrent_tickets: 10,
      specialties: ["pagamentos"],
      queue_ids: ["q-pedidos"],
      active_ticket_count: 2,
    },
  ];

  const decision = selectBestAgent(agents, {
    queueId: "q-pedidos",
    categorySlug: "pagamentos",
    priority: "high",
  });
  assert.equal(decision.assignedTo, "agent-specialist");
  assert.ok(decision.reason.includes("queue_match"));
  assert.ok(decision.reason.includes("specialty_match"));
});

test("escalonamento: recomenda supervisor por atraso e admin por urgente atrasado ou reincidência", () => {
  const lvl1 = evaluateEscalationRecommendation({
    priority: "normal",
    escalated_level: 0,
    reopened_count: 0,
    isOverdue: true,
    unassignedMinutes: 10,
  });
  assert.equal(lvl1.shouldEscalate, true);
  assert.equal(lvl1.targetLevel, 1);

  const lvl2 = evaluateEscalationRecommendation({
    priority: "urgent",
    escalated_level: 0,
    reopened_count: 0,
    isOverdue: true,
    unassignedMinutes: 90,
  });
  assert.equal(lvl2.shouldEscalate, true);
  assert.equal(lvl2.targetLevel, 2);
});

test("triagem assistiva, duplicidades, incidente, templates e sanitização de diagnóstico", () => {
  const triage = analyzeTicketTriage("Cobrado duas vezes no PIX", "Meu pagamento foi duplicado no checkout.");
  assert.equal(triage.suggestedCategorySlug, "pagamentos");
  assert.equal(triage.suggestedPriority, "urgent");

  const dupes = findPotentialDuplicates(
    { customer_email: "maria@teste.com", order_code: "SMK-261219-1234", subject: "Atraso no pedido" },
    [
      {
        id: "t1",
        protocol: "SUP-261219-AAA111",
        customer_email: "maria@teste.com",
        order_code: "SMK-261219-1234",
        subject: "Cadê meu pedido?",
        status: "open",
      },
    ],
  );
  assert.equal(dupes.length, 1);

  const now = new Date("2026-12-19T15:00:00Z");
  const inc = detectIncidentSuggestion(
    [
      { customer_email: "a@x.com", category_slug: "pagamentos", created_at: "2026-12-19T14:10:00Z", incident_id: null },
      { customer_email: "b@x.com", category_slug: "pagamentos", created_at: "2026-12-19T14:20:00Z", incident_id: null },
      { customer_email: "c@x.com", category_slug: "pagamentos", created_at: "2026-12-19T14:30:00Z", incident_id: null },
    ],
    now,
  );
  assert.equal(inc.suggested, true);
  assert.equal(inc.categorySlug, "pagamentos");

  const rendered = renderSupportTemplate("Olá, {{cliente}}! Protocolo {{protocolo}} do pedido {{pedido}}.", {
    cliente: "João",
    protocolo: "SUP-261219-ABCDEF",
    pedido: "SMK-261219-9999",
  });
  assert.equal(rendered, "Olá, João! Protocolo SUP-261219-ABCDEF do pedido SMK-261219-9999.");

  const diag = sanitizeDiagnostics({
    page_url: "/loja/checkout",
    browser: "Chrome 131",
    error_code: "token=secret123",
    password: "nao-pode-entrar",
  });
  assert.equal(diag.page_url, "/loja/checkout");
  assert.equal(diag.browser, "Chrome 131");
  assert.equal(diag.error_code, undefined);
  assert.equal((diag as Record<string, unknown>).password, undefined);
});

test("validação: cliente não define prioridade, PATCH recusa campo extra, anexo valida magic bytes", () => {
  const created = validateCreateCustomerTicket({
    customer_name: "Ana Silva",
    customer_email: "ANA@EXEMPLO.COM",
    category_slug: "pedidos",
    order_code: "SMK-261219-1234",
    subject: "Dúvida no pedido",
    description: "Gostaria de confirmar a previsão de entrega do meu pedido.",
    priority: "urgent", // ignorado: cliente nunca define prioridade
  });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.value.customer_email, "ana@exemplo.com");
    assert.equal("priority" in created.value, false);
  }

  const badPatch = validateAdminTicketPatch({ status: "resolved", organization_id: "hack" });
  assert.equal(badPatch.ok, false);

  const csatOk = validateCsatPayload({ rating: 5, resolved_confirmed: true, comment: "Ótimo!" });
  assert.equal(csatOk.ok, true);
  const csatBad = validateCsatPayload({ rating: 6, resolved_confirmed: true });
  assert.equal(csatBad.ok, false);

  // PNG válido (magic bytes reais)
  const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(validateAttachmentUpload("print.png", "image/png", validPng).ok, true);

  // Spoofing: texto disfarçado de PNG deve ser bloqueado
  const fakePng = new Uint8Array(Buffer.from("<script>alert(1)</script>"));
  assert.equal(validateAttachmentUpload("evil.png", "image/png", fakePng).ok, false);

  const protocol = generateTicketProtocol(new Date("2026-12-19T12:00:00Z"), "a1b2c3");
  assert.match(protocol, /^SUP-261219-[A-Z0-9]{6}$/);
});

test("isolamento de cliente: token HMAC do cliente A não valida para cliente B", () => {
  const tokenA = createSupportAccessToken("SUP-261219-AAA111", "cliente-a@teste.com");
  assert.equal(verifySupportAccessToken(tokenA, "SUP-261219-AAA111", "cliente-a@teste.com"), true);
  assert.equal(verifySupportAccessToken(tokenA, "SUP-261219-AAA111", "cliente-b@teste.com"), false);
  assert.equal(verifySupportAccessToken(tokenA, "SUP-261219-BBB222", "cliente-a@teste.com"), false);
});


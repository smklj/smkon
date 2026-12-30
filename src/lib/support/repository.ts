/**
 * Repositório da Central de Atendimento Profissional SMKON (OS 01).
 *
 * - Operações administrativas usam o cliente de sessão (`ctx.supabase`) com RLS ativa.
 * - Operações públicas do cliente usam o service client estritamente filtrado por `organization_id`
 *   e isolamento por `customer_email` + cookie HMAC.
 * - Notificações por e-mail reutilizam `sendStoreEmail` (Resend) e falhas nunca invalidam tickets.
 */
import { randomBytes } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { sendStoreEmail } from "@/lib/store/email";
import { log } from "@/lib/observability/log";
import { addBusinessMinutes, evaluateTicketSla, isWithinBusinessHours } from "./sla";
import { selectBestAgent, type RoutingCandidate } from "./routing";
import { analyzeTicketTriage } from "./triage";
import { generateTicketProtocol, type CreateCustomerTicketInput } from "./validation";
import {
  DEFAULT_BUSINESS_HOURS,
  DEFAULT_OUT_OF_HOURS_MESSAGE,
  DEFAULT_SUPPORT_CATEGORIES,
  TICKET_STATUS_LABEL,
  type BusinessHoursMap,
  type HolidayEntry,
  type SupportAttachment,
  type SupportChannel,
  type SupportDashboardMetrics,
  type SupportEvent,
  type SupportInternalNote,
  type SupportMessage,
  type SupportSettings,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnySupabase = any;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function resolveStoreOrganizationId(supabase: AnySupabase): Promise<string | null> {
  const pinned = (process.env.STORE_ORGANIZATION_ID || process.env.STORE_DEFAULT_ORGANIZATION_ID || "").trim();
  if (pinned) return pinned;

  const { data: settingsRow } = await supabase
    .from("store_settings")
    .select("organization_id")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (settingsRow?.organization_id) return String(settingsRow.organization_id);

  const { data: orgRow } = await supabase
    .from("organizations")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return orgRow?.id ? String(orgRow.id) : null;
}

export async function ensureSupportBootstrap(supabase: AnySupabase, organizationId: string): Promise<void> {
  try {
    await supabase.rpc("support_bootstrap_defaults", { p_organization_id: organizationId });
  } catch (err) {
    log("warn", "support.bootstrap.failed", {
      organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function defaultSupportSettings(organizationId: string): SupportSettings {
  return {
    organization_id: organizationId,
    timezone: "America/Sao_Paulo",
    business_hours: DEFAULT_BUSINESS_HOURS,
    holidays: [],
    out_of_hours_message: DEFAULT_OUT_OF_HOURS_MESSAGE,
    auto_routing_enabled: true,
    first_response_target_business_days: 1,
    standard_response_estimate_business_days: 3,
    allow_customer_reopen_days: 7,
    retention_days: 365,
  };
}

export async function getSupportSettings(supabase: AnySupabase, organizationId: string): Promise<SupportSettings> {
  const { data, error } = await supabase
    .from("support_settings")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error || !data) return defaultSupportSettings(organizationId);

  return {
    organization_id: organizationId,
    timezone: String(data.timezone || "America/Sao_Paulo"),
    business_hours: (data.business_hours as BusinessHoursMap) || DEFAULT_BUSINESS_HOURS,
    holidays: Array.isArray(data.holidays) ? (data.holidays as HolidayEntry[]) : [],
    out_of_hours_message: String(data.out_of_hours_message || DEFAULT_OUT_OF_HOURS_MESSAGE),
    auto_routing_enabled: Boolean(data.auto_routing_enabled ?? true),
    first_response_target_business_days: Number(data.first_response_target_business_days || 1),
    standard_response_estimate_business_days: Number(data.standard_response_estimate_business_days || 3),
    allow_customer_reopen_days: Number(data.allow_customer_reopen_days ?? 7),
    retention_days: Number(data.retention_days ?? 365),
  };
}

export async function getPublicSupportMeta(organizationId?: string) {
  const service = createServiceClient();
  if (!service) {
    const fallbackOrg = organizationId || "default";
    const settings = defaultSupportSettings(fallbackOrg);
    const inHours = isWithinBusinessHours(new Date(), {
      timezone: settings.timezone,
      businessHours: settings.business_hours,
      holidays: settings.holidays,
    });
    return {
      organizationId: null as string | null,
      inBusinessHours: inHours,
      settings,
      categories: DEFAULT_SUPPORT_CATEGORIES.map((c) => ({
        slug: c.slug,
        name: c.name,
        requires_order_code: c.requiresOrderCode,
      })),
      articles: [] as Array<{ id: string; slug: string; category: string; title: string; summary: string; body: string }>,
    };
  }

  const orgId = organizationId || (await resolveStoreOrganizationId(service));
  if (!orgId) {
    const settings = defaultSupportSettings("default");
    return {
      organizationId: null as string | null,
      inBusinessHours: isWithinBusinessHours(new Date()),
      settings,
      categories: DEFAULT_SUPPORT_CATEGORIES.map((c) => ({
        slug: c.slug,
        name: c.name,
        requires_order_code: c.requiresOrderCode,
      })),
      articles: [],
    };
  }

  await ensureSupportBootstrap(service, orgId);
  const [settings, catRes, artRes] = await Promise.all([
    getSupportSettings(service, orgId),
    (service as AnySupabase)
      .from("support_categories")
      .select("slug,name,description,requires_order_code,sort_order")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    (service as AnySupabase)
      .from("support_articles")
      .select("id,slug,category,title,summary,body")
      .eq("organization_id", orgId)
      .eq("status", "published")
      .not("approved_by", "is", null)
      .order("helpful_count", { ascending: false })
      .limit(20),
  ]);

  const inBusinessHours = isWithinBusinessHours(new Date(), {
    timezone: settings.timezone,
    businessHours: settings.business_hours,
    holidays: settings.holidays,
  });

  const categories =
    Array.isArray(catRes.data) && catRes.data.length > 0
      ? catRes.data
      : DEFAULT_SUPPORT_CATEGORIES.map((c) => ({
          slug: c.slug,
          name: c.name,
          requires_order_code: c.requiresOrderCode,
        }));

  return {
    organizationId: orgId,
    inBusinessHours,
    settings,
    categories,
    articles: Array.isArray(artRes.data) ? artRes.data : [],
  };
}

export async function recordSupportEvent(
  supabase: AnySupabase,
  event: {
    organization_id: string;
    ticket_id: string;
    event_type: string;
    actor_type: "customer" | "agent" | "system";
    actor_id?: string | null;
    actor_name: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await supabase.from("support_ticket_events").insert({
    organization_id: event.organization_id,
    ticket_id: event.ticket_id,
    event_type: event.event_type,
    actor_type: event.actor_type,
    actor_id: event.actor_id ?? null,
    actor_name: event.actor_name.slice(0, 120),
    payload: event.payload ?? {},
  });
  if (error) {
    log("warn", "support.event.insert_failed", {
      ticketId: event.ticket_id,
      eventType: event.event_type,
      error: error.message,
    });
  }
}

/**
 * Envia notificação por e-mail (se configurado) e registra em `support_notifications`.
 * Uma falha no provedor de e-mail NUNCA lança exceção nem invalida o ticket.
 */
export async function dispatchSupportNotification(
  supabase: AnySupabase,
  params: {
    organization_id: string;
    ticket_id: string;
    recipient_type: "customer" | "agent";
    recipient_user_id?: string | null;
    recipient_address: string | null;
    event_type: string;
    subject: string;
    text: string;
    html: string;
    idempotency_key?: string;
  },
): Promise<{ status: "sent" | "failed" | "skipped" }> {
  try {
    let status: "sent" | "failed" | "skipped" = "skipped";
    let providerMessageId: string | null = null;
    let errorDetail: string | null = null;

    if (params.recipient_address) {
      const sendRes = await sendStoreEmail({
        to: params.recipient_address,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });

      if (sendRes.sent) {
        status = "sent";
        providerMessageId = sendRes.id;
      } else if (sendRes.reason === "not_configured") {
        status = "skipped";
        errorDetail = "email_not_configured";
      } else {
        status = "failed";
        errorDetail = sendRes.detail || sendRes.reason;
      }
    }

    await supabase.from("support_notifications").insert({
      organization_id: params.organization_id,
      ticket_id: params.ticket_id,
      recipient_type: params.recipient_type,
      recipient_user_id: params.recipient_user_id ?? null,
      recipient_address: params.recipient_address,
      channel: "email",
      event_type: params.event_type,
      subject: params.subject.slice(0, 200),
      status,
      provider_message_id: providerMessageId,
      error_detail: errorDetail,
      idempotency_key: params.idempotency_key ?? null,
    });

    if (status === "sent" || status === "failed") {
      await recordSupportEvent(supabase, {
        organization_id: params.organization_id,
        ticket_id: params.ticket_id,
        event_type: status === "sent" ? "notification_sent" : "notification_failed",
        actor_type: "system",
        actor_name: "Sistema de Notificações",
        payload: {
          recipient_type: params.recipient_type,
          event_type: params.event_type,
          status,
        },
      });
    }

    return { status };
  } catch (err) {
    log("warn", "support.notification.exception", {
      ticketId: params.ticket_id,
      error: err instanceof Error ? err.message : String(err),
    });
    return { status: "failed" };
  }
}

export async function createCustomerTicket(
  input: CreateCustomerTicketInput,
  customerUserId: string | null = null,
): Promise<{ ticket: SupportTicket; deduplicated: boolean; inBusinessHours: boolean }> {
  const service = createServiceClient();
  if (!service) {
    throw new Error("Serviço de banco de dados indisponível.");
  }
  const db = service as AnySupabase;

  const orgId = await resolveStoreOrganizationId(db);
  if (!orgId) {
    throw new Error("Workspace da loja não configurado.");
  }

  await ensureSupportBootstrap(db, orgId);

  // Idempotência: se mesma chave já criou ticket, devolve o existente sem duplicar
  if (input.idempotency_key) {
    const { data: existing } = await db
      .from("support_tickets")
      .select("*")
      .eq("organization_id", orgId)
      .eq("idempotency_key", input.idempotency_key)
      .maybeSingle();

    if (existing) {
      const settings = await getSupportSettings(db, orgId);
      return {
        ticket: existing as SupportTicket,
        deduplicated: true,
        inBusinessHours: isWithinBusinessHours(new Date(), {
          timezone: settings.timezone,
          businessHours: settings.business_hours,
          holidays: settings.holidays,
        }),
      };
    }
  }

  const [settings, catRes, agentsRes, openTicketsRes] = await Promise.all([
    getSupportSettings(db, orgId),
    db
      .from("support_categories")
      .select("*")
      .eq("organization_id", orgId)
      .eq("slug", input.category_slug)
      .maybeSingle(),
    db
      .from("support_agents")
      .select("*")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .eq("is_available", true),
    db
      .from("support_tickets")
      .select("assigned_to")
      .eq("organization_id", orgId)
      .not("status", "in", "(resolved,closed)")
      .not("assigned_to", "is", null),
  ]);

  const category = catRes.data;
  const triage = analyzeTicketTriage(input.subject, input.description);
  const priority: TicketPriority = (category?.default_priority as TicketPriority) || triage.suggestedPriority || "normal";
  const firstResponseMinutes = Number(category?.first_response_sla_minutes || 540);
  const resolutionMinutes = Number(category?.resolution_sla_minutes || 1620);

  const now = new Date();
  const slaOpts = {
    timezone: settings.timezone,
    businessHours: settings.business_hours,
    holidays: settings.holidays,
  };
  const firstResponseDue = addBusinessMinutes(now, firstResponseMinutes, slaOpts);
  const resolutionDue = addBusinessMinutes(now, resolutionMinutes, slaOpts);
  const inBusinessHours = isWithinBusinessHours(now, slaOpts);

  // Distribuição inteligente automática (somente se habilitada e houver atendente elegível)
  let assignedTo: string | null = null;
  let routingReason = "manual_queue";
  if (settings.auto_routing_enabled && Array.isArray(agentsRes.data) && agentsRes.data.length > 0) {
    const loadByAgent = new Map<string, number>();
    for (const row of openTicketsRes.data ?? []) {
      const id = String(row.assigned_to);
      loadByAgent.set(id, (loadByAgent.get(id) ?? 0) + 1);
    }
    const candidates: RoutingCandidate[] = agentsRes.data.map((a: Record<string, unknown>) => ({
      organization_id: orgId,
      user_id: String(a.user_id),
      display_name: String(a.display_name || "Atendente"),
      is_active: Boolean(a.is_active),
      is_available: Boolean(a.is_available),
      is_supervisor: Boolean(a.is_supervisor),
      max_concurrent_tickets: Number(a.max_concurrent_tickets || 15),
      specialties: Array.isArray(a.specialties) ? (a.specialties as string[]) : [],
      queue_ids: Array.isArray(a.queue_ids) ? (a.queue_ids as string[]) : [],
      active_ticket_count: loadByAgent.get(String(a.user_id)) ?? 0,
    }));
    const decision = selectBestAgent(candidates, {
      queueId: category?.default_queue_id ? String(category.default_queue_id) : null,
      categorySlug: input.category_slug,
      priority,
    });
    assignedTo = decision.assignedTo;
    routingReason = decision.reason;
  }

  const protocol = generateTicketProtocol(now, randomBytes(4).toString("hex"));

  const { data: ticket, error: insertError } = await db
    .from("support_tickets")
    .insert({
      organization_id: orgId,
      protocol,
      channel: input.channel,
      idempotency_key: input.idempotency_key,
      customer_user_id: customerUserId,
      customer_name: input.customer_name,
      customer_email: input.customer_email,
      customer_phone: input.customer_phone,
      order_code: input.order_code,
      category_id: category?.id ?? null,
      category_slug: input.category_slug,
      queue_id: category?.default_queue_id ?? null,
      assigned_to: assignedTo,
      subject: input.subject,
      description: input.description,
      status: assignedTo ? "waiting_support" : "open",
      priority,
      first_response_due_at: firstResponseDue.toISOString(),
      resolution_due_at: resolutionDue.toISOString(),
      diagnostics: input.diagnostics,
    })
    .select("*")
    .single();

  if (insertError || !ticket) {
    throw insertError ?? new Error("Não foi possível registrar o ticket.");
  }

  // Mensagem inicial do cliente no histórico da conversa
  await db.from("support_ticket_messages").insert({
    organization_id: orgId,
    ticket_id: ticket.id,
    sender_type: "customer",
    sender_user_id: customerUserId,
    sender_name: input.customer_name,
    channel: input.channel,
    body: input.description,
  });

  // Linha do tempo imutável
  await recordSupportEvent(db, {
    organization_id: orgId,
    ticket_id: ticket.id,
    event_type: "created",
    actor_type: "customer",
    actor_id: customerUserId,
    actor_name: input.customer_name,
    payload: {
      protocol,
      channel: input.channel,
      category_slug: input.category_slug,
      order_code: input.order_code,
      routing_reason: routingReason,
      assigned_to: assignedTo,
    },
  });

  // Notificação assíncrona segura por e-mail ao cliente
  await dispatchSupportNotification(db, {
    organization_id: orgId,
    ticket_id: ticket.id,
    recipient_type: "customer",
    recipient_address: input.customer_email,
    event_type: "ticket_created",
    subject: `[SMKON] Protocolo ${protocol} recebido — ${input.subject}`,
    text: `Olá, ${input.customer_name}!\n\nRecebemos sua solicitação sob o protocolo ${protocol}.\nAssunto: ${input.subject}\nStatus: ${TICKET_STATUS_LABEL[ticket.status as TicketStatus]}\n\nMeta de primeira resposta humana: até ${settings.first_response_target_business_days} dia(s) útil(is) (prazo estimado padrão: até ${settings.standard_response_estimate_business_days} dias úteis).\n\nVocê pode acompanhar e responder diretamente na Central de Suporte da loja informando seu protocolo e e-mail.`,
    html: `<p>Olá, <strong>${escapeHtml(input.customer_name)}</strong>!</p><p>Recebemos sua solicitação sob o protocolo <strong>${escapeHtml(protocol)}</strong>.</p><p><strong>Assunto:</strong> ${escapeHtml(input.subject)}</p><p>Meta de primeira resposta humana: até ${settings.first_response_target_business_days} dia(s) útil(is) (prazo estimado padrão: até ${settings.standard_response_estimate_business_days} dias úteis).</p><p>Acompanhe diretamente na Central de Suporte da SMKON informando o protocolo e seu e-mail.</p>`,
    idempotency_key: `created:${ticket.id}`,
  });

  return {
    ticket: ticket as SupportTicket,
    deduplicated: false,
    inBusinessHours,
  };
}

export async function signSupportAttachments(
  supabase: AnySupabase,
  attachments: SupportAttachment[],
): Promise<SupportAttachment[]> {
  if (attachments.length === 0) return [];
  const results = await Promise.all(
    attachments.map(async (att) => {
      try {
        const { data } = await supabase.storage
          .from("support-attachments")
          .createSignedUrl(att.storage_path, 300);
        return { ...att, signed_url: data?.signedUrl ?? null };
      } catch {
        return { ...att, signed_url: null };
      }
    }),
  );
  return results;
}

export async function computeDashboardMetrics(
  supabase: AnySupabase,
  organizationId: string,
  filters: {
    from?: string | null;
    to?: string | null;
    category?: string | null;
    channel?: SupportChannel | null;
    agentId?: string | null;
  } = {},
): Promise<SupportDashboardMetrics> {
  let query = supabase
    .from("support_tickets")
    .select(
      "id,status,priority,category_slug,channel,assigned_to,reopened_count,created_at,first_response_due_at,first_responded_at,resolution_due_at,resolved_at",
    )
    .eq("organization_id", organizationId);

  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  if (filters.category) query = query.eq("category_slug", filters.category);
  if (filters.channel) query = query.eq("channel", filters.channel);
  if (filters.agentId) query = query.eq("assigned_to", filters.agentId);

  const [ticketsRes, csatRes] = await Promise.all([
    query.limit(2000),
    supabase
      .from("support_satisfaction")
      .select("ticket_id,rating,resolved_confirmed,created_at")
      .eq("organization_id", organizationId)
      .limit(2000),
  ]);

  if (ticketsRes.error) throw ticketsRes.error;
  const tickets = (ticketsRes.data ?? []) as Array<{
    id: string;
    status: TicketStatus;
    priority: TicketPriority;
    category_slug: string;
    channel: SupportChannel;
    assigned_to: string | null;
    reopened_count: number;
    created_at: string;
    first_response_due_at: string | null;
    first_responded_at: string | null;
    resolution_due_at: string | null;
    resolved_at: string | null;
  }>;

  const now = new Date();
  const counts: Record<TicketStatus, number> = {
    open: 0,
    waiting_support: 0,
    in_analysis: 0,
    waiting_customer: 0,
    in_progress: 0,
    resolved: 0,
    closed: 0,
  };

  let overdue = 0;
  let urgent = 0;
  let unassigned = 0;
  let reopened = 0;
  let firstRespSumMin = 0;
  let firstRespCount = 0;
  let resolutionSumMin = 0;
  let resolutionCount = 0;
  let slaChecked = 0;
  let slaCompliant = 0;

  const agentMap = new Map<string, { open_count: number; resolved_count: number }>();
  const catMap = new Map<string, number>();
  const chanMap = new Map<SupportChannel, number>();
  const ticketIdSet = new Set<string>();

  for (const t of tickets) {
    ticketIdSet.add(t.id);
    counts[t.status] = (counts[t.status] ?? 0) + 1;
    if (t.priority === "urgent" && t.status !== "resolved" && t.status !== "closed") urgent += 1;
    if (!t.assigned_to && t.status !== "resolved" && t.status !== "closed") unassigned += 1;
    if (t.reopened_count > 0) reopened += 1;

    const sla = evaluateTicketSla(t, now);
    if (sla.isOverdue) overdue += 1;

    if (t.first_responded_at) {
      const diffMin = Math.max(
        0,
        (new Date(t.first_responded_at).getTime() - new Date(t.created_at).getTime()) / 60_000,
      );
      firstRespSumMin += diffMin;
      firstRespCount += 1;
      if (t.first_response_due_at) {
        slaChecked += 1;
        if (sla.firstResponse === "met") slaCompliant += 1;
      }
    }

    if (t.resolved_at) {
      const diffMin = Math.max(
        0,
        (new Date(t.resolved_at).getTime() - new Date(t.created_at).getTime()) / 60_000,
      );
      resolutionSumMin += diffMin;
      resolutionCount += 1;
    }

    if (t.assigned_to) {
      const cur = agentMap.get(t.assigned_to) ?? { open_count: 0, resolved_count: 0 };
      if (t.status === "resolved" || t.status === "closed") cur.resolved_count += 1;
      else cur.open_count += 1;
      agentMap.set(t.assigned_to, cur);
    }

    catMap.set(t.category_slug, (catMap.get(t.category_slug) ?? 0) + 1);
    chanMap.set(t.channel, (chanMap.get(t.channel) ?? 0) + 1);
  }

  const csatRows = ((csatRes.data ?? []) as Array<{ ticket_id: string; rating: number; resolved_confirmed: boolean }>).filter(
    (c) => ticketIdSet.has(c.ticket_id),
  );
  const csatCount = csatRows.length;
  const avgCsat =
    csatCount > 0
      ? Number((csatRows.reduce((acc, r) => acc + Number(r.rating), 0) / csatCount).toFixed(2))
      : null;
  const csatResolvedPercent =
    csatCount > 0
      ? Math.round((csatRows.filter((r) => r.resolved_confirmed).length / csatCount) * 100)
      : null;

  return {
    total: tickets.length,
    open: counts.open,
    waiting_support: counts.waiting_support,
    in_analysis: counts.in_analysis,
    in_progress: counts.in_progress,
    waiting_customer: counts.waiting_customer,
    resolved: counts.resolved,
    closed: counts.closed,
    overdue,
    urgent,
    unassigned,
    reopened,
    avg_first_response_minutes: firstRespCount > 0 ? Math.round(firstRespSumMin / firstRespCount) : null,
    avg_resolution_minutes: resolutionCount > 0 ? Math.round(resolutionSumMin / resolutionCount) : null,
    sla_compliance_percent: slaChecked > 0 ? Math.round((slaCompliant / slaChecked) * 100) : null,
    avg_csat: avgCsat,
    csat_count: csatCount,
    csat_resolved_percent: csatResolvedPercent,
    by_agent: [...agentMap.entries()].map(([agent_id, stats]) => ({ agent_id, ...stats })),
    by_category: [...catMap.entries()]
      .map(([category_slug, count]) => ({ category_slug, count }))
      .sort((a, b) => b.count - a.count),
    by_channel: [...chanMap.entries()].map(([channel, count]) => ({ channel, count })),
  };
}

export type TicketDetailBundle = {
  ticket: SupportTicket;
  messages: SupportMessage[];
  internalNotes: SupportInternalNote[];
  attachments: SupportAttachment[];
  events: SupportEvent[];
  satisfaction: { rating: number; resolved_confirmed: boolean; comment: string | null; created_at: string } | null;
};


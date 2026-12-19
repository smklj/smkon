import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { describeSupportAvailability, DEFAULT_BUSINESS_HOURS, type BusinessHoursConfig } from "@/lib/support/sla-engine";
import { INITIAL_SUPPORT_CATEGORIES } from "@/lib/support/types";
import { log } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

async function resolveDefaultOrgId(supabase: NonNullable<ReturnType<typeof createServiceClient>>): Promise<string | null> {
  const { data } = await supabase
    .from("store_settings")
    .select("organization_id")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (data?.organization_id) return data.organization_id;

  const { data: org } = await supabase
    .from("organizations")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return org?.id ?? null;
}

/**
 * GET /api/store/support
 * Retorna disponibilidade real da equipe humana (horário comercial + atendentes online),
 * categorias oficiais, avisos de incidentes públicos ativos e artigos públicos da Base de Conhecimento.
 */
export async function GET(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`support-info:${clientIp}`, 60, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas consultas em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const q = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 120);
    const supabase = createServiceClient();
    const settings = await getStoreSettings();

    if (!supabase) {
      return NextResponse.json({
        availability: describeSupportAvailability({
          onlineAgentCount: 0,
          customHoursLabel: settings.support_hours_label,
        }),
        categories: INITIAL_SUPPORT_CATEGORIES,
        incidents: [],
        articles: [],
      });
    }

    const orgId = await resolveDefaultOrgId(supabase);
    if (!orgId) {
      return NextResponse.json({
        availability: describeSupportAvailability({
          onlineAgentCount: 0,
          customHoursLabel: settings.support_hours_label,
        }),
        categories: INITIAL_SUPPORT_CATEGORIES,
        incidents: [],
        articles: [],
      });
    }

    const [agentsRes, slaRes, incidentsRes, kbRes] = await Promise.all([
      supabase
        .from("support_agents")
        .select("id")
        .eq("organization_id", orgId)
        .eq("is_active", true)
        .eq("availability_status", "online"),
      supabase
        .from("support_sla_config")
        .select("*")
        .eq("organization_id", orgId)
        .maybeSingle(),
      supabase
        .from("support_incidents")
        .select("id, title, severity, status, public_notice, affected_category_slug, updated_at")
        .eq("organization_id", orgId)
        .eq("show_public_banner", true)
        .neq("status", "resolved")
        .order("created_at", { ascending: false })
        .limit(3),
      (() => {
        let kbQuery = supabase
          .from("support_kb_articles")
          .select("id, slug, title, category_slug, body, helpful_yes, helpful_no, updated_at")
          .eq("organization_id", orgId)
          .eq("visibility", "public")
          .eq("is_published", true);
        if (q) {
          const safe = q.replace(/[%_,()]/g, "");
          if (safe) kbQuery = kbQuery.or(`title.ilike.%${safe}%,body.ilike.%${safe}%`);
        }
        return kbQuery.order("helpful_yes", { ascending: false }).limit(12);
      })(),
    ]);

    const slaRow = slaRes.data;
    const cfg: BusinessHoursConfig = slaRow
      ? {
          businessDays: Array.isArray(slaRow.business_days) ? slaRow.business_days : DEFAULT_BUSINESS_HOURS.businessDays,
          startHour: Number(slaRow.start_hour ?? 9),
          endHour: Number(slaRow.end_hour ?? 18),
          utcOffsetMinutes: -180,
          holidays: Array.isArray(slaRow.holidays) ? slaRow.holidays.map(String) : [],
          firstResponseBusinessHours: Number(slaRow.first_response_business_hours ?? 9),
          resolutionBusinessHours: Number(slaRow.resolution_business_hours ?? 27),
        }
      : DEFAULT_BUSINESS_HOURS;

    const onlineAgentCount = agentsRes.error ? 0 : (agentsRes.data?.length ?? 0);
    const availability = describeSupportAvailability({
      onlineAgentCount,
      cfg,
      customHoursLabel: settings.support_hours_label,
    });

    return NextResponse.json({
      availability,
      categories: INITIAL_SUPPORT_CATEGORIES,
      incidents: incidentsRes.error ? [] : (incidentsRes.data ?? []),
      articles: kbRes.error ? [] : (kbRes.data ?? []),
    });
  } catch (err) {
    log("error", "store.support.info_failed", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json(
      { error: "Não foi possível carregar as informações da Central de Suporte.", code: "support_unavailable" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/store/support
 * Triagem inicial do chat da loja: busca artigos reais na Base de Conhecimento, informa
 * disponibilidade real da equipe humana e oferece encaminhamento direto para abertura de ticket.
 * Nunca simula atendente humano e nunca mascara erros com HTTP 200.
 */
export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`support-chat:${clientIp}`, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas mensagens em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 1000) : "";
    if (!message) {
      return NextResponse.json({ error: "Escreva sua dúvida ou solicitação.", code: "empty_message" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const settings = await getStoreSettings();
    let onlineAgentCount = 0;
    let matchedArticles: Array<{ id: string; slug: string; title: string; category_slug: string; excerpt: string }> = [];

    if (supabase) {
      const orgId = await resolveDefaultOrgId(supabase);
      if (orgId) {
        const [agentsRes, kbRes] = await Promise.all([
          supabase
            .from("support_agents")
            .select("id")
            .eq("organization_id", orgId)
            .eq("is_active", true)
            .eq("availability_status", "online"),
          (() => {
            const terms = message
              .replace(/[%_,()]/g, " ")
              .split(/\s+/)
              .filter((w) => w.length >= 4)
              .slice(0, 2);
            if (terms.length === 0) return Promise.resolve({ data: [], error: null });
            const filter = terms.map((t) => `title.ilike.%${t}%,body.ilike.%${t}%`).join(",");
            return supabase
              .from("support_kb_articles")
              .select("id, slug, title, category_slug, body")
              .eq("organization_id", orgId)
              .eq("visibility", "public")
              .eq("is_published", true)
              .or(filter)
              .limit(3);
          })(),
        ]);
        onlineAgentCount = agentsRes.error ? 0 : (agentsRes.data?.length ?? 0);
        if (!kbRes.error && Array.isArray(kbRes.data)) {
          matchedArticles = kbRes.data.map((a) => ({
            id: a.id,
            slug: a.slug,
            title: a.title,
            category_slug: a.category_slug,
            excerpt: a.body.slice(0, 200),
          }));
        }
      }
    }

    const availability = describeSupportAvailability({
      onlineAgentCount,
      customHoursLabel: settings.support_hours_label,
    });

    const reply =
      matchedArticles.length > 0
        ? `Encontrei ${matchedArticles.length} artigo(s) na nossa Base de Conhecimento que podem ajudar. ${availability.detail}`
        : `${availability.headline}. ${availability.detail} Para atendimento com protocolo e histórico salvo, abra um chamado abaixo.`;

    return NextResponse.json({
      reply,
      availability,
      articles: matchedArticles,
      canOpenTicket: true,
    });
  } catch (err) {
    log("error", "store.support.chat_failed", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json(
      { error: "Falha de comunicação com a Central de Suporte. Tente novamente.", code: "support_error" },
      { status: 500 },
    );
  }
}

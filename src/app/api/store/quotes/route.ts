import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { log } from "@/lib/observability/log";
import { getStoreSettings } from "@/lib/store/repository";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import {
  calculateEngineeringQuote,
  resolveCatalogWithConfig,
  type EngineeringQuoteInput,
  type PermissionDepth,
  type SecurityLevel,
  type SoftwareUrgency,
  type UserScale,
} from "@/lib/store/quote-engine";
import {
  generateProposalShareToken,
  getQuoteAdminConfig,
  getSharedQuoteProposal,
  saveQuoteProposal,
  type StoredQuoteProposal,
} from "@/lib/store/quote-repository";

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function sanitizeInput(raw: Record<string, unknown>): EngineeringQuoteInput {
  const urgencyRaw = String(raw.urgency || "standard");
  const urgency: SoftwareUrgency =
    urgencyRaw === "express" || urgencyRaw === "priority" ? urgencyRaw : "standard";
  const secRaw = String(raw.securityLevel || "standard");
  const securityLevel: SecurityLevel =
    secRaw === "enterprise" || secRaw === "enhanced" ? secRaw : "standard";
  const usersRaw = String(raw.expectedUsers || "up_to_500");
  const expectedUsers: UserScale =
    usersRaw === "enterprise" || usersRaw === "up_to_50k" || usersRaw === "up_to_5k"
      ? usersRaw
      : "up_to_500";
  const permRaw = String(raw.permissionLevels || "basic");
  const permissionLevels: PermissionDepth =
    permRaw === "none" || permRaw === "rbac" || permRaw === "multi_tenant" ? permRaw : "basic";
  const respRaw = String(raw.responsiveness || "responsive");
  const responsiveness =
    respRaw === "mobile_first" || respRaw === "desktop_only" ? respRaw : "responsive";

  return {
    solutionId: String(raw.solutionId || raw.projectType || "ecommerce_store").slice(0, 64),
    pagesOrScreens: Math.max(1, Math.min(200, Math.round(Number(raw.pagesOrScreens ?? raw.pagesOrEndpoints ?? 6)))),
    expectedUsers,
    needsAdminPanel: Boolean(raw.needsAdminPanel),
    permissionLevels,
    needsAutomations: Boolean(raw.needsAutomations),
    needsAi: Boolean(raw.needsAi),
    responsiveness,
    moduleIds: Array.isArray(raw.moduleIds)
      ? raw.moduleIds.map((x) => String(x)).slice(0, 60)
      : [],
    integrationIds: Array.isArray(raw.integrationIds)
      ? raw.integrationIds.map((x) => String(x)).slice(0, 40)
      : [],
    frontend: String(raw.frontend || "nextjs").slice(0, 40),
    backend: String(raw.backend || "nodejs").slice(0, 40),
    database: String(raw.database || "postgresql").slice(0, 40),
    infraIds: Array.isArray(raw.infraIds) ? raw.infraIds.map((x) => String(x)).slice(0, 15) : ["cloud", "cdn"],
    securityLevel,
    urgency,
    includeDeploy: raw.includeDeploy !== false,
    includeMaintenance: Boolean(raw.includeMaintenance),
    includeSupport: Boolean(raw.includeSupport),
    includeQa: raw.includeQa !== false,
  };
}

/**
 * GET /api/store/quotes
 * - Sem parâmetros: retorna o catálogo público ativo (sem margens ou multiplicadores internos).
 * - Com ?protocol=ORC-...&token=...: retorna a proposta compartilhada validada por HMAC.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const protocol = searchParams.get("protocol");
    const token = searchParams.get("token");

    if (protocol && token) {
      const ip = getClientIp(request);
      const rate = checkStoreRateLimit(`quotes-share:${ip}`, 20, 5 * 60 * 1000);
      if (!rate.allowed) {
        return NextResponse.json(
          { error: "Muitas consultas de proposta. Aguarde alguns instantes." },
          { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
        );
      }
      const proposal = await getSharedQuoteProposal(protocol, token);
      if (!proposal) {
        return NextResponse.json({ error: "Proposta não encontrada ou link inválido." }, { status: 404 });
      }
      return NextResponse.json({ proposal });
    }

    const config = await getQuoteAdminConfig();
    const catalog = resolveCatalogWithConfig(config);

    return NextResponse.json({
      categories: catalog.categories,
      moduleGroups: catalog.moduleGroups,
      integrationGroups: catalog.integrationGroups,
      solutions: catalog.solutions.filter((s) => s.active !== false),
      modules: catalog.modules.filter((m) => m.active !== false),
      integrations: catalog.integrations.filter((i) => i.active !== false),
      techOptions: catalog.techOptions,
      publicPolicy: {
        validityDays: config.proposalValidityDays,
        commercialTerms: config.commercialTerms,
        warrantyAndSupportTerms: config.warrantyAndSupportTerms,
      },
    });
  } catch {
    return NextResponse.json({ error: "Erro ao carregar catálogo do simulador." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`quotes:${clientIp}`, 12, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Limite temporário de simulações atingido. Tente novamente em alguns minutos." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const clientName = String(body.clientName || "").trim().slice(0, 120);
    const clientEmail = String(body.clientEmail || "").trim().slice(0, 140);
    const clientWhatsapp = String(body.clientWhatsapp || "").trim().slice(0, 40);
    const companyName = String(body.companyName || "").trim().slice(0, 120);
    const projectName = String(body.projectName || "").trim().slice(0, 140);
    const description = String(body.description || "").trim().slice(0, 2000);
    const objectives = String(body.objectives || "").trim().slice(0, 1000);
    const notes = String(body.notes || "").trim().slice(0, 1000);

    if (!clientName || (!clientWhatsapp && !clientEmail)) {
      return NextResponse.json(
        { error: "Informe seu nome e WhatsApp ou e-mail para gerar a proposta comercial." },
        { status: 400 },
      );
    }

    const input = sanitizeInput(body);
    const config = await getQuoteAdminConfig();
    const result = calculateEngineeringQuote(input, config);

    const protocol = `ORC-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const shareToken = generateProposalShareToken(protocol);
    const createdAt = new Date().toISOString();
    const validUntil = new Date(Date.now() + result.validityDays * 24 * 60 * 60 * 1000).toISOString();

    const proposal: StoredQuoteProposal = {
      protocol,
      shareToken,
      createdAt,
      validUntil,
      status: "emitted",
      client: {
        name: clientName,
        company: companyName,
        email: clientEmail,
        phone: clientWhatsapp,
        projectName: projectName || result.solutionName,
        description,
        objectives,
        notes,
      },
      input,
      result,
    };

    await saveQuoteProposal(proposal);
    const settings = await getStoreSettings();

    log("info", "store.software_quote.created", {
      protocol,
      solutionId: result.solutionId,
      totalInvestmentCents: result.totalInvestmentCents,
      estimatedDays: result.estimatedDays,
    });

    const summaryText = [
      `*PROPOSTA COMERCIAL SMKON ENGINEERING (${protocol})*`,
      `Projeto: ${proposal.client.projectName} (${result.solutionName})`,
      `Cliente: ${clientName}${companyName ? ` · ${companyName}` : ""}`,
      `Contato: ${clientWhatsapp || clientEmail}`,
      `Investimento estimado: ${formatBRL(result.totalInvestmentCents)} (faixa ${formatBRL(result.minEstimateCents)} – ${formatBRL(result.maxEstimateCents)})`,
      result.monthlyRecurringCents > 0 ? `Recorrência opcional (manutenção/suporte): ${formatBRL(result.monthlyRecurringCents)}/mês` : "",
      `Prazo estimado: ${result.estimatedDays} dias úteis`,
      `Módulos extras: ${result.billedModules.length} · Integrações: ${result.integrations.length}`,
      `Validade: ${result.validityDays} dias`,
    ]
      .filter(Boolean)
      .join("\n");

    const whatsappNumber = (settings.support_whatsapp || "").replace(/\D/g, "");
    const whatsappUrl = whatsappNumber
      ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(summaryText)}`
      : null;

    return NextResponse.json({
      protocol,
      shareToken,
      sharePath: `/loja/orcamentos?proposta=${encodeURIComponent(protocol)}&token=${encodeURIComponent(shareToken)}`,
      proposal,
      quote: result,
      whatsappUrl,
      summaryText,
    });
  } catch {
    return NextResponse.json({ error: "Erro ao processar orçamento." }, { status: 500 });
  }
}

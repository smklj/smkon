import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { toErrorResponse } from "@/lib/http/errors";
import { resolveCatalogWithConfig, type QuoteAdminConfig } from "@/lib/store/quote-engine";
import {
  getQuoteAdminConfig,
  listQuoteProposals,
  saveQuoteAdminConfig,
} from "@/lib/store/quote-repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requirePanelPermission("store.settings.write");
    if ("response" in ctx) return ctx.response;

    const [config, proposals] = await Promise.all([
      getQuoteAdminConfig(ctx.workspace.organizationId),
      listQuoteProposals(ctx.workspace.organizationId),
    ]);
    const catalog = resolveCatalogWithConfig(config);

    return NextResponse.json({ config, proposals, catalog });
  } catch (err) {
    return toErrorResponse("api.admin.store.quotes.get", err, "Falha ao carregar configurações de orçamento.");
  }
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_CENTS = 100_000_000_00; // R$ 100M
const SAFE_KEY_RE = /^[a-z0-9_-]{1,64}$/i;

function parseNumberMap(raw: unknown, max: number): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 200) return null;
  const out: Record<string, number> = {};
  for (const [key, val] of entries) {
    if (!SAFE_KEY_RE.test(key)) return null;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > max) return null;
    out[key] = Math.round(num);
  }
  return out;
}

function parseBoolMap(raw: unknown): Record<string, boolean> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 200) return null;
  const out: Record<string, boolean> = {};
  for (const [key, val] of entries) {
    if (!SAFE_KEY_RE.test(key) || typeof val !== "boolean") return null;
    out[key] = val;
  }
  return out;
}

function parseMultiplierMap<K extends string>(
  raw: unknown,
  allowedKeys: readonly K[],
): Record<K, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {} as Record<K, number>;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowedKeys.includes(key as K)) return null;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0.5 || num > 5) return null;
    out[key as K] = Number(num.toFixed(4));
  }
  return out;
}

function validateQuoteConfigPatch(raw: unknown): { ok: true; value: Partial<QuoteAdminConfig> } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Payload inválido." };
  }
  const obj = raw as Record<string, unknown>;
  const out: Partial<QuoteAdminConfig> = {};

  const numCentsFields: Array<keyof Pick<QuoteAdminConfig, "pageExtraCents" | "deployServiceCents" | "maintenanceMonthlyCents" | "supportMonthlyCents">> = [
    "pageExtraCents",
    "deployServiceCents",
    "maintenanceMonthlyCents",
    "supportMonthlyCents",
  ];
  for (const field of numCentsFields) {
    if (obj[field] !== undefined) {
      const n = Number(obj[field]);
      if (!Number.isFinite(n) || n < 0 || n > MAX_CENTS) {
        return { ok: false, error: `Valor inválido em ${field}.` };
      }
      out[field] = Math.round(n);
    }
  }

  const percentFields: Array<[keyof Pick<QuoteAdminConfig, "qaPercent" | "commercialMarginPercent" | "maxAuthorizedDiscountPercent">, number]> = [
    ["qaPercent", 100],
    ["commercialMarginPercent", 200],
    ["maxAuthorizedDiscountPercent", 60],
  ];
  for (const [field, max] of percentFields) {
    if (obj[field] !== undefined) {
      const n = Number(obj[field]);
      if (!Number.isFinite(n) || n < 0 || n > max) {
        return { ok: false, error: `Percentual inválido em ${field} (0 a ${max}%).` };
      }
      out[field] = Number(n.toFixed(2));
    }
  }

  if (obj.proposalValidityDays !== undefined) {
    const days = Number(obj.proposalValidityDays);
    if (!Number.isFinite(days) || days < 1 || days > 180) {
      return { ok: false, error: "Validade da proposta deve estar entre 1 e 180 dias." };
    }
    out.proposalValidityDays = Math.round(days);
  }

  if (obj.commercialTerms !== undefined) {
    if (typeof obj.commercialTerms !== "string" || obj.commercialTerms.length > 4000) {
      return { ok: false, error: "Condições comerciais inválidas (máx. 4.000 caracteres)." };
    }
    out.commercialTerms = obj.commercialTerms.trim();
  }

  if (obj.warrantyAndSupportTerms !== undefined) {
    if (typeof obj.warrantyAndSupportTerms !== "string" || obj.warrantyAndSupportTerms.length > 4000) {
      return { ok: false, error: "Termos de garantia inválidos (máx. 4.000 caracteres)." };
    }
    out.warrantyAndSupportTerms = obj.warrantyAndSupportTerms.trim();
  }

  if (obj.solutionPriceOverrides !== undefined) {
    const map = parseNumberMap(obj.solutionPriceOverrides, MAX_CENTS);
    if (!map) return { ok: false, error: "Preços de soluções inválidos." };
    out.solutionPriceOverrides = map;
  }
  if (obj.solutionActiveOverrides !== undefined) {
    const map = parseBoolMap(obj.solutionActiveOverrides);
    if (!map) return { ok: false, error: "Status de soluções inválido." };
    out.solutionActiveOverrides = map;
  }
  if (obj.modulePriceOverrides !== undefined) {
    const map = parseNumberMap(obj.modulePriceOverrides, MAX_CENTS);
    if (!map) return { ok: false, error: "Preços de módulos inválidos." };
    out.modulePriceOverrides = map;
  }
  if (obj.moduleActiveOverrides !== undefined) {
    const map = parseBoolMap(obj.moduleActiveOverrides);
    if (!map) return { ok: false, error: "Status de módulos inválido." };
    out.moduleActiveOverrides = map;
  }
  if (obj.integrationPriceOverrides !== undefined) {
    const map = parseNumberMap(obj.integrationPriceOverrides, MAX_CENTS);
    if (!map) return { ok: false, error: "Preços de integrações inválidos." };
    out.integrationPriceOverrides = map;
  }
  if (obj.integrationActiveOverrides !== undefined) {
    const map = parseBoolMap(obj.integrationActiveOverrides);
    if (!map) return { ok: false, error: "Status de integrações inválido." };
    out.integrationActiveOverrides = map;
  }
  if (obj.complexityMultipliers !== undefined) {
    const map = parseMultiplierMap(obj.complexityMultipliers, ["baixa", "media", "alta", "enterprise"] as const);
    if (!map) return { ok: false, error: "Multiplicadores de complexidade inválidos." };
    out.complexityMultipliers = map;
  }
  if (obj.urgencyMultipliers !== undefined) {
    const map = parseMultiplierMap(obj.urgencyMultipliers, ["standard", "priority", "express"] as const);
    if (!map) return { ok: false, error: "Multiplicadores de urgência inválidos." };
    out.urgencyMultipliers = map;
  }

  return { ok: true, value: out };
}

export async function PUT(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.settings.write");
    if ("response" in ctx) return ctx.response;

    const rawText = await request.text().catch(() => "");
    if (!rawText || rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Payload vazio ou acima do limite (64 KB)." }, { status: 400 });
    }
    let body: unknown = null;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
    }

    const parsed = validateQuoteConfigPatch(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const updated = await saveQuoteAdminConfig(ctx.workspace.organizationId, parsed.value, ctx.user.id);
    const catalog = resolveCatalogWithConfig(updated);

    return NextResponse.json({ config: updated, catalog });
  } catch (err) {
    return toErrorResponse("api.admin.store.quotes.put", err, "Falha ao salvar configurações de orçamento.");
  }
}

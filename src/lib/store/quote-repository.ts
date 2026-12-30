import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import type { Json } from "@/lib/supabase/database.types";
import { log } from "@/lib/observability/log";
import {
  DEFAULT_QUOTE_ADMIN_CONFIG,
  type EngineeringQuoteInput,
  type EngineeringQuoteResult,
  type QuoteAdminConfig,
} from "./quote-engine";

export type StoredQuoteProposal = {
  protocol: string;
  shareToken: string;
  createdAt: string;
  validUntil: string;
  status: "emitted" | "in_review" | "approved" | "archived";
  client: {
    name: string;
    company: string;
    email: string;
    phone: string;
    projectName: string;
    description: string;
    objectives: string;
    notes: string;
  };
  input: EngineeringQuoteInput;
  result: EngineeringQuoteResult;
};

type QuoteStoreBlob = {
  config: QuoteAdminConfig;
  proposals: StoredQuoteProposal[];
  updatedAt: string;
};

const BLOB_KEY = "__quote_engine_v2";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function freshDefaultBlob(): QuoteStoreBlob {
  return {
    config: mergeConfig(DEFAULT_QUOTE_ADMIN_CONFIG),
    proposals: [],
    updatedAt: new Date().toISOString(),
  };
}

function configuredStoreOrgId(): string | null {
  const id = (process.env.STORE_ORGANIZATION_ID || process.env.STORE_DEFAULT_ORGANIZATION_ID || "").trim();
  return id || null;
}

function mergeConfig(raw: unknown): QuoteAdminConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_QUOTE_ADMIN_CONFIG };
  const obj = raw as Partial<QuoteAdminConfig>;
  return {
    ...DEFAULT_QUOTE_ADMIN_CONFIG,
    ...obj,
    solutionPriceOverrides: { ...(obj.solutionPriceOverrides ?? {}) },
    solutionActiveOverrides: { ...(obj.solutionActiveOverrides ?? {}) },
    modulePriceOverrides: { ...(obj.modulePriceOverrides ?? {}) },
    moduleActiveOverrides: { ...(obj.moduleActiveOverrides ?? {}) },
    integrationPriceOverrides: { ...(obj.integrationPriceOverrides ?? {}) },
    integrationActiveOverrides: { ...(obj.integrationActiveOverrides ?? {}) },
    complexityMultipliers: {
      ...DEFAULT_QUOTE_ADMIN_CONFIG.complexityMultipliers,
      ...(obj.complexityMultipliers ?? {}),
    },
    urgencyMultipliers: {
      ...DEFAULT_QUOTE_ADMIN_CONFIG.urgencyMultipliers,
      ...(obj.urgencyMultipliers ?? {}),
    },
  };
}

let ephemeralQuoteKey: string | null = null;

function getQuoteShareSecret(): string {
  const configured = (process.env.STORE_TOKEN_ENCRYPTION_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  if (configured) return configured;
  if (!ephemeralQuoteKey) {
    ephemeralQuoteKey = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralQuoteKey;
}

export function generateProposalShareToken(protocol: string): string {
  return crypto.createHmac("sha256", getQuoteShareSecret()).update(protocol).digest("hex").slice(0, 24);
}

async function readBlob(orgId?: string): Promise<{ orgId: string | null; socialLinks: Record<string, unknown>; blob: QuoteStoreBlob }> {
  const targetOrgId = orgId || configuredStoreOrgId();
  const supabase = createServiceClient();
  if (!supabase) {
    return { orgId: targetOrgId, socialLinks: {}, blob: freshDefaultBlob() };
  }

  try {
    let query = supabase.from("store_settings").select("organization_id, social_links");
    if (targetOrgId) query = query.eq("organization_id", targetOrgId);
    const { data, error } = await query.order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) {
      return { orgId: targetOrgId, socialLinks: {}, blob: freshDefaultBlob() };
    }

    const socialLinks =
      data.social_links && typeof data.social_links === "object" && !Array.isArray(data.social_links)
        ? ({ ...(data.social_links as Record<string, unknown>) })
        : {};
    const rawBlob = socialLinks[BLOB_KEY] as Partial<QuoteStoreBlob> | undefined;
    const blob: QuoteStoreBlob = {
      config: mergeConfig(rawBlob?.config),
      proposals: Array.isArray(rawBlob?.proposals) ? (rawBlob.proposals as StoredQuoteProposal[]) : [],
      updatedAt: typeof rawBlob?.updatedAt === "string" ? rawBlob.updatedAt : new Date().toISOString(),
    };
    return { orgId: String(data.organization_id), socialLinks, blob };
  } catch (err) {
    log("error", "store.quotes.readBlob", { error: err instanceof Error ? err.message : String(err) });
    return { orgId: targetOrgId, socialLinks: {}, blob: freshDefaultBlob() };
  }
}

async function resolveFallbackOrgId(supabase: NonNullable<ReturnType<typeof createServiceClient>>): Promise<string | null> {
  const envOrg = configuredStoreOrgId();
  if (envOrg) return envOrg;
  const { data } = await supabase
    .from("organizations")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

async function writeBlob(
  targetOrgId: string | null,
  socialLinks: Record<string, unknown>,
  blob: QuoteStoreBlob,
  updatedBy?: string | null,
): Promise<void> {
  const supabase =
    updatedBy && UUID_RE.test(updatedBy) ? createServiceClientAs(updatedBy) : createServiceClient();
  if (!supabase) return;

  const resolvedOrgId = targetOrgId ?? (await resolveFallbackOrgId(supabase));
  if (!resolvedOrgId) return;

  const nextSocialLinks = {
    ...socialLinks,
    [BLOB_KEY]: blob,
  };

  const { error } = await supabase
    .from("store_settings")
    .upsert(
      {
        organization_id: resolvedOrgId,
        social_links: nextSocialLinks as unknown as Json,
        ...(updatedBy ? { updated_by: updatedBy } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id" },
    );

  if (error) {
    log("error", "store.quotes.writeBlob", { error: error.message });
    throw error;
  }
}

export async function getQuoteAdminConfig(orgId?: string): Promise<QuoteAdminConfig> {
  const { blob } = await readBlob(orgId);
  return blob.config;
}

export async function saveQuoteAdminConfig(
  orgId: string,
  nextConfig: Partial<QuoteAdminConfig>,
  updatedBy?: string | null,
): Promise<QuoteAdminConfig> {
  const { orgId: resolvedOrgId, socialLinks, blob } = await readBlob(orgId);
  const merged = mergeConfig({ ...blob.config, ...nextConfig });
  const nextBlob: QuoteStoreBlob = {
    ...blob,
    config: merged,
    updatedAt: new Date().toISOString(),
  };
  await writeBlob(resolvedOrgId ?? orgId, socialLinks, nextBlob, updatedBy);
  return merged;
}

export async function saveQuoteProposal(proposal: StoredQuoteProposal, orgId?: string): Promise<void> {
  const { orgId: resolvedOrgId, socialLinks, blob } = await readBlob(orgId);
  const nextProposals = [proposal, ...blob.proposals.filter((p) => p.protocol !== proposal.protocol)].slice(0, 120);
  const nextBlob: QuoteStoreBlob = {
    ...blob,
    proposals: nextProposals,
    updatedAt: new Date().toISOString(),
  };
  await writeBlob(resolvedOrgId, socialLinks, nextBlob);
}

export async function listQuoteProposals(orgId?: string): Promise<StoredQuoteProposal[]> {
  const { blob } = await readBlob(orgId);
  return blob.proposals;
}

export async function getSharedQuoteProposal(
  protocol: string,
  token: string,
): Promise<StoredQuoteProposal | null> {
  const cleanProto = protocol.trim().toUpperCase();
  const cleanToken = token.trim();
  if (!cleanProto || !cleanToken) return null;
  const expected = generateProposalShareToken(cleanProto);
  if (cleanToken.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(cleanToken), Buffer.from(expected))) return null;

  const { blob } = await readBlob();
  return blob.proposals.find((p) => p.protocol === cleanProto) ?? null;
}

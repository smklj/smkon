"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { FULFILLMENT_MODES, isHttpsUrl, productSlug, type FulfillmentMode } from "@/lib/admin/product-input";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { dbErrorMessage } from "@/lib/http/errors";
import { errorFields, log } from "@/lib/observability/log";
import { updateProductStatus } from "@/lib/products/repository";
import { isProductStatus } from "@/lib/products/schema";
import { canAddEvidence, canEditProducts, decideEvidence, registerProduct, submitEvidence } from "@/lib/products/service";
import { findWorkspace } from "@/lib/tenancy/service";
import { parseDecimal } from "@/lib/validation/fields";
import { formDataToRaw as fields, isUuid } from "@/lib/validation/fields";

export type FormState = { error?: string; ok?: string; at?: number } | null;

async function workspaceContext() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/produtos");
  const workspace = await findWorkspace(supabase, user.id);
  return { supabase, workspace, userId: user.id };
}

function parseSafeImageUrls(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(
      parsed
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((url) => {
          if (!url || url.toLowerCase().startsWith("blob:") || url.startsWith("/brand/")) return false;
          const sitePath = url.startsWith("/") && !url.startsWith("//") && !url.includes("..") && url.length <= 500;
          return sitePath || isHttpsUrl(url);
        }),
    )].slice(0, 12);
  } catch {
    return [];
  }
}

export async function createProductAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, workspace, userId } = await workspaceContext();
  if (!workspace || !canEditProducts(workspace.role)) return { error: "Apenas owner ou admin cadastram produtos." };

  const raw = fields(formData);
  const requestedMode = typeof raw.fulfillment_mode === "string" ? raw.fulfillment_mode : "";
  const sourceStr = typeof raw.source === "string" ? raw.source : "";
  const domainStr = typeof raw.revenue_domain === "string" ? raw.revenue_domain : "";

  const isAffiliateIntent =
    requestedMode === "external_affiliate" || sourceStr === "shopee" || domainStr === "affiliate";
  const fulfillmentMode: FulfillmentMode = isAffiliateIntent
    ? "external_affiliate"
    : (FULFILLMENT_MODES as readonly string[]).includes(requestedMode)
      ? (requestedMode as FulfillmentMode)
      : raw.type === "digital" || raw.type === "info"
        ? "internal_digital"
        : "internal_physical";

  const affiliateUrl = typeof raw.affiliate_url === "string" ? raw.affiliate_url.trim() : "";
  if (fulfillmentMode === "external_affiliate" && (!affiliateUrl || !isHttpsUrl(affiliateUrl))) {
    return { error: "Informe um link de afiliado válido (https://) para produtos de Achados da Shopee / Afiliados." };
  }

  const wantPublish = raw.is_published_in_store === "1" || raw.is_published_in_store === "true";
  const parsedPrice = parseDecimal(typeof raw.price === "string" ? raw.price : "");
  const hasPositivePrice = parsedPrice !== null && Number.isFinite(parsedPrice) && parsedPrice > 0;
  if (wantPublish && !hasPositivePrice) {
    return { error: "Informe um preço maior que R$ 0,00 para publicar o produto imediatamente na vitrine." };
  }

  const serviceClient = createServiceClientAs(userId);
  if (!serviceClient) {
    return { error: "Serviço de armazenamento da loja indisponível no momento. Tente novamente." };
  }

  let id: string;
  try {
    id = await registerProduct(supabase, workspace.organizationId, {
      ...raw,
      revenue_domain: fulfillmentMode === "external_affiliate" ? "affiliate" : "owned_sales",
    });

    // Persiste colunas da loja (vitrine, categoria, fotos, slug e publicação) via service role.
    const imageUrls = parseSafeImageUrls(raw.image_urls_json);
    const category =
      typeof raw.category === "string" && raw.category.trim()
        ? raw.category.trim().slice(0, 80)
        : fulfillmentMode === "external_affiliate"
          ? "Achados da Shopee"
          : fulfillmentMode === "internal_digital"
            ? "Infoprodutos"
            : "Produtos Físicos";
    const subcategory =
      typeof raw.subcategory === "string" && raw.subcategory.trim() ? raw.subcategory.trim().slice(0, 80) : null;
    const slug = productSlug(String(raw.name || "produto"), id.replace(/-/g, ""));

    const storeUpdate: Record<string, unknown> = {
      fulfillment_mode: fulfillmentMode,
      category,
      subcategory,
      image_urls: imageUrls,
      slug,
      track_inventory: fulfillmentMode === "internal_physical",
      is_published_in_store: wantPublish && hasPositivePrice,
      ...(wantPublish && hasPositivePrice ? { status: "active" } : {}),
    };

    const { error: storeErr } = await serviceClient
      .from("products")
      .update(storeUpdate as never)
      .eq("id", id)
      .eq("organization_id", workspace.organizationId);
    if (storeErr) throw storeErr;

    revalidateStorefront({ slugs: [slug], includeSitemap: true });
  } catch (error) {
    log("warn", "products.create", errorFields(error));
    return { error: dbErrorMessage(error, "Não foi possível salvar o produto.") };
  }
  revalidatePath("/produtos");
  redirect(`/produtos/${id}`);
}

export async function addEvidenceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const productId = String(formData.get("product_id") ?? "");
  if (!isUuid(productId)) return { error: "Produto inválido." };
  const { supabase, workspace } = await workspaceContext();
  if (!workspace || !canAddEvidence(workspace.role)) return { error: "Seu papel não permite adicionar evidências." };
  try {
    await submitEvidence(supabase, workspace.organizationId, productId, fields(formData));
  } catch (error) {
    log("warn", "products.evidence.add", errorFields(error));
    return { error: dbErrorMessage(error, "Não foi possível registrar a evidência.") };
  }
  revalidatePath(`/produtos/${productId}`);
  return { ok: "Evidência registrada como pendente. Um owner ou admin precisa verificá-la.", at: Date.now() };
}

export async function reviewEvidenceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const productId = String(formData.get("product_id") ?? "");
  const { supabase, workspace } = await workspaceContext();
  if (!workspace || !canEditProducts(workspace.role)) return { error: "Apenas owner ou admin revisam evidências." };
  try {
    await decideEvidence(supabase, fields(formData));
  } catch (error) {
    log("warn", "products.evidence.review", errorFields(error));
    return { error: dbErrorMessage(error, "Não foi possível revisar a evidência.") };
  }
  if (isUuid(productId)) revalidatePath(`/produtos/${productId}`);
  revalidatePath("/produtos");
  return { ok: "Revisão registrada e score recalculado." };
}

export async function setProductStatusAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const productId = String(formData.get("product_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!isUuid(productId) || !isProductStatus(status)) return { error: "Dados inválidos." };
  const { supabase, workspace, userId } = await workspaceContext();
  if (!workspace || !canEditProducts(workspace.role)) return { error: "Apenas owner ou admin alteram o status." };
  try {
    await updateProductStatus(supabase, workspace.organizationId, productId, status);
    const serviceClient = createServiceClientAs(userId);
    let slug: string | null = null;
    if (serviceClient) {
      if (status === "archived") {
        const { data } = await serviceClient
          .from("products")
          .update({ is_published_in_store: false } as never)
          .eq("id", productId)
          .eq("organization_id", workspace.organizationId)
          .select("slug")
          .maybeSingle();
        slug = (data as { slug?: string | null } | null)?.slug ?? null;
      } else {
        const { data } = await serviceClient
          .from("products")
          .select("slug")
          .eq("id", productId)
          .eq("organization_id", workspace.organizationId)
          .maybeSingle();
        slug = (data as { slug?: string | null } | null)?.slug ?? null;
      }
    }
    revalidateStorefront({ slugs: slug ? [slug] : undefined, includeSitemap: true });
  } catch (error) {
    log("warn", "products.status", errorFields(error));
    return { error: dbErrorMessage(error, "Não foi possível alterar o status.") };
  }
  revalidatePath(`/produtos/${productId}`);
  revalidatePath("/produtos");
  return { ok: "Status atualizado." };
}

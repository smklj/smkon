import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { safeHttpUrl, sha256Hex } from "@/lib/security/store-security";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const cleanToken = (token || "").trim();

    if (!cleanToken || cleanToken.length < 16 || cleanToken.length > 160 || !/^[A-Za-z0-9_-]+$/.test(cleanToken)) {
      return NextResponse.json(
        { error: "Token de entrega inválido.", code: "invalid_token" },
        { status: 400 },
      );
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Serviço temporariamente indisponível.", code: "service_unavailable" },
        { status: 503 },
      );
    }

    type DeliveryTableQuery = {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{ data: Record<string, unknown> | null }>;
        };
      };
      update: (values: Record<string, unknown>) => {
        eq: (col: string, val: string | number) => {
          eq: (col: string, val: string | number) => {
            select: (cols: string) => Promise<{ data: Record<string, unknown>[] | null }>;
          };
        };
      };
    };

    const deliveriesTable = supabase.from("store_digital_deliveries") as unknown as DeliveryTableQuery;
    const tokenHash = sha256Hex(cleanToken);

    // Suporta busca por hash canônico (delivery_token_hash) ou fallback controlado
    const { data: deliveryByHash } = await deliveriesTable
      .select("*")
      .eq("delivery_token_hash", tokenHash)
      .maybeSingle();

    let deliveryData = deliveryByHash;
    if (!deliveryData) {
      const { data: legacyDelivery } = await deliveriesTable
        .select("*")
        .eq("access_token", cleanToken)
        .maybeSingle();
      deliveryData = legacyDelivery;
    }

    if (!deliveryData) {
      return NextResponse.json(
        { error: "Entrega digital não encontrada ou token expirado.", code: "not_found" },
        { status: 404 },
      );
    }

    if (deliveryData.revoked_at) {
      return NextResponse.json(
        { error: "Esta entrega digital foi revogada.", code: "revoked" },
        { status: 403 },
      );
    }

    const orderId = String(deliveryData.order_id);
    const { data: order } = await supabase
      .from("store_orders")
      .select("id, order_code, payment_status, status")
      .eq("id", orderId)
      .maybeSingle();

    if (
      !order ||
      (order.payment_status !== "approved" &&
        order.status !== "payment_confirmed" &&
        order.status !== "paid" &&
        order.status !== "completed")
    ) {
      return NextResponse.json(
        { error: "Pagamento ainda não confirmado para esta entrega digital.", code: "payment_required" },
        { status: 403 },
      );
    }

    const expiresAt = deliveryData.expires_at ? String(deliveryData.expires_at) : null;
    if (expiresAt && new Date(expiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "O prazo de validade deste link expirou.", code: "expired" },
        { status: 410 },
      );
    }

    const currentCount = Number(deliveryData.download_count ?? 0);
    const maxDownloads = Number(deliveryData.max_downloads ?? 10);
    if (currentCount >= maxDownloads) {
      return NextResponse.json(
        { error: "Limite máximo de downloads atingido para este token.", code: "limit_reached" },
        { status: 429 },
      );
    }

    // Atualização otimista para evitar corrida concorrente acima de max_downloads
    const { data: updatedRows } = await deliveriesTable
      .update({
        download_count: currentCount + 1,
        last_accessed_at: new Date().toISOString(),
      })
      .eq("id", String(deliveryData.id))
      .eq("download_count", currentCount)
      .select("id");

    if (!updatedRows || updatedRows.length === 0) {
      return NextResponse.json(
        { error: "Limite de downloads simultâneos atingido. Tente novamente.", code: "concurrent_limit" },
        { status: 429 },
      );
    }

    const safeExtUrl = safeHttpUrl(deliveryData.external_url ? String(deliveryData.external_url) : null);
    if (safeExtUrl) {
      return NextResponse.redirect(safeExtUrl);
    }

    const assetPath = deliveryData.asset_path ? String(deliveryData.asset_path) : null;
    if (assetPath) {
      const { data: signed } = await supabase.storage
        .from("digital-products")
        .createSignedUrl(assetPath, 300);

      if (signed?.signedUrl) {
        return NextResponse.redirect(signed.signedUrl);
      }
    }

    return NextResponse.json({
      orderCode: order.order_code,
      productName: String(deliveryData.product_name || "Produto Digital"),
      deliveryType: String(deliveryData.delivery_type || "file_download"),
      instructions:
        (deliveryData.instructions ? String(deliveryData.instructions) : null) ||
        "Entre em contato com o suporte SMKON caso precise de ajuda para acessar este material.",
      downloadsUsed: currentCount + 1,
      maxDownloads,
    });
  } catch (err) {
    log("error", "store.digital.download_error", { error: String(err) });
    return NextResponse.json(
      { error: "Erro ao processar entrega digital.", code: "download_error" },
      { status: 500 },
    );
  }
}

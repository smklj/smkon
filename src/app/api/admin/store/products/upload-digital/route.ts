import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { DIGITAL_BUCKET } from "@/lib/store/digital-delivery-service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";

export const dynamic = "force-dynamic";

const MAX_DIGITAL_BYTES = 50 * 1024 * 1024; // 50 MB
const ALLOWED_EXT_RE = /\.(pdf|zip|rar|7z|xlsx|xls|csv|docx|pptx|epub|txt|mp4|mp3|exe|msi|apk|dmg|json)$/i;

/**
 * Upload autenticado de arquivo de produto digital direto do PC para o bucket privado `digital-products`.
 * Grava em `<organizationId>/<timestamp>-<nome-seguro>.<ext>` e devolve o caminho relativo pronto para o produto.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const limit = await consumeStoreRateLimit({
      scope: "admin_digital_upload",
      subject: ctx.user.id,
      maxRequests: 15,
      windowMs: 60_000,
    });
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Muitos envios seguidos. Tente novamente em ${limit.retryAfterSec} s.`, code: "rate_limited" },
        { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
      );
    }

    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) {
      return jsonError(400, "missing_file", "Selecione um arquivo para enviar.");
    }
    if (file.size <= 0 || file.size > MAX_DIGITAL_BYTES) {
      return jsonError(400, "invalid_file_size", "O arquivo digital deve ter entre 1 byte e 50 MB.");
    }
    if (!ALLOWED_EXT_RE.test(file.name)) {
      return jsonError(
        400,
        "unsupported_extension",
        "Formato não suportado. Use PDF, ZIP, XLSX, CSV, DOCX, EPUB, MP4, MP3 ou instaladores (.exe/.msi).",
      );
    }

    const service = createServiceClientAs(ctx.user.id);
    if (!service) {
      return jsonError(503, "service_unavailable", "Storage privado indisponível neste ambiente.");
    }

    const safeName = file.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 80);
    const storagePath = `${ctx.workspace.organizationId}/${Date.now()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const { error } = await service.storage
      .from(DIGITAL_BUCKET)
      .upload(storagePath, bytes, {
        contentType: "application/octet-stream",
        upsert: false,
      });

    if (error) {
      return jsonError(502, "upload_failed", `Falha ao salvar no bucket digital-products: ${error.message}`);
    }

    return NextResponse.json({ path: storagePath, size: file.size, name: file.name }, { status: 201 });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.upload_digital", err, "Erro ao enviar arquivo digital.");
  }
}

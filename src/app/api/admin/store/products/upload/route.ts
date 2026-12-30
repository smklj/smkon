import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { createServiceClientAs } from "@/lib/admin/service-actor";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB (comprimido no cliente para WebP <= ~150 KB)
const ALLOWED_MIME_EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function matchesImageMagicBytes(mime: string, bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

/**
 * Upload de foto de produto da loja (bucket `content-media`, subpasta `<org>/store-products/`).
 * A rota pública `/api/store/media/<org>/<arquivo>` serve somente arquivos desta subpasta,
 * mantendo os demais arquivos privados do Content Studio isolados.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

    const limit = await consumeStoreRateLimit({
      scope: "admin_product_upload",
      subject: ctx.user.id,
      maxRequests: 30,
      windowMs: 60_000,
    });
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Muitos envios seguidos. Tente novamente em ${limit.retryAfterSec} s.`, code: "rate_limited" },
        { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return jsonError(400, "invalid_form_data", "Envie a imagem em formato multipart/form-data.");
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonError(400, "missing_file", "Selecione uma imagem para enviar.");
    }

    const mime = (file.type || "").toLowerCase();
    const ext = ALLOWED_MIME_EXT[mime];
    if (!ext) {
      return jsonError(400, "unsupported_type", "Formato não suportado. Use WebP, JPEG ou PNG.");
    }

    if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
      return jsonError(400, "file_too_large", "A imagem deve ter no máximo 5 MB.");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesImageMagicBytes(mime, bytes)) {
      return jsonError(400, "invalid_image_signature", "O conteúdo do arquivo não corresponde ao formato de imagem informado.");
    }

    const serviceClient = createServiceClientAs(ctx.user.id);
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Serviço de armazenamento indisponível no momento.");
    }

    const filename = `${randomUUID()}.${ext}`;
    const storagePath = `${ctx.workspace.organizationId}/store-products/${filename}`;

    const { error } = await serviceClient.storage
      .from("content-media")
      .upload(storagePath, bytes, {
        contentType: mime,
        cacheControl: "31536000",
        upsert: false,
      });

    if (error) {
      throw error;
    }

    const publicUrl = `/api/store/media/${ctx.workspace.organizationId}/${filename}`;
    return NextResponse.json({
      url: publicUrl,
      path: storagePath,
      bytes: bytes.byteLength,
      mimeType: mime,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.products.upload.post", err, "Falha ao enviar a imagem do produto.");
  }
}

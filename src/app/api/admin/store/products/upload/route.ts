import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { createServiceClient } from "@/lib/supabase/service";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB (comprimido no cliente para WebP <= ~150 KB)
const ALLOWED_MIME_EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Upload de foto de produto da loja (bucket `content-media`, subpasta `<org>/store-products/`).
 * A rota pública `/api/store/media/<org>/<arquivo>` serve somente arquivos desta subpasta,
 * mantendo os demais arquivos privados do Content Studio isolados.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("store.products.write");
    if ("response" in ctx) return ctx.response;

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

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      return jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SECRET_KEY: upload indisponível.");
    }

    const filename = `${randomUUID()}.${ext}`;
    const storagePath = `${ctx.workspace.organizationId}/store-products/${filename}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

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

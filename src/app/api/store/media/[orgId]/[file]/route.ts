import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$/i;

const MIME_BY_EXT: Record<string, string> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

type RouteContext = {
  params: Promise<{ orgId: string; file: string }>;
};

/**
 * Entrega pública e cacheável de fotos de produto enviadas pelo `/admin/loja`.
 * Lê EXCLUSIVAMENTE `<orgId>/store-products/<uuid>.<ext>` no bucket `content-media`,
 * garantindo isolamento total das mídias privadas do Content Studio.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { orgId, file } = await params;

  if (!UUID_RE.test(orgId) || !FILE_RE.test(file)) {
    return NextResponse.json({ error: "Imagem inválida." }, { status: 400 });
  }

  const serviceClient = createServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "Storage indisponível." }, { status: 503 });
  }

  const storagePath = `${orgId}/store-products/${file}`;
  const { data, error } = await serviceClient.storage.from("content-media").download(storagePath);

  if (error || !data) {
    return NextResponse.json({ error: "Imagem não encontrada." }, { status: 404 });
  }

  const ext = file.split(".").pop()?.toLowerCase() ?? "webp";
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
  const buffer = await data.arrayBuffer();

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

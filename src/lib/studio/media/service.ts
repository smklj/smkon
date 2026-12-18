/**
 * Mídia da biblioteca no Editor PRO (M2.3), lado do servidor. Recebe o cliente Supabase da
 * sessão (RLS ativo) e a organização do workspace ativo, resolvidos pela Server Action.
 *
 * - Listar: imagens não arquivadas do workspace, com o estado da licença e a miniatura
 *   assinada (10 min). Mesma consulta paginada da biblioteca (keyset).
 * - Assinar: só os ids pedidos (os do documento aberto), só do workspace e não arquivados;
 *   o resto simplesmente não volta e o editor mostra "não está na biblioteca".
 */
import { InvalidCursorError } from "@/lib/pagination/keyset";
import { listMedia, signMediaUrls, type SupabaseClient } from "@/lib/media/repository";
import { licenseStatus, todayInBrazil } from "@/lib/media/types";
import { parseCursor, parseSignRequest } from "./assets";
import { mediaFailure, SIGNED_URL_TTL_SECONDS, type LibraryImage, type LibraryPage, type MediaResult, type SignedUrls } from "./types";

/** Imagens por página no seletor (a consulta filtra kind = image no banco). */
export const LIBRARY_PAGE_SIZE = 60;

export async function listLibraryImages(db: SupabaseClient, organizationId: string, cursorInput: unknown, now = new Date()): Promise<MediaResult<LibraryPage>> {
  const cursor = parseCursor(cursorInput);
  if (cursor === undefined) return mediaFailure("invalido", "Página da biblioteca inválida.");
  try {
    const page = await listMedia(db, organizationId, { cursor, pageSize: LIBRARY_PAGE_SIZE, signUrls: true, kind: "image" });
    const today = todayInBrazil(now);
    const items: LibraryImage[] = page.items
      .filter((asset) => asset.kind === "image")
      .map((asset) => ({
        id: asset.id,
        name: asset.original_name,
        mimeType: asset.mime_type,
        licenseStatus: licenseStatus(asset.licenses, today),
        url: asset.signedUrl,
      }));
    return { ok: true, items, nextCursor: page.nextCursor };
  } catch (error) {
    if (error instanceof InvalidCursorError) return mediaFailure("invalido", "Página da biblioteca inválida.");
    throw error;
  }
}

export async function signLibraryImages(db: SupabaseClient, organizationId: string, idsInput: unknown, now = Date.now()): Promise<MediaResult<SignedUrls>> {
  const ids = parseSignRequest(idsInput);
  if (!ids) return mediaFailure("invalido");
  // Margem de 15 s: o relógio do servidor conta a validade a partir da assinatura, que vem depois.
  const expiresAt = now + SIGNED_URL_TTL_SECONDS * 1000 - 15_000;
  // Só imagens: um id de vídeo numa camada de imagem não assina (nem baixa o vídeo inteiro).
  const urls = await signMediaUrls(db, organizationId, ids, { kind: "image" });
  return { ok: true, urls, expiresAt };
}

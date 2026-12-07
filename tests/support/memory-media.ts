/**
 * Biblioteca de mídia em memória — SÓ PARA TESTES (harness do navegador).
 * Imita as Server Actions do M2.3: lista paginada só de imagens não arquivadas, com licença
 * e miniatura assinada; assinatura só dos ids conhecidos e não arquivados, com validade.
 * As URLs apontam para um "Storage" de teste em outra origem (CORS, sem CORP), que recusa
 * URL vencida com HTTP 400, como o Supabase Storage.
 */
import { parseCursor, parseSignRequest } from "../../src/lib/studio/media/assets.ts";
import { mediaFailure, type LibraryImage, type MediaApi } from "../../src/lib/studio/media/types.ts";
import type { LicenseStatus } from "../../src/lib/media/types.ts";

export type MemoryMediaItem = { id: string; name: string; file: string; licenseStatus: LicenseStatus; mimeType?: string };

export type MemoryMedia = MediaApi & {
  items: MemoryMediaItem[];
  archived: Set<string>;
  calls: string[];
  /** Validade das URLs assinadas (ms). */
  ttlMs: number;
  /** Próximas chamadas falham como rede fora. */
  offline: boolean;
  pageSize: number;
  /** As próximas N URLs saem vencidas para o Storage, mas o editor acha que valem (relógio adiantado). */
  expireNext: number;
};

export function createMemoryMedia(storageBase: string, items: MemoryMediaItem[], options: { ttlMs?: number; pageSize?: number } = {}): MemoryMedia {
  const media = {} as MemoryMedia;
  const signUrl = (item: MemoryMediaItem, exp: number) => {
    let real = exp;
    if (media.expireNext > 0) {
      media.expireNext--;
      real = Date.now() - 1000;
    }
    return `${storageBase}/${item.file}?exp=${real}&sig=${Math.random().toString(36).slice(2)}`;
  };
  const gate = async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (media.offline) throw new Error("Failed to fetch");
  };
  Object.assign(media, {
    items,
    archived: new Set<string>(),
    calls: [] as string[],
    ttlMs: options.ttlMs ?? 600_000,
    offline: false,
    pageSize: options.pageSize ?? 3,
    expireNext: 0,
    async list(cursorInput: string | null) {
      media.calls.push(`list:${cursorInput ?? ""}`);
      await gate();
      const cursor = parseCursor(cursorInput);
      if (cursor === undefined) return mediaFailure("invalido");
      const start = cursor ? Number(cursor) : 0;
      const live = media.items.filter((item) => !media.archived.has(item.id));
      const exp = Date.now() + media.ttlMs;
      const page: LibraryImage[] = live.slice(start, start + media.pageSize).map((item) => ({
        id: item.id,
        name: item.name,
        mimeType: item.mimeType ?? "image/png",
        licenseStatus: item.licenseStatus,
        url: signUrl(item, exp),
      }));
      const next = start + media.pageSize < live.length ? String(start + media.pageSize) : null;
      return { ok: true as const, items: page, nextCursor: next };
    },
    async sign(idsInput: string[]) {
      media.calls.push(`sign:${idsInput.length}`);
      await gate();
      const ids = parseSignRequest(idsInput);
      if (!ids) return mediaFailure("invalido");
      const exp = Date.now() + media.ttlMs;
      const urls: Record<string, string> = {};
      for (const id of ids) {
        const item = media.items.find((candidate) => candidate.id === id);
        if (item && !media.archived.has(id)) urls[id] = signUrl(item, exp);
      }
      return { ok: true as const, urls, expiresAt: exp - 15_000 };
    },
  });
  return media;
}

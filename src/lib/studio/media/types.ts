/**
 * Mídia da biblioteca no Editor PRO (M2.3): contratos entre o editor (navegador), as
 * Server Actions da rota /studio/editor e a biblioteca do workspace (media_assets).
 *
 * O bucket é privado: o editor só recebe URLs assinadas de 10 min, e só dos ids que pediu
 * (os do documento aberto ou o que acabou de escolher). Ids de outro workspace ou de mídia
 * arquivada simplesmente não voltam.
 */
import type { LicenseStatus } from "../../media/types.ts";

/** Validade da URL assinada pelo servidor (createSignedUrls(…, 600)). */
export const SIGNED_URL_TTL_SECONDS = 600;
/** Teto de ids por pedido de assinatura (mesmo da rota /api/media/signed-urls). */
export const SIGN_BATCH_MAX = 50;

export type MediaFailureCode = "sem_sessao" | "invalido" | "erro";
export type MediaFailure = { ok: false; code: MediaFailureCode; message: string };
export type MediaResult<T extends object = object> = ({ ok: true } & T) | MediaFailure;

/** Item do seletor: só imagens, com o estado da licença e a miniatura assinada. */
export type LibraryImage = {
  id: string;
  name: string;
  mimeType: string;
  licenseStatus: LicenseStatus;
  /** URL assinada (10 min) para a miniatura do seletor; null se o Storage não assinou. */
  url: string | null;
};

export type LibraryPage = { items: LibraryImage[]; nextCursor: string | null };

/** URLs assinadas por id (ids desconhecidos ficam de fora) e quando expiram (ms desde a época). */
export type SignedUrls = { urls: Record<string, string>; expiresAt: number };

export type MediaApi = {
  list(cursor: string | null): Promise<MediaResult<LibraryPage>>;
  sign(ids: string[]): Promise<MediaResult<SignedUrls>>;
};

const FAILURE_MESSAGE: Record<MediaFailureCode, string> = {
  sem_sessao: "Sessão expirada: entre de novo para usar a biblioteca.",
  invalido: "Pedido de mídia inválido.",
  erro: "Não foi possível falar com a biblioteca agora.",
};

export function mediaFailure(code: MediaFailureCode, message?: string): MediaFailure {
  return { ok: false, code, message: message ?? FAILURE_MESSAGE[code] };
}

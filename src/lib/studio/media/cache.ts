/**
 * Cache de imagens da biblioteca no editor (M2.3).
 *
 * O documento guarda só o id da mídia; o editor precisa do bitmap decodificado para o motor
 * desenhar (RenderEngine → resolveBitmap). Este cache:
 * - pede a assinatura só dos ids que o documento usa, em lotes, no mesmo tique;
 * - baixa com a URL assinada e decodifica (dependência injetada: no navegador, fetch CORS +
 *   createImageBitmap, compatível com COEP credentialless);
 * - renova a URL antes de expirar e de novo quando o Storage recusa uma URL vencida;
 * - tenta de novo com espera crescente quando a rede ou o servidor falham, e para com motivo;
 * - distingue "carregando", "pronto", "erro" e "ausente" (arquivada ou de outro workspace);
 * - mantém na memória o que o documento usa e descarta o resto pelo mais antigo, com teto.
 *
 * Puro quanto ao ambiente: relógio, temporizador, assinatura e download são injetados, então
 * a mesma classe roda nos testes unitários (node) e no navegador.
 */
import { signBatches } from "./assets.ts";
import type { MediaResult, SignedUrls } from "./types.ts";
import type { LicenseStatus } from "../../media/types.ts";

export type MediaState = "carregando" | "pronto" | "erro" | "ausente";

export type MediaInfo = {
  id: string;
  state: MediaState;
  /** Tamanho natural da imagem (pronto). */
  width?: number;
  height?: number;
  /** Motivo legível (erro, ausente). */
  message?: string;
  /** Tentativas automáticas feitas desde a última vez que deu certo ou que o usuário pediu. */
  attempts: number;
  /** Conhecidos quando a mídia veio do seletor. */
  name?: string;
  licenseStatus?: LicenseStatus;
};

/** Falha de download/decodificação. `status` = HTTP; `retryable` = vale tentar de novo. */
export class MediaLoadError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  constructor(message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "MediaLoadError";
    this.status = options.status;
    this.retryable = options.retryable ?? true;
  }
}

export type Decoded<B> = { bitmap: B; width: number; height: number };

export type MediaCacheDeps<B> = {
  sign: (ids: string[]) => Promise<MediaResult<SignedUrls>>;
  load: (url: string, signal: AbortSignal) => Promise<Decoded<B>>;
  close?: (bitmap: B) => void;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Ids que acabaram de ficar prontos (o motor redesenha as camadas deles). */
  onReady?: (ids: string[]) => void;
  /** Teto de memória dos bitmaps que o documento não usa mais (os em uso nunca saem). */
  budgetBytes?: number;
  /** Esperas entre tentativas automáticas; acabou a lista, fica em "erro" até o usuário pedir. */
  retryDelaysMs?: readonly number[];
  /** Renova a URL se faltar menos que isto para expirar. */
  renewMarginMs?: number;
};

type Entry<B> = MediaInfo & {
  bitmap?: B;
  bytes: number;
  lastUsed: number;
  url?: string;
  expiresAt?: number;
  /** Já renovou a URL por recusa do Storage nesta tentativa. */
  renewed: boolean;
  controller?: AbortController;
  timer?: unknown;
};

export const DEFAULT_RETRY_DELAYS_MS = [1_000, 3_000, 9_000] as const;
export const DEFAULT_RENEW_MARGIN_MS = 60_000;
export const DEFAULT_BUDGET_BYTES = 256 * 1024 * 1024;

export type EnsureResult = { ready: string[]; failed: Array<{ id: string; state: MediaState; message: string }> };

const ABSENT = "Mídia não está na biblioteca deste workspace (arquivada ou de outro workspace).";

export class MediaBitmapCache<B = ImageBitmap> {
  private entries = new Map<string, Entry<B>>();
  private wanted = new Set<string>();
  private toSign = new Set<string>();
  private flushScheduled = false;
  private listeners = new Set<() => void>();
  private waiters = new Set<() => void>();
  private disposed = false;
  private tick = 0;
  /** Sobe a cada mudança de estado (useSyncExternalStore). */
  revision = 0;
  private readonly deps: Required<Omit<MediaCacheDeps<B>, "close" | "onReady">> & Pick<MediaCacheDeps<B>, "close" | "onReady">;

  constructor(deps: MediaCacheDeps<B>) {
    this.deps = {
      now: () => Date.now(),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      budgetBytes: DEFAULT_BUDGET_BYTES,
      retryDelaysMs: DEFAULT_RETRY_DELAYS_MS,
      renewMarginMs: DEFAULT_RENEW_MARGIN_MS,
      ...deps,
    };
  }

  // ---- leitura -----------------------------------------------------------------------

  /** Bitmap pronto (o motor chama isto ao rasterizar a camada). */
  get(id: string): B | undefined {
    const entry = this.entries.get(id);
    if (entry?.state !== "pronto") return undefined;
    entry.lastUsed = ++this.tick;
    return entry.bitmap;
  }

  info(id: string): MediaInfo | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const { id: key, state, width, height, message, attempts, name, licenseStatus } = entry;
    return { id: key, state, width, height, message, attempts, name, licenseStatus };
  }

  /** Bytes dos bitmaps em memória (largura × altura × 4). */
  get memoryBytes(): number {
    let total = 0;
    for (const entry of this.entries.values()) total += entry.bytes;
    return total;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- pedidos -----------------------------------------------------------------------

  /** Ids que o documento aberto usa: carrega o que falta; o resto pode sair da memória. */
  want(ids: Iterable<string>): void {
    this.wanted = new Set(ids);
    for (const id of this.wanted) this.request(id);
    this.evict();
  }

  /** Nome e licença conhecidos pelo seletor (aparecem no painel de propriedades). */
  remember(id: string, meta: { name?: string; licenseStatus?: LicenseStatus }): void {
    const entry = this.entry(id);
    if (meta.name) entry.name = meta.name;
    if (meta.licenseStatus) entry.licenseStatus = meta.licenseStatus;
    this.changed();
  }

  /** URL já assinada (a miniatura do seletor): evita um pedido de assinatura. */
  seed(id: string, url: string, expiresAt: number): void {
    const entry = this.entry(id);
    if (entry.state === "pronto") return;
    entry.url = url;
    entry.expiresAt = expiresAt;
  }

  /** Tentar de novo agora (botão do painel): zera as tentativas automáticas. */
  retry(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.state === "pronto" || entry.state === "carregando") return;
    entry.url = undefined;
    this.rearm(entry);
  }

  /**
   * Espera os ids ficarem prontos ou falharem de vez (exportação, inserir do seletor).
   * Não fica pendurado: estoura o tempo e devolve o que falta como falha.
   */
  async ensure(ids: readonly string[], timeoutMs = 30_000): Promise<EnsureResult> {
    for (const id of ids) {
      this.wanted.add(id);
      // Pedido explícito (escolher de novo no seletor, exportar) vale como "Tentar de novo":
      // uma falha antiga (rede que caiu, mídia que voltou a existir) não pode responder sozinha.
      const entry = this.entries.get(id);
      if (entry && (entry.state === "ausente" || (entry.state === "erro" && entry.timer === undefined))) this.rearm(entry);
      else this.request(id);
    }
    const settled = () => ids.every((id) => {
      const entry = this.entries.get(id);
      return !!entry && (entry.state === "pronto" || entry.state === "ausente" || (entry.state === "erro" && entry.timer === undefined));
    });
    if (!settled()) {
      await new Promise<void>((resolve) => {
        const timer: { handle?: unknown } = {};
        const check = () => {
          if (!settled() && !this.disposed) return;
          this.waiters.delete(check);
          this.deps.clearTimer(timer.handle);
          resolve();
        };
        timer.handle = this.deps.setTimer(() => {
          this.waiters.delete(check);
          resolve();
        }, timeoutMs);
        this.waiters.add(check);
      });
    }
    const ready: string[] = [];
    const failed: EnsureResult["failed"] = [];
    for (const id of ids) {
      const entry = this.entries.get(id);
      if (entry?.state === "pronto") ready.push(id);
      else failed.push({ id, state: entry?.state ?? "erro", message: entry?.message ?? "A imagem ainda não carregou." });
    }
    return { ready, failed };
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.entries.values()) {
      entry.controller?.abort();
      this.clearTimer(entry);
      if (entry.bitmap) this.deps.close?.(entry.bitmap);
    }
    this.entries.clear();
    this.listeners.clear();
    for (const waiter of [...this.waiters]) waiter();
  }

  // ---- máquina de estados ------------------------------------------------------------

  private entry(id: string): Entry<B> {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { id, state: "carregando", attempts: 0, bytes: 0, lastUsed: ++this.tick, renewed: false };
      this.entries.set(id, entry);
    }
    return entry;
  }

  /** Volta uma entrada parada (erro/ausente) para "carregando" com as tentativas zeradas. URL ainda válida (ex.: a da miniatura) é aproveitada. */
  private rearm(entry: Entry<B>): void {
    if (this.disposed) return;
    entry.attempts = 0;
    entry.renewed = false;
    this.clearTimer(entry);
    entry.state = "carregando";
    entry.message = undefined;
    entry.lastUsed = ++this.tick;
    if (entry.url && this.urlUsable(entry)) this.startLoad(entry);
    else {
      entry.url = undefined;
      this.toSign.add(entry.id);
      this.scheduleFlush();
    }
    this.changed();
  }

  private request(id: string): void {
    if (this.disposed) return;
    const fresh = !this.entries.has(id);
    const entry = this.entry(id);
    entry.lastUsed = ++this.tick;
    if (!fresh && entry.state !== "carregando") return;
    if (entry.controller || entry.timer !== undefined || this.toSign.has(id)) return;
    if (entry.url && this.urlUsable(entry)) {
      this.startLoad(entry);
      return;
    }
    this.toSign.add(id);
    this.scheduleFlush();
    if (fresh) this.changed();
  }

  private urlUsable(entry: Entry<B>): boolean {
    return !!entry.url && (entry.expiresAt ?? 0) - this.deps.now() > this.deps.renewMarginMs;
  }

  private scheduleFlush(): void {
    if (this.flushScheduled || this.disposed) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      void this.flush();
    });
  }

  private async flush(): Promise<void> {
    const ids = [...this.toSign];
    this.toSign.clear();
    for (const batch of signBatches(ids)) void this.signBatch(batch);
    // Ids sem forma de uuid nunca serão assinados pelo servidor.
    const valid = new Set(signBatches(ids).flat());
    for (const id of ids) if (!valid.has(id)) this.settle(this.entry(id), "ausente", "Id de mídia inválido no documento.");
  }

  private async signBatch(batch: string[]): Promise<void> {
    let result: MediaResult<SignedUrls>;
    try {
      result = await this.deps.sign(batch);
    } catch (error) {
      result = { ok: false, code: "erro", message: error instanceof Error && /fetch|network/i.test(error.message) ? "Sem conexão com a biblioteca." : "Não foi possível falar com a biblioteca agora." };
    }
    if (this.disposed) return;
    for (const id of batch) {
      const entry = this.entries.get(id);
      if (!entry || entry.state !== "carregando") continue;
      if (!result.ok) {
        // Sessão vencida não melhora sozinha: para com o motivo.
        this.fail(entry, result.message, result.code !== "sem_sessao" && result.code !== "invalido");
        continue;
      }
      const url = result.urls[id];
      if (!url) {
        this.settle(entry, "ausente", ABSENT);
        continue;
      }
      entry.url = url;
      entry.expiresAt = result.expiresAt;
      this.startLoad(entry);
    }
  }

  private startLoad(entry: Entry<B>): void {
    if (!entry.url) return;
    if (!this.urlUsable(entry)) {
      entry.url = undefined;
      this.toSign.add(entry.id);
      this.scheduleFlush();
      return;
    }
    const controller = new AbortController();
    entry.controller = controller;
    const url = entry.url;
    this.deps
      .load(url, controller.signal)
      .then((decoded) => {
        if (controller.signal.aborted || this.disposed) {
          this.deps.close?.(decoded.bitmap);
          return;
        }
        entry.controller = undefined;
        if (entry.bitmap) this.deps.close?.(entry.bitmap);
        entry.bitmap = decoded.bitmap;
        entry.width = decoded.width;
        entry.height = decoded.height;
        entry.bytes = decoded.width * decoded.height * 4;
        entry.attempts = 0;
        entry.renewed = false;
        entry.state = "pronto";
        entry.message = undefined;
        entry.lastUsed = ++this.tick;
        this.changed();
        this.deps.onReady?.([entry.id]);
        this.evict();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || this.disposed) return;
        entry.controller = undefined;
        const status = error instanceof MediaLoadError ? error.status : undefined;
        // URL vencida ou recusada pelo Storage: assina de novo uma vez antes de contar tentativa.
        if ((status === 400 || status === 401 || status === 403) && !entry.renewed) {
          entry.renewed = true;
          entry.url = undefined;
          this.toSign.add(entry.id);
          this.scheduleFlush();
          return;
        }
        const retryable = error instanceof MediaLoadError ? error.retryable : true;
        const message = error instanceof Error && error.message ? error.message : "Falha ao baixar a imagem.";
        this.fail(entry, message, retryable && status !== 404);
      });
  }

  private fail(entry: Entry<B>, message: string, retryable: boolean): void {
    const delays = this.deps.retryDelaysMs;
    if (retryable && entry.attempts < delays.length) {
      const delay = delays[entry.attempts];
      entry.attempts++;
      entry.state = "carregando";
      entry.message = `${message} Nova tentativa em ${Math.round(delay / 1000)} s.`;
      entry.timer = this.deps.setTimer(() => {
        entry.timer = undefined;
        if (this.disposed || entry.state !== "carregando") return;
        entry.renewed = false;
        if (entry.url && this.urlUsable(entry)) this.startLoad(entry);
        else {
          entry.url = undefined;
          this.toSign.add(entry.id);
          this.scheduleFlush();
        }
      }, delay);
      this.changed();
      return;
    }
    this.settle(entry, "erro", message);
  }

  private settle(entry: Entry<B>, state: "erro" | "ausente", message: string): void {
    this.clearTimer(entry);
    entry.state = state;
    entry.message = message;
    this.changed();
  }

  private clearTimer(entry: Entry<B>): void {
    if (entry.timer !== undefined) this.deps.clearTimer(entry.timer);
    entry.timer = undefined;
  }

  /** Descarta bitmaps que o documento não usa, do mais antigo, até caber no teto. */
  private evict(): void {
    let total = this.memoryBytes;
    if (total <= this.deps.budgetBytes) return;
    const candidates = [...this.entries.values()].filter((entry) => entry.bitmap && !this.wanted.has(entry.id)).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const entry of candidates) {
      if (total <= this.deps.budgetBytes) break;
      total -= entry.bytes;
      if (entry.bitmap) this.deps.close?.(entry.bitmap);
      this.entries.delete(entry.id);
    }
    this.changed();
  }

  private changed(): void {
    this.revision++;
    for (const listener of [...this.listeners]) listener();
    for (const waiter of [...this.waiters]) waiter();
  }
}

/**
 * Download e decodificação no navegador. `credentials: "omit"` + `mode: "cors"`: a URL
 * assinada não depende de cookie e a resposta do Storage tem CORS, então funciona com
 * COEP credentialless (ADR-003). Fotos acima de 8192 px no lado maior são reduzidas na
 * decodificação (limite do motor, M1).
 */
export const MAX_DECODED_SIDE = 8192;

export async function fetchImageBitmap(url: string, signal: AbortSignal): Promise<Decoded<ImageBitmap>> {
  let response: Response;
  try {
    response = await fetch(url, { mode: "cors", credentials: "omit", signal, cache: "force-cache" });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new MediaLoadError("Sem conexão para baixar a imagem.");
  }
  if (!response.ok) throw new MediaLoadError(`O armazenamento recusou a imagem (HTTP ${response.status}).`, { status: response.status, retryable: response.status >= 500 || response.status === 429 || response.status === 400 || response.status === 403 });
  // Não baixa o arquivo inteiro se o Storage diz que não é imagem (ex.: id de vídeo no documento).
  const type = response.headers.get("content-type");
  if (type && !/^image\//i.test(type) && !/^application\/octet-stream/i.test(type)) {
    void response.body?.cancel();
    throw new MediaLoadError("O arquivo não é uma imagem que este navegador consegue abrir.", { retryable: false });
  }
  const blob = await response.blob();
  let probe: ImageBitmap;
  try {
    probe = await createImageBitmap(blob);
  } catch {
    throw new MediaLoadError("O arquivo não é uma imagem que este navegador consegue abrir.", { retryable: false });
  }
  const { width, height } = probe;
  const side = Math.max(width, height);
  if (side <= MAX_DECODED_SIDE) return { bitmap: probe, width, height };
  probe.close();
  const s = MAX_DECODED_SIDE / side;
  const bitmap = await createImageBitmap(blob, { resizeWidth: Math.round(width * s), resizeHeight: Math.round(height * s), resizeQuality: "high" });
  // Tamanho natural (proporção da camada); o bitmap reduzido desenha na mesma caixa.
  return { bitmap, width, height };
}

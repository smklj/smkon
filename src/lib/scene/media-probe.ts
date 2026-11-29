/**
 * Leitura da duração de um vídeo pelos metadados, com nova tentativa e cache.
 *
 * Por quê: o mesmo arquivo escolhido várias vezes seguidas abria várias leituras ao mesmo
 * tempo na URL assinada do Storage; uma falha passageira de rede descartava o clipe com
 * "Não foi possível ler" (visto no E2E da Fábrica R2 com 5 clipes). Agora a duração fica
 * guardada por URL, leituras simultâneas da mesma URL viram uma só, e um erro passageiro
 * ganha novas tentativas antes de desistir. A parte que toca o navegador fica em
 * `loadVideoDuration`; o resto é puro e testado em `tests/unit/media-probe.test.ts`.
 *
 * Causa raiz achada depois (trace do E2E da R2): o seletor de mídia abre um <video> de
 * prévia para cada vídeo da biblioteca (no staging, ~100 por abertura, ~1000 leituras em 5
 * aberturas). Com o navegador ocupado com essas leituras, o <video> escondido da medição
 * falhava. A medição agora lê os metadados com Mediabunny (fetch com Range, sem elemento
 * de mídia) e só cai no <video> se o Mediabunny não reconhecer o arquivo.
 */

export type DurationLoader = (url: string) => Promise<number>;

export type ProbeOptions = {
  /** Tentativas no total (padrão 3). */
  attempts?: number;
  /** Espera antes da 2ª tentativa; dobra a cada nova (padrão 400 ms). */
  backoffMs?: number;
  /** Para testes: substitui o setTimeout. */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Tenta ler a duração; erro ou duração inválida (0, NaN, infinita) contam como falha. */
export async function probeWithRetry(load: DurationLoader, url: string, options: ProbeOptions = {}): Promise<number> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? 3));
  const backoff = Math.max(0, options.backoffMs ?? 400);
  const sleep = options.sleep ?? defaultSleep;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(backoff * 2 ** (attempt - 1));
    try {
      const duration = await load(url);
      if (Number.isFinite(duration) && duration > 0) return duration;
      lastError = new Error("Duração inválida.");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Não foi possível ler o vídeo.");
}

/**
 * Cache por URL: a mesma URL lida uma vez só (as chamadas simultâneas esperam a mesma
 * leitura). Falha não fica em cache, para a próxima escolha tentar de novo.
 */
export function createDurationProbe(load: DurationLoader, options: ProbeOptions = {}) {
  const known = new Map<string, Promise<number>>();
  return function probe(url: string): Promise<number> {
    const cached = known.get(url);
    if (cached) return cached;
    const pending = probeWithRetry(load, url, options);
    known.set(url, pending);
    pending.catch(() => known.delete(url));
    return pending;
  };
}

/** Duração pelos metadados do contêiner (MP4, WebM…) via Mediabunny; cai no <video> se falhar. */
export async function loadVideoDuration(url: string, timeoutMs = 20_000): Promise<number> {
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.UrlSource(url), formats: mb.ALL_FORMATS });
    try {
      const duration = await input.computeDuration();
      if (Number.isFinite(duration) && duration > 0) return duration;
    } finally {
      input.dispose();
    }
  } catch {
    // Formato que o Mediabunny não lê: tenta pelo elemento de mídia.
  }
  return loadVideoElementDuration(url, timeoutMs);
}

/** Mantém os elementos vivos enquanto leem (evita coleta antes do evento). */
const inFlight = new Set<HTMLVideoElement>();

/**
 * Uma leitura de metadados no navegador. O elemento fica referenciado até terminar (um
 * <video> fora do DOM pode ser coletado antes do evento) e há prazo para não ficar
 * esperando para sempre.
 */
export function loadVideoElementDuration(url: string, timeoutMs = 20_000): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (fn: () => void) => {
      if (timer) clearTimeout(timer);
      timer = null;
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
      video.load();
      inFlight.delete(video);
      fn();
    };
    inFlight.add(video);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      const duration = video.duration;
      finish(() => resolve(Number.isFinite(duration) ? duration : 0));
    };
    video.onerror = () => finish(() => reject(new Error("Não foi possível ler o vídeo.")));
    timer = setTimeout(() => finish(() => reject(new Error("O vídeo demorou demais para responder."))), timeoutMs);
    video.src = url;
  });
}

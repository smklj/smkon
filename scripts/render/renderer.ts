/**
 * Renderizador sem pessoa (R6): servidor HTTP local + Chromium headless (Playwright) rodando o
 * motor da exportação do editor. Sem Supabase aqui: quem chama entrega a cena e as URLs das
 * mídias (assinadas pelo worker, ou servidas localmente no teste de fumaça).
 *
 * Usado por scripts/render/worker.ts (GitHub Actions) e scripts/render/smoke.ts (CI).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { SceneDocument } from "../../src/lib/scene/types.ts";
import type { PageRenderResult } from "./page-entry.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Subconjunto do Playwright usado aqui (o pacote é instalado só no CI, sem lockfile). */
export type PwPage = {
  goto(url: string): Promise<unknown>;
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  exposeFunction(name: string, fn: (...args: never[]) => unknown): Promise<void>;
  on(event: "console" | "pageerror", fn: (value: { text?: () => string; message?: string }) => void): void;
  close(): Promise<void>;
  setDefaultTimeout(ms: number): void;
};
type PwBrowser = { newPage(): Promise<PwPage>; close(): Promise<void>; version(): string };
type PwModule = { chromium: { launch(options?: Record<string, unknown>): Promise<PwBrowser> } };

/**
 * Navegador do render. O Chromium baixado pelo Playwright (build de código aberto) não tem
 * codificador H.264 no WebCodecs no Linux (CI de 30/11/2026: `avc1.64001f ... is not supported`
 * no Chromium 141 do playwright@1.56.1). O Google Chrome estável, já instalado nos runners
 * ubuntu-24.04 do GitHub, codifica H.264 em software (OpenH264). `SMKON_RENDER_BROWSER=chrome`
 * usa o Chrome; sem a variável, usa o Chromium do Playwright (o de desenvolvimento local).
 */
export function browserLaunchOptions(env: Record<string, string | undefined>): Record<string, unknown> {
  const choice = (env.SMKON_RENDER_BROWSER ?? "").trim().toLowerCase();
  if (choice === "" || choice === "chromium") return {};
  if (choice === "chrome") return { channel: "chrome" };
  throw new Error(`SMKON_RENDER_BROWSER inválido: "${choice}" (use chrome ou chromium)`);
}

/** Perfis H.264 aceitos na checagem prévia (alto, principal e base; nível 4.0 cobre 1080×1920 a 30 fps). */
export const H264_PROBE_CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42e028"] as const;

/** Arquivos que o servidor local também entrega (o teste de fumaça serve as mídias assim). */
export type LocalFile = { body: Uint8Array; type: string };

export type RenderRequest = {
  doc: SceneDocument;
  /** id da mídia → URL (assinada ou local). O motor só recebe as mídias deste pedido. */
  mediaUrls: Record<string, string>;
  videoBitrate?: number;
  audioBitrate?: number;
  onProgress?: (stage: string, ratio: number) => void;
  /** Tempo máximo do render no navegador. */
  timeoutMs?: number;
};

export type RenderOutput = PageRenderResult & { mp4: Uint8Array; browser: string };

async function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("corpo grande demais");
    chunks.push(chunk as Buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function rangeResponse(req: IncomingMessage, res: ServerResponse, file: LocalFile) {
  const total = file.body.byteLength;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  const headers = { "Content-Type": file.type, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" };
  if (!range) {
    res.writeHead(200, { ...headers, "Content-Length": total });
    res.end(Buffer.from(file.body));
    return;
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
  if (start >= total || start > end) {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${total}` });
    res.end();
    return;
  }
  res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": end - start + 1 });
  res.end(Buffer.from(file.body.subarray(start, end + 1)));
}

async function bundlePage(entry: string): Promise<string> {
  const esbuild = await import("esbuild");
  const result = await esbuild.build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "chrome120",
    write: false,
    minify: false,
    tsconfig: join(ROOT, "tsconfig.json"),
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "error",
  });
  return result.outputFiles[0].text;
}

export class HeadlessRenderer {
  private server: Server | null = null;
  private browser: PwBrowser | null = null;
  private origin = "";
  private bundle = "";
  private allowedUrls: Record<string, string> = {};
  private output: Uint8Array | null = null;
  private readonly files = new Map<string, LocalFile>();
  private smokeBundle = "";

  /** `smoke`: também serve as ferramentas do teste de fumaça e aceita upload em /files. */
  private readonly options: { smoke?: boolean };
  constructor(options: { smoke?: boolean } = {}) {
    this.options = options;
  }

  /** Arquivo servido em `/files/<nome>` (teste de fumaça). Devolve a URL. */
  addFile(name: string, file: LocalFile): string {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error("nome de arquivo inválido");
    this.files.set(name, file);
    return `${this.origin}/files/${name}`;
  }

  get baseUrl(): string {
    return this.origin;
  }

  async start(): Promise<void> {
    this.bundle = await bundlePage("scripts/render/page-entry.ts");
    if (this.options.smoke) this.smokeBundle = await bundlePage("scripts/render/smoke-entry.ts");
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("servidor local sem porta");
    // localhost é contexto seguro: WebCodecs exige.
    this.origin = `http://127.0.0.1:${address.port}`;
    const pw = (await import("playwright" as string)) as PwModule;
    this.browser = await pw.chromium.launch(browserLaunchOptions(process.env));
    try {
      await this.assertH264();
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  /**
   * Falha cedo, com mensagem clara, se o navegador não codifica H.264 em 1080×1920
   * (Instagram e TikTok pedem H.264; sem ele o render não serve para publicar).
   */
  private async assertH264(): Promise<void> {
    const page = await this.browser!.newPage();
    try {
      await page.goto(`${this.origin}/blank`);
      const supported = await page.evaluate(async (codecs: readonly string[]) => {
        if (typeof VideoEncoder === "undefined") return [] as string[];
        const ok: string[] = [];
        for (const codec of codecs) {
          const res = await VideoEncoder.isConfigSupported({ codec, width: 1080, height: 1920, bitrate: 8_000_000, framerate: 30 }).catch(() => null);
          if (res?.supported) ok.push(codec);
        }
        return ok;
      }, H264_PROBE_CODECS);
      if (supported.length === 0) {
        throw new Error(
          `o navegador (${this.browser!.version()}) não codifica H.264 no WebCodecs; no Linux use o Google Chrome (SMKON_RENDER_BROWSER=chrome)`,
        );
      }
    } finally {
      await page.close();
    }
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? "/", this.origin);
      if (req.method === "GET" && url.pathname === "/blank") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end('<!doctype html><meta charset="utf-8"><title>SMKON</title>');
      } else if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end('<!doctype html><meta charset="utf-8"><title>SMKON render</title><script type="module" src="/render.js"></script>');
      } else if (req.method === "GET" && url.pathname === "/render.js") {
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
        res.end(this.bundle);
      } else if (this.options.smoke && req.method === "GET" && url.pathname === "/smoke") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end('<!doctype html><meta charset="utf-8"><title>SMKON smoke</title><script type="module" src="/smoke.js"></script>');
      } else if (this.options.smoke && req.method === "GET" && url.pathname === "/smoke.js") {
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
        res.end(this.smokeBundle);
      } else if (this.options.smoke && req.method === "PUT" && url.pathname.startsWith("/files/")) {
        const name = url.pathname.slice("/files/".length);
        this.addFile(name, { body: await readBody(req, 50 * 1024 * 1024), type: "video/mp4" });
        res.writeHead(204);
        res.end();
      } else if (req.method === "POST" && url.pathname === "/api/media/signed-urls") {
        const body = JSON.parse(Buffer.from(await readBody(req, 64 * 1024)).toString("utf8")) as { ids?: unknown };
        const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];
        // Mesmo contrato da rota do app: só devolve o que é do pedido; o resto fica de fora.
        const urls = Object.fromEntries(ids.filter((id) => this.allowedUrls[id]).map((id) => [id, this.allowedUrls[id]]));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ urls }));
      } else if (req.method === "PUT" && url.pathname === "/output") {
        this.output = await readBody(req, 200 * 1024 * 1024);
        res.writeHead(204);
        res.end();
      } else if (req.method === "GET" && url.pathname.startsWith("/files/")) {
        const file = this.files.get(url.pathname.slice("/files/".length));
        if (!file) {
          res.writeHead(404);
          res.end();
        } else rangeResponse(req, res, file);
      } else {
        res.writeHead(404);
        res.end();
      }
    } catch (error) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(error instanceof Error ? error.message : "erro");
    }
  }

  /** Página do teste de fumaça (só com `smoke`). */
  async smokePage(): Promise<PwPage> {
    if (!this.browser || !this.options.smoke) throw new Error("renderizador sem modo de teste");
    const page = await this.browser.newPage();
    page.setDefaultTimeout(5 * 60_000);
    await page.goto(`${this.origin}/smoke`);
    await page.evaluate(() => new Promise<void>((resolve) => {
      const check = () => (typeof window.smokeReadFrames === "function" ? resolve() : setTimeout(check, 20));
      check();
    }), null);
    return page;
  }

  /** Página nova por render: memória limpa entre pedidos. */
  async render(request: RenderRequest): Promise<RenderOutput> {
    if (!this.browser) throw new Error("renderizador não iniciado");
    this.allowedUrls = request.mediaUrls;
    this.output = null;
    const page = await this.browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message ?? "erro na página"));
    page.setDefaultTimeout(request.timeoutMs ?? 20 * 60_000);
    try {
      await page.exposeFunction("smkonProgress", ((stage: string, ratio: number) => request.onProgress?.(stage, ratio)) as never);
      await page.goto(`${this.origin}/`);
      await page.evaluate(() => new Promise<void>((resolve) => {
        const check = () => (typeof window.smkonRender === "function" ? resolve() : setTimeout(check, 20));
        check();
      }), null);
      const result = await page.evaluate(
        ({ doc, options, outputUrl }) => window.smkonRender(doc, options, outputUrl),
        {
          doc: request.doc,
          options: { videoBitrate: request.videoBitrate, audioBitrate: request.audioBitrate, aacFallback: true },
          outputUrl: `${this.origin}/output`,
        },
      );
      // Lido de novo: o PUT /output chegou durante o evaluate.
      const mp4 = this.output as Uint8Array | null;
      if (!mp4 || mp4.byteLength !== result.bytes) {
        throw new Error(`MP4 não chegou inteiro ao worker${errors.length ? ` (${errors.join("; ")})` : ""}.`);
      }
      return { ...result, mp4, browser: this.browser.version() };
    } finally {
      this.allowedUrls = {};
      await page.close();
    }
  }

  async stop(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.browser = null;
    this.server = null;
  }
}

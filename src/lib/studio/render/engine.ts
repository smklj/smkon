/**
 * Motor de render do Content Studio (M1) — orquestração na thread principal.
 *
 * - Mantém o documento v2, o plano de render e o cache de texturas por chave de desenho.
 * - Pede rasterização só do que falta (fila com limite de concorrência), envia ao
 *   compositor (Worker ou thread principal) e redesenha quando chega.
 * - Um quadro por vez em voo (contrapressão): se a GPU atrasa, quadros intermediários são
 *   descartados em vez de enfileirados, e o FPS medido é o real.
 * - Durante interação a resolução de render cai sozinha (até 50%) se o quadro passar de
 *   ~16 ms; ao soltar, um quadro em resolução cheia (prévia leve → commit nítido).
 * - Exportação em blocos até 8K, rasterizando o vetor na escala final.
 */
import { flattenLayers } from "../document/schema.ts";
import type { BlendMode, StudioDocument, StudioLayer, StudioNode } from "../document/types.ts";
import { apply, containsRect, hitTest as hitQuad, union, type Point, type Rect } from "./affine.ts";
import type { OutputColorSpace, WorkingSpace } from "./color.ts";
import { planToFrame, textureKey, unchangedPrefix, type Background, type FrameSpec } from "./frame.ts";
import { alignRegionToPixelGrid, buildRenderPlan, neededLocalRegion, planLayers, rasterScaleBucket, type RenderLayerItem, type RenderPlan } from "./plan.ts";
import { measureTextLayer, rasterizeLayer, type AssetResolver, type BitmapResolver } from "./rasterize.ts";
import { planTiles, resolveExportSize, type ExportSize, type ExportSizeRequest } from "./tiles.ts";
import { MainThreadBackend, WorkerBackend, type BackendMode, type CompositorBackend } from "./backend.ts";
import type { CompositorCapabilities, FrameStats } from "./webgl2/compositor.ts";
import type { ExportFormat } from "./worker/protocol.ts";

export type EngineFrameReport = FrameStats & {
  /** Do envio do quadro até a resposta do compositor. */
  latencyMs: number;
  renderScale: number;
  pixelWidth: number;
  pixelHeight: number;
  pendingRasters: number;
  textureCount: number;
};

export type EngineOptions = {
  host: HTMLElement;
  output?: OutputColorSpace;
  /** false força a thread principal (diagnóstico e comparação). */
  preferWorker?: boolean;
  resolveAsset?: AssetResolver;
  /** Imagens já decodificadas (desenho direto, sem SVG). */
  resolveBitmap?: BitmapResolver;
  onFrame?: (report: EngineFrameReport) => void;
  onError?: (message: string) => void;
};

export type ExportProgress = { tile: number; tiles: number; phase: "rasterizando" | "compondo" | "codificando" };

export type ExportResult = {
  blob: Blob;
  size: ExportSize;
  tiles: number;
  ms: { total: number; raster: number; compose: number; encode: number };
  /** O navegador pode trocar o formato (ex.: Safari não codifica WEBP). */
  requestedType: string;
};

type CacheEntry = { key: string; contentKey: string; region: Rect; scale: number; bytes: number; lastUsed: number };

const PREVIEW_TEXTURE_BUDGET = 512 * 1024 * 1024;
const RASTER_CONCURRENCY = 3;
const RENDER_SCALE_STEPS = [1, 0.75, 0.5];
const EXPORT_BACKGROUND: [number, number, number] = [0x08 / 255, 0x0d / 255, 0x12 / 255];

function mapNodes(nodes: readonly StudioNode[], id: string, patch: (layer: StudioLayer) => StudioLayer): StudioNode[] {
  return nodes.map((node) => {
    if (node.type === "group") return { ...node, children: mapNodes(node.children, id, patch) };
    return node.id === id ? patch(node) : node;
  });
}

export class RenderEngine {
  readonly canvas: HTMLCanvasElement;
  private backend!: CompositorBackend;
  private options: EngineOptions;
  private doc: StudioDocument | null = null;
  private pageIndex = 0;
  private plan: RenderPlan | null = null;
  private memo = new WeakMap<StudioLayer, { contentKey: string; bounds: Rect }>();
  private working: WorkingSpace = "srgb";
  private background: Background = { kind: "checker", size: 8 };
  private cssSize = { width: 1, height: 1 };
  private dpr = 1;
  private renderScale = 1;
  private interacting = false;
  private cache = new Map<string, CacheEntry>();
  private rasterQueue: Array<{ key: string; contentKey: string; region: Rect; scale: number }> = [];
  private rasterActive = new Set<string>();
  private frameNo = 0;
  private rafPending = false;
  private inFlight = false;
  private dirty = false;
  private disposed = false;
  private exporting = false;
  /** Itens de topo do último quadro, serializados (cache do fundo). */
  private lastItems: string[] = [];
  private latencyEma = 0;
  private framesAtScale = 0;
  /** Região do documento mostrada no canvas (workspace com zoom/pan, M2). Null = documento inteiro. */
  private explicitView: Rect | null = null;
  /** Workspace sem nenhuma parte do documento na tela: não desenha. */
  private offscreen = false;
  /** Tamanho do último buffer (reaproveitado durante o zoom, ver buildSpec). */
  private lastBuffer: { width: number; height: number } | null = null;
  /** Revisão do bitmap de cada mídia (M2.3): entra na chave do desenho das camadas de imagem. */
  private assetRevisions = new Map<string, number>();
  /** Chave nova → chave antiga da mesma camada: a textura antiga serve de prévia até a nova chegar. */
  private aliases = new Map<string, string>();

  private constructor(options: EngineOptions, canvas: HTMLCanvasElement) {
    this.options = options;
    this.canvas = canvas;
  }

  /** Cria o canvas dentro de `host` e liga o compositor (Worker se der, senão thread principal). */
  static async create(options: EngineOptions): Promise<RenderEngine> {
    const output = options.output ?? "srgb";
    let canvas = RenderEngine.makeCanvas(options.host);
    let backend: CompositorBackend | null = null;
    if (options.preferWorker !== false) {
      try {
        const worker = await WorkerBackend.create(canvas, output);
        worker.onError = (message) => options.onError?.(message);
        backend = worker;
      } catch {
        // O canvas já transferido não volta: troca por um novo e cai para a thread principal.
        canvas.remove();
        canvas = RenderEngine.makeCanvas(options.host);
      }
    }
    if (!backend) backend = new MainThreadBackend(canvas, output);
    const engine = new RenderEngine(options, canvas);
    engine.backend = backend;
    return engine;
  }

  private static makeCanvas(host: HTMLElement): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.className = "compositor-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    return canvas;
  }

  get mode(): BackendMode {
    return this.backend.mode;
  }

  get capabilities(): CompositorCapabilities {
    return this.backend.capabilities;
  }

  get currentPlan(): RenderPlan | null {
    return this.plan;
  }

  get document(): StudioDocument | null {
    return this.doc;
  }

  /** Luz linear só existe com acumulador em meio-float. */
  effectiveWorking(): WorkingSpace {
    return this.working === "linear" && !this.capabilities.floatTargets ? "srgb" : this.working;
  }

  // ---- estado ------------------------------------------------------------------------

  setDocument(doc: StudioDocument, pageIndex = 0): void {
    const sizeChanged = !this.doc || this.doc.width !== doc.width || this.doc.height !== doc.height;
    if (sizeChanged) this.memo = new WeakMap();
    this.doc = doc;
    this.pageIndex = Math.min(pageIndex, doc.pages.length - 1);
    this.replan();
  }

  /** Edição rápida de uma camada (arrastar, girar, opacidade, modo) sem validar o documento a cada quadro. */
  updateLayer(id: string, patch: Partial<Pick<StudioLayer, "x" | "y" | "rotation" | "opacity" | "hidden">> & { blendMode?: BlendMode }): void {
    if (!this.doc) return;
    const page = this.doc.pages[this.pageIndex];
    const nodes = mapNodes(page.nodes, id, (layer) => ({ ...layer, ...patch }) as StudioLayer);
    const pages = this.doc.pages.map((p, index) => (index === this.pageIndex ? { ...p, nodes } : p));
    this.doc = { ...this.doc, pages };
    this.replan();
  }

  layer(id: string): StudioLayer | null {
    if (!this.doc) return null;
    return flattenLayers(this.doc.pages[this.pageIndex].nodes).find((layer) => layer.id === id) ?? null;
  }

  setWorkingSpace(space: WorkingSpace): void {
    this.working = space;
    this.requestFrame();
  }

  setOutput(output: OutputColorSpace): void {
    this.backend.setOutput(output);
    this.requestFrame();
  }

  setBackground(background: Background): void {
    this.background = background;
    this.requestFrame();
  }

  /** Tamanho do canvas na tela (px CSS) e densidade do monitor. */
  resize(width: number, height: number, dpr: number): void {
    this.cssSize = { width: Math.max(1, width), height: Math.max(1, height) };
    this.dpr = Math.max(1, Math.min(3, dpr));
    this.requestFrame();
  }

  /**
   * Workspace (M2): o canvas cobre só a parte visível do documento (`css`, relativa ao
   * host, em px CSS) e mostra a região `view` do documento. Null = documento fora da tela.
   */
  setPlacement(placement: { css: Rect; view: Rect } | null, dpr: number): void {
    if (!placement) {
      this.offscreen = true;
      this.canvas.style.visibility = "hidden";
      return;
    }
    this.offscreen = false;
    const { css, view } = placement;
    const style = this.canvas.style;
    style.visibility = "";
    style.position = "absolute";
    style.left = `${css.x}px`;
    style.top = `${css.y}px`;
    style.width = `${css.width}px`;
    style.height = `${css.height}px`;
    this.explicitView = view;
    this.resize(css.width, css.height, dpr);
  }

  /** Arrasto em curso: libera a resolução adaptativa. Ao terminar, um quadro nítido. */
  setInteracting(active: boolean): void {
    this.interacting = active;
    if (!active) this.setRenderScale(1);
    this.requestFrame();
  }

  private replan(): void {
    if (!this.doc) return;
    this.plan = buildRenderPlan(this.doc, this.pageIndex, { measureText: measureTextLayer, memo: this.memo, assetRevision: (id) => this.assetRevisions.get(id) ?? 0 });
    this.requestFrame();
  }

  /**
   * A imagem destas mídias mudou (o bitmap chegou da biblioteca ou foi trocado): as camadas
   * que as usam são rasterizadas de novo. Até a textura nova chegar, a antiga (marcador de
   * posição ou a versão anterior) continua na tela — sem piscar.
   */
  refreshAssets(assetIds: readonly string[]): void {
    if (!assetIds.length) return;
    const ids = new Set(assetIds);
    const before = new Map<string, string>();
    if (this.plan) {
      for (const item of planLayers(this.plan.items)) {
        if (item.layer.type === "image" && ids.has(item.layer.assetId)) before.set(item.id, this.aliases.get(item.contentKey) ?? item.contentKey);
      }
    }
    for (const id of ids) this.assetRevisions.set(id, (this.assetRevisions.get(id) ?? 0) + 1);
    this.memo = new WeakMap();
    const stale = new Set(before.values());
    this.rasterQueue = this.rasterQueue.filter((job) => !stale.has(job.contentKey));
    this.replan();
    if (!this.plan) return;
    const current = new Set<string>();
    for (const item of planLayers(this.plan.items)) {
      current.add(item.contentKey);
      const old = before.get(item.id);
      if (old && old !== item.contentKey) this.aliases.set(item.contentKey, old);
    }
    // Prévia de camada que saiu do plano (apagada, outra página) nunca vai ser usada: não acumula.
    for (const key of [...this.aliases.keys()]) if (!current.has(key)) this.aliases.delete(key);
  }

  // ---- geometria tela ↔ documento ----------------------------------------------------

  /** Região do documento no canvas: a do workspace (setPlacement) ou o documento inteiro. */
  private docRect(): Rect {
    return this.explicitView ?? { x: 0, y: 0, width: this.doc?.width ?? 1, height: this.doc?.height ?? 1 };
  }

  cssToDoc(p: Point): Point {
    const view = this.docRect();
    return { x: view.x + (p.x / this.cssSize.width) * view.width, y: view.y + (p.y / this.cssSize.height) * view.height };
  }

  docToCss(p: Point): Point {
    const view = this.docRect();
    return { x: ((p.x - view.x) / view.width) * this.cssSize.width, y: ((p.y - view.y) / view.height) * this.cssSize.height };
  }

  /** Camada mais acima sob o ponto (px CSS), considerando rotação. */
  hitTest(p: Point): string | null {
    return this.hitTestDoc(this.cssToDoc(p));
  }

  /** Camada mais acima sob o ponto (unidades do documento). Camadas travadas são ignoradas, salvo `includeLocked`. */
  hitTestDoc(docPoint: Point, includeLocked = false): string | null {
    if (!this.plan) return null;
    const layers = planLayers(this.plan.items);
    for (let i = layers.length - 1; i >= 0; i--) {
      const item = layers[i];
      if (item.layer.locked && !includeLocked) continue;
      if (hitQuad(item.transform, this.selectionBox(item), docPoint)) return item.id;
    }
    return null;
  }

  /** Caixa local da seleção: exata para forma/imagem, medida para texto. */
  private selectionBox(item: RenderLayerItem): Rect {
    const layer = item.layer;
    if (layer.type === "image") return { x: 0, y: 0, width: layer.width, height: layer.height };
    if (layer.type === "rect") return { x: item.bounds.x + 1, y: item.bounds.y + 1, width: item.bounds.width - 2, height: item.bounds.height - 2 };
    return item.bounds;
  }

  /** Quatro cantos da caixa da camada em px CSS (contorno de seleção que acompanha a rotação). */
  outline(id: string): Point[] | null {
    return this.outlineDoc(id)?.map((corner) => this.docToCss(corner)) ?? null;
  }

  /** Quatro cantos da caixa da camada, em unidades do documento (null se oculta ou inexistente). */
  outlineDoc(id: string): Point[] | null {
    const item = this.plan ? planLayers(this.plan.items).find((layer) => layer.id === id) : undefined;
    if (!item) return null;
    const box = this.selectionBox(item);
    return [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ].map((corner) => apply(item.transform, corner));
  }

  /** Caixas alinhadas aos eixos (documento) das camadas visíveis, em ordem de pintura. */
  layerBoxes(): Array<{ id: string; box: Rect; locked: boolean }> {
    if (!this.plan) return [];
    return planLayers(this.plan.items).map((item) => {
      const pts = this.outlineDoc(item.id) ?? [];
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { id: item.id, box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }, locked: !!item.layer.locked };
    });
  }

  // ---- quadros -----------------------------------------------------------------------

  requestFrame(): void {
    if (this.disposed) return;
    if (this.inFlight) {
      this.dirty = true;
      return;
    }
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      void this.renderFrame();
    });
  }

  /**
   * Textura para a camada: a de menor densidade ≥ `bucket` que cobre `needed`. Sem ela, pede
   * uma (com a folga de `request`) e devolve a melhor disponível enquanto isso.
   */
  private pickTexture(item: RenderLayerItem, needed: Rect, request: Rect, bucket: number): string | null {
    let best: CacheEntry | null = null;
    let fallback: CacheEntry | null = null;
    const alias = this.aliases.get(item.contentKey);
    let previous: CacheEntry | null = null;
    for (const entry of this.cache.values()) {
      if (alias && entry.contentKey === alias) {
        if (!previous || entry.scale > previous.scale) previous = entry;
        continue;
      }
      if (entry.contentKey !== item.contentKey) continue;
      const covers = containsRect(entry.region, needed);
      if (covers && entry.scale >= bucket && (!best || entry.scale < best.scale)) best = entry;
      if (!fallback || (covers && !containsRect(fallback.region, needed)) || entry.scale > fallback.scale) fallback = entry;
    }
    if (best) {
      best.lastUsed = this.frameNo;
      return best.key;
    }
    // Durante a interação (zoom/pan no workspace) a textura um degrau abaixo serve de prévia: não
    // rasteriza 50 camadas a cada √2 de zoom; o quadro nítido sai ao soltar (setInteracting(false)).
    if (this.interacting && fallback && fallback.scale * 2 >= bucket && containsRect(fallback.region, needed)) {
      fallback.lastUsed = this.frameNo;
      return fallback.key;
    }
    // Falta textura boa: pede (a região une a anterior para não alternar entre instâncias iguais).
    const key = textureKey(item.contentKey, bucket);
    const max = this.capabilities.maxTextureSize;
    let region = fallback && fallback.scale === bucket ? union(fallback.region, request) : request;
    if (region.width * bucket > max || region.height * bucket > max) region = needed;
    if (region.width * bucket <= max && region.height * bucket <= max) this.enqueueRaster(key, item.contentKey, region, bucket);
    if (fallback) {
      fallback.lastUsed = this.frameNo;
      return fallback.key;
    }
    if (previous) {
      previous.lastUsed = this.frameNo;
      return previous.key;
    }
    return null;
  }

  private buildSpec(): FrameSpec | null {
    if (!this.doc || !this.plan || this.offscreen) return null;
    let width = Math.max(1, Math.round(this.cssSize.width * this.dpr * this.renderScale));
    let height = Math.max(1, Math.round(this.cssSize.height * this.dpr * this.renderScale));
    // Zoom contínuo com o documento inteiro na tela: o canvas muda de tamanho a cada quadro e o
    // compositor realocaria os buffers. Na interação, reaproveita o buffer anterior se a proporção
    // é a mesma e o tamanho está a ±25% (vira só mais um degrau da resolução adaptativa).
    const last = this.lastBuffer;
    if (this.interacting && last) {
      const ratio = width / last.width;
      const sameAspect = Math.abs(width / height - last.width / last.height) <= 0.01 * (width / height);
      if (sameAspect && ratio > 0.8 && ratio < 1.25) {
        width = last.width;
        height = last.height;
      }
    }
    this.lastBuffer = { width, height };
    const view = this.docRect();
    // A densidade da textura segue a resolução cheia, não a da prévia: soltar o arrasto não rasteriza de novo.
    const fullPpu = (this.cssSize.width * this.dpr) / view.width;
    const bucket = rasterScaleBucket(fullPpu);
    const margin = Math.max(view.width, view.height) * 0.5;
    const keys = new Map<string, string>();
    for (const item of planLayers(this.plan.items)) {
      const needed = neededLocalRegion(item, view, 0);
      if (!needed) continue;
      const generous = neededLocalRegion(item, view, margin) ?? needed;
      const key = this.pickTexture(item, needed, generous, bucket);
      if (key) keys.set(item.id, key);
    }
    const items = planToFrame(this.plan.items, (_content, id) => keys.get(id) ?? null);
    const spec: FrameSpec = { items, view, width, height, working: this.effectiveWorking(), output: "srgb", background: this.background };
    // Durante a interação, o início inalterado da pilha vem do cache do compositor.
    const serialized = items.map((item) => JSON.stringify(item));
    const prefix = this.interacting ? unchangedPrefix(this.lastItems, serialized) : 0;
    // A região visível entra na chave: no pan/zoom do workspace os itens não mudam, a vista sim.
    const viewKey = `${view.x},${view.y},${view.width},${view.height}`;
    if (prefix >= 2) spec.cacheBelow = { count: prefix, token: `${width}x${height}|${viewKey}|${serialized.slice(0, prefix).join("|")}` };
    this.lastItems = serialized;
    return spec;
  }

  private async renderFrame(): Promise<void> {
    if (this.disposed || this.exporting) return;
    const spec = this.buildSpec();
    if (!spec) return;
    this.frameNo++;
    this.inFlight = true;
    this.dirty = false;
    const started = performance.now();
    try {
      const stats = await this.backend.frame(spec);
      const latencyMs = performance.now() - started;
      this.adaptResolution(latencyMs);
      this.evict();
      this.options.onFrame?.({
        ...stats,
        latencyMs,
        renderScale: this.renderScale,
        pixelWidth: spec.width,
        pixelHeight: spec.height,
        pendingRasters: this.rasterQueue.length + this.rasterActive.size,
        textureCount: this.cache.size,
      });
    } catch (error) {
      this.options.onError?.(error instanceof Error ? error.message : String(error));
    } finally {
      this.inFlight = false;
      // Mudou algo enquanto a GPU trabalhava: desenha já (o dado está pronto), sem esperar
      // o próximo vsync — senão cada atualização perde um quadro e o arrasto cai para 30 fps.
      if (this.dirty && !this.disposed) {
        this.dirty = false;
        queueMicrotask(() => void this.renderFrame());
      }
    }
  }

  /**
   * Resolução adaptativa em degraus fixos (100%, 75%, 50%) com histerese: muda pouco, para
   * não invalidar o cache do fundo (que depende do tamanho do buffer) a cada quadro.
   */
  private adaptResolution(latencyMs: number): void {
    if (!this.interacting) return;
    this.latencyEma = this.latencyEma === 0 ? latencyMs : this.latencyEma * 0.8 + latencyMs * 0.2;
    this.framesAtScale++;
    const steps = RENDER_SCALE_STEPS;
    const index = steps.indexOf(this.renderScale);
    if (this.latencyEma > 20 && this.framesAtScale >= 4 && index < steps.length - 1) this.setRenderScale(steps[index + 1]);
    else if (this.latencyEma < 8 && this.framesAtScale >= 20 && index > 0) this.setRenderScale(steps[index - 1]);
  }

  private setRenderScale(scale: number): void {
    this.renderScale = scale;
    this.framesAtScale = 0;
    this.latencyEma = 0;
  }

  private evict(): void {
    let total = 0;
    for (const entry of this.cache.values()) total += entry.bytes;
    if (total <= PREVIEW_TEXTURE_BUDGET) return;
    const old = [...this.cache.values()].filter((entry) => entry.lastUsed < this.frameNo).sort((a, b) => a.lastUsed - b.lastUsed);
    const drop: string[] = [];
    for (const entry of old) {
      if (total <= PREVIEW_TEXTURE_BUDGET) break;
      total -= entry.bytes;
      this.cache.delete(entry.key);
      drop.push(entry.key);
    }
    this.backend.drop(drop);
  }

  // ---- rasterização ------------------------------------------------------------------

  private enqueueRaster(key: string, contentKey: string, region: Rect, scale: number): void {
    if (this.rasterActive.has(key)) return;
    const queued = this.rasterQueue.find((job) => job.key === key);
    if (queued) {
      queued.region = union(queued.region, region);
      return;
    }
    this.rasterQueue.push({ key, contentKey, region, scale });
    this.pumpRasters();
  }

  private pumpRasters(): void {
    while (this.rasterActive.size < RASTER_CONCURRENCY && this.rasterQueue.length && !this.disposed) {
      const job = this.rasterQueue.shift()!;
      this.rasterActive.add(job.key);
      void this.runRaster(job).finally(() => {
        this.rasterActive.delete(job.key);
        this.pumpRasters();
      });
    }
  }

  private async runRaster(job: { key: string; contentKey: string; region: Rect; scale: number }): Promise<void> {
    if (!this.doc || !this.plan) return;
    // A camada pode ter mudado de desenho desde o pedido: usa a que tem a mesma chave agora.
    const item = planLayers(this.plan.items).find((layer) => layer.contentKey === job.contentKey);
    if (!item) return;
    try {
      const result = await rasterizeLayer(this.doc, this.pageIndex, item.id, job.region, job.scale, this.options.resolveAsset ?? (() => undefined), this.options.resolveBitmap);
      if (this.disposed) {
        result.bitmap.close();
        return;
      }
      this.backend.upload(job.key, result.bitmap, job.region);
      this.cache.set(job.key, { key: job.key, contentKey: job.contentKey, region: job.region, scale: job.scale, bytes: result.width * result.height * 4, lastUsed: this.frameNo });
      // Versões do mesmo desenho com densidade menor e região contida na nova não servem mais.
      const superseded = [...this.cache.values()]
        .filter((entry) => entry.key !== job.key && entry.contentKey === job.contentKey && entry.scale <= job.scale && containsRect(job.region, entry.region))
        .map((entry) => entry.key);
      // Imagem nova da biblioteca chegou: a textura da versão anterior sai.
      const old = this.aliases.get(job.contentKey);
      if (old) {
        this.aliases.delete(job.contentKey);
        for (const entry of this.cache.values()) if (entry.contentKey === old) superseded.push(entry.key);
      }
      for (const key of superseded) this.cache.delete(key);
      this.backend.drop(superseded);
      this.requestFrame();
    } catch (error) {
      this.options.onError?.(`Não foi possível desenhar a camada "${item.layer.name ?? item.id}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Espera a fila de rasterização esvaziar (medições começam com tudo carregado). */
  async whenIdle(timeoutMs = 30_000): Promise<boolean> {
    const until = performance.now() + timeoutMs;
    while (performance.now() < until) {
      if (!this.rasterQueue.length && !this.rasterActive.size && !this.inFlight && !this.dirty && !this.rafPending) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  // ---- exportação --------------------------------------------------------------------

  async exportImage(options: {
    size: ExportSizeRequest;
    format: ExportFormat;
    quality: number;
    working?: WorkingSpace;
    onProgress?: (progress: ExportProgress) => void;
    signal?: AbortSignal;
  }): Promise<ExportResult> {
    if (!this.doc) throw new Error("Nenhum documento aberto.");
    if (this.exporting) throw new Error("Já existe uma exportação em andamento.");
    const doc = this.doc;
    const pageIndex = this.pageIndex;
    const started = performance.now();
    const size = resolveExportSize(doc.width, doc.height, options.size);
    const caps = this.capabilities;
    const edge = Math.min(2048, Math.floor(Math.min(caps.maxTextureSize, caps.maxRenderbufferSize) / 1.5));
    const tiles = planTiles(size, edge);
    const scale = Math.max(size.scaleX, size.scaleY);
    const plan = buildRenderPlan(doc, pageIndex, { measureText: measureTextLayer });
    const layers = planLayers(plan.items);
    const working = options.working ?? this.effectiveWorking();
    const background: Background = options.format === "jpeg" ? { kind: "solid", color: EXPORT_BACKGROUND } : { kind: "transparent" };
    const ms = { total: 0, raster: 0, compose: 0, encode: 0 };
    const resolve = this.options.resolveAsset ?? (() => undefined);
    this.exporting = true;
    let uploaded: string[] = [];
    try {
      await this.backend.exportBegin(size.width, size.height);
      for (const tile of tiles) {
        if (options.signal?.aborted) throw new DOMException("Exportação cancelada.", "AbortError");
        options.onProgress?.({ tile: tile.index, tiles: tiles.length, phase: "rasterizando" });
        const rasterStart = performance.now();
        const keys = new Map<string, string>();
        // Meio pixel de folga: o filtro linear da borda do bloco enxerga o vizinho.
        const jobs = layers
          .map((item) => {
            const region = neededLocalRegion(item, tile.doc, 2 / scale);
            return { item, region: region && alignRegionToPixelGrid(region, item.transform, tile.doc, scale) };
          })
          .filter((job): job is { item: RenderLayerItem; region: Rect } => job.region !== null);
        for (let i = 0; i < jobs.length; i += 4) {
          const batch = jobs.slice(i, i + 4);
          const results = await Promise.all(batch.map((job) => rasterizeLayer(doc, pageIndex, job.item.id, job.region, scale, resolve, this.options.resolveBitmap)));
          results.forEach((result, j) => {
            const key = `x${tile.index}:${batch[j].item.id}`;
            this.backend.upload(key, result.bitmap, batch[j].region);
            keys.set(batch[j].item.id, key);
            uploaded.push(key);
          });
          if (options.signal?.aborted) throw new DOMException("Exportação cancelada.", "AbortError");
        }
        ms.raster += performance.now() - rasterStart;
        options.onProgress?.({ tile: tile.index, tiles: tiles.length, phase: "compondo" });
        const spec: FrameSpec = {
          items: planToFrame(plan.items, (_content, id) => keys.get(id) ?? null),
          view: tile.doc,
          width: tile.px.width,
          height: tile.px.height,
          working,
          output: "srgb",
          background,
        };
        const result = await this.backend.exportTile(spec, { x: tile.px.x, y: tile.px.y });
        ms.compose += result.ms;
        this.backend.drop(uploaded);
        uploaded = [];
      }
      options.onProgress?.({ tile: tiles.length - 1, tiles: tiles.length, phase: "codificando" });
      const end = await this.backend.exportEnd(options.format, options.quality);
      ms.encode = end.encodeMs;
      ms.total = performance.now() - started;
      return { blob: end.blob, size, tiles: tiles.length, ms, requestedType: `image/${options.format}` };
    } catch (error) {
      this.backend.drop(uploaded);
      this.backend.exportAbort();
      throw error;
    } finally {
      this.exporting = false;
      this.requestFrame();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.rasterQueue = [];
    this.backend.dispose();
    this.canvas.remove();
  }
}


/**
 * Harness do teste de GPU (tests/gpu/run.mjs): expõe funções no window para o Playwright
 * rodar o compositor WebGL2 e o motor completo num Chromium de verdade. Mesmo código do
 * Studio, sem tela de login.
 */
import { WebGL2Compositor } from "../../../src/lib/studio/render/webgl2/compositor.ts";
import { RenderEngine, type EngineFrameReport } from "../../../src/lib/studio/render/engine.ts";
import { buildStressDocument } from "../../../src/lib/studio/render/stress.ts";
import { planLayers } from "../../../src/lib/studio/render/plan.ts";
import type { ExportFormat } from "../../../src/lib/studio/render/worker/protocol.ts";
import { GOLDEN_TEXTURES, goldenScenes } from "../../golden/studio/scenes.ts";
import { renderPageSvg } from "../../../src/lib/scene/render.ts";
import { migrateSceneToStudio } from "../../../src/lib/studio/document/migrate.ts";
import { parseStudioDocument } from "../../../src/lib/studio/document/schema.ts";
import { OFFICIAL_SMKON_PRESETS } from "../../../src/lib/media/smart-banner-engine.ts";
import { OFFICIAL_POST_PRESETS } from "../../../src/lib/content/smart-post-generator.ts";
import { bannerConfigToScene } from "../../../src/lib/scene/templates/smkon-banner.ts";
import { postPackageToScene } from "../../../src/lib/scene/templates/smkon-post.ts";
import type { SceneDocument } from "../../../src/lib/scene/types.ts";

async function blobPixels(blob: Blob, width: number, height: number): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return ctx.getImageData(0, 0, width, height).data;
}

async function svgPixels(doc: SceneDocument): Promise<Uint8ClampedArray> {
  const url = URL.createObjectURL(new Blob([renderPageSvg(doc, { idPrefix: "ref" })], { type: "image/svg+xml" }));
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = new OffscreenCanvas(doc.width, doc.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, doc.width, doc.height);
  URL.revokeObjectURL(url);
  return ctx.getImageData(0, 0, doc.width, doc.height).data;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

let engine: RenderEngine | null = null;
const reports: EngineFrameReport[] = [];

const api = {
  golden() {
    const canvas = document.createElement("canvas");
    const compositor = new WebGL2Compositor(canvas);
    for (const [key, tex] of GOLDEN_TEXTURES) compositor.uploadTexture(key, tex, tex.region, { nearest: true });
    const scenes = goldenScenes().map((scene) => {
      const { pixels, working } = compositor.renderToPixels(scene.spec);
      return { name: scene.name, working, pixels: Array.from(pixels) };
    });
    // Cache do fundo: mesma imagem sem cache, com cache montado e com cache reaproveitado.
    const cache = goldenScenes()
      .filter((scene) => scene.spec.items.length >= 2)
      .map((scene, index) => {
        const spec = { ...scene.spec, items: [...scene.spec.items, { kind: "layer" as const, id: "topo", key: "chip", transform: [1, 0, 0, 1, 15, 9] as const, opacity: 0.8, blend: "overlay" as const }] };
        const plain = compositor.renderToPixels(spec).pixels;
        const cached = { ...spec, cacheBelow: { count: scene.spec.items.length, token: `t${index}` } };
        const miss = compositor.renderToPixels(cached);
        const hit = compositor.renderToPixels(cached);
        let maxDiff = 0;
        for (let i = 0; i < plain.length; i++) maxDiff = Math.max(maxDiff, Math.abs(plain[i] - miss.pixels[i]), Math.abs(plain[i] - hit.pixels[i]));
        return { name: scene.name, maxDiff, hitUsedCache: hit.stats.cachedItems === scene.spec.items.length, missUsedCache: miss.stats.cachedItems > 0 };
      });
    const capabilities = compositor.capabilities;
    compositor.dispose();
    return { capabilities, scenes, cache };
  },

  async open(options: { layers: number; worker: boolean; cssWidth: number; dpr: number }) {
    engine?.dispose();
    reports.length = 0;
    const host = document.getElementById("host")!;
    const doc = buildStressDocument(options.layers);
    const cssHeight = Math.round((options.cssWidth * doc.height) / doc.width);
    host.style.width = `${options.cssWidth}px`;
    host.style.height = `${cssHeight}px`;
    const started = performance.now();
    engine = await RenderEngine.create({ host, preferWorker: options.worker, onFrame: (r) => reports.push(r), onError: (m) => console.error(m) });
    engine.setDocument(doc);
    engine.resize(options.cssWidth, cssHeight, options.dpr);
    const idle = await engine.whenIdle(60_000);
    return {
      mode: engine.mode,
      capabilities: engine.capabilities,
      crossOriginIsolated: self.crossOriginIsolated,
      layers: engine.currentPlan?.layerCount,
      groups: engine.currentPlan?.isolatedGroups,
      firstFullFrameMs: performance.now() - started,
      idle,
      textures: reports.at(-1)?.textureCount,
      textureBytes: reports.at(-1)?.textureBytes,
      pixel: [reports.at(-1)?.pixelWidth, reports.at(-1)?.pixelHeight],
    };
  },

  /** Arrasta a camada do meio em círculo durante `seconds` e mede os quadros entregues. */
  async drag(seconds: number) {
    if (!engine) throw new Error("Motor não aberto.");
    const layers = planLayers(engine.currentPlan!.items);
    const target = layers[Math.floor(layers.length / 2)];
    const start = engine.layer(target.id)!;
    reports.length = 0;
    engine.setInteracting(true);
    const t0 = performance.now();
    let ticks = 0;
    await new Promise<void>((resolve) => {
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= seconds) return resolve();
        ticks++;
        engine!.updateLayer(target.id, { x: Math.round(start.x + 200 * Math.cos(t * 3)), y: Math.round(start.y + 200 * Math.sin(t * 3)) });
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const elapsed = (performance.now() - t0) / 1000;
    engine.setInteracting(false);
    await engine.whenIdle();
    const latency = reports.map((r) => r.latencyMs);
    const gpu = reports.map((r) => r.gpuMs).filter((v): v is number => typeof v === "number");
    const scales = reports.map((r) => r.renderScale);
    return {
      layer: target.id,
      seconds: elapsed,
      rafTicks: ticks,
      framesDelivered: reports.length,
      fps: reports.length / elapsed,
      rafFps: ticks / elapsed,
      latencyP50: percentile(latency, 50),
      latencyP95: percentile(latency, 95),
      cpuP50: percentile(reports.map((r) => r.cpuMs), 50),
      gpuP50: gpu.length ? percentile(gpu, 50) : null,
      gpuP95: gpu.length ? percentile(gpu, 95) : null,
      minRenderScale: Math.min(...scales),
      cachedItemsP50: percentile(reports.map((r) => r.cachedItems), 50),
      topLevelItems: engine.currentPlan!.items.length,
      blendCopiesPerFrame: reports.at(-1)?.blendCopies,
      groupsPerFrame: reports.at(-1)?.groups,
    };
  },

  async exportImage(longEdge: number, format: ExportFormat) {
    if (!engine) throw new Error("Motor não aberto.");
    const heapBefore = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
    const result = await engine.exportImage({ size: { mode: "long-edge", pixels: longEdge }, format, quality: 0.92 });
    const heapAfter = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
    const bitmap = await createImageBitmap(result.blob);
    const probe = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return { ...result.size, tiles: result.tiles, ms: result.ms, bytes: result.blob.size, type: result.blob.type, decoded: probe, heapBefore, heapAfter };
  },

  /**
   * Fidelidade com o renderizador atual: cada template oficial composto pelo motor (1×, sRGB)
   * contra o mesmo documento desenhado pelo SVG do editor v1 (src/lib/scene/render.ts).
   */
  async parity() {
    const docs: Array<[string, SceneDocument]> = [];
    for (const [name, preset] of Object.entries(OFFICIAL_SMKON_PRESETS)) docs.push([`banner ${name}`, bannerConfigToScene(preset)]);
    for (const [name, post] of Object.entries(OFFICIAL_POST_PRESETS)) docs.push([`post ${name}`, postPackageToScene(post)]);
    const host = document.getElementById("host")!;
    const rows = [];
    for (const [name, v1] of docs) {
      host.style.width = `${v1.width / 2}px`;
      host.style.height = `${v1.height / 2}px`;
      const local = await RenderEngine.create({ host, preferWorker: true });
      local.setDocument(migrateSceneToStudio(v1));
      local.resize(v1.width / 2, v1.height / 2, 1);
      const result = await local.exportImage({ size: { mode: "scale", scale: 1 }, format: "png", quality: 1, working: "srgb" });
      local.dispose();
      const a = await blobPixels(result.blob, v1.width, v1.height);
      const b = await svgPixels(v1);
      let sum = 0;
      let over16 = 0;
      let max = 0;
      for (let i = 0; i < a.length; i += 4) {
        let px = 0;
        for (let c = 0; c < 4; c++) {
          const d = Math.abs(a[i + c] - b[i + c]);
          sum += d;
          px = Math.max(px, d);
        }
        max = Math.max(max, px);
        if (px > 16) over16++;
      }
      const pixels = a.length / 4;
      rows.push({ name, size: `${v1.width}×${v1.height}`, meanDiff: sum / a.length, pctOver16: (100 * over16) / pixels, maxDiff: max });
    }
    return rows;
  },

  /** Foto 8K (7680×4320) como camada de imagem: abrir, exportar em 8K e conferir a cor no centro. */
  async photo8k() {
    const w = 7680;
    const h = 4320;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, "#ff0000");
    gradient.addColorStop(1, "#0000ff");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    const bitmap = await createImageBitmap(canvas);
    const assetId = crypto.randomUUID();
    const doc = parseStudioDocument({ schema: 2, kind: "image", width: 1080, height: 1350, pages: [{ id: "p", nodes: [{ id: "foto", type: "image", assetId, x: 0, y: 0, width: 1080, height: 1350, fit: "cover" }] }] });
    const host = document.getElementById("host")!;
    host.style.width = "540px";
    host.style.height = "675px";
    const started = performance.now();
    const local = await RenderEngine.create({ host, preferWorker: true, resolveBitmap: (id) => (id === assetId ? bitmap : undefined) });
    local.setDocument(doc);
    local.resize(540, 675, 1);
    await local.whenIdle();
    const openMs = performance.now() - started;
    const result = await local.exportImage({ size: { mode: "long-edge", pixels: 8192 }, format: "png", quality: 1 });
    local.dispose();
    bitmap.close();
    const out = await createImageBitmap(result.blob);
    const probe = new OffscreenCanvas(1, 1).getContext("2d")!;
    probe.drawImage(out, Math.floor(out.width / 2), Math.floor(out.height / 2), 1, 1, 0, 0, 1, 1);
    const center = Array.from(probe.getImageData(0, 0, 1, 1).data);
    const size = [out.width, out.height];
    out.close();
    return { source: [w, h], openMs, export: { size, tiles: result.tiles, ms: result.ms, bytes: result.blob.size }, center };
  },

  close() {
    engine?.dispose();
    engine = null;
  },
};

(window as unknown as { smkonGpu: typeof api }).smkonGpu = api;
document.body.dataset.ready = "1";

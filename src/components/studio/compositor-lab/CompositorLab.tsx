"use client";

/**
 * Motor de render do Content Studio (M1): palco WebGL2 com o documento v2, edição direta de
 * camadas (arrastar, modo de mesclagem, opacidade, giro), gestão de cor, medição de
 * desempenho na máquina de quem usa e exportação em blocos até 8K.
 *
 * Carregado só no navegador (next/dynamic com ssr:false; CLIENT_ONLY_STUDIO_MODULES no Vite).
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OFFICIAL_SMKON_PRESETS } from "@/lib/media/smart-banner-engine";
import { OFFICIAL_POST_PRESETS } from "@/lib/content/smart-post-generator";
import { bannerConfigToScene } from "@/lib/scene/templates/smkon-banner";
import { postPackageToScene } from "@/lib/scene/templates/smkon-post";
import { flattenLayers, parseStudioDocument } from "@/lib/studio/document/schema";
import { migrateSceneToStudio } from "@/lib/studio/document/migrate";
import { BLEND_MODES, type BlendMode, type StudioDocument, type StudioLayer, type StudioNode } from "@/lib/studio/document/types";
import { BLEND_MODE_LABEL } from "@/lib/studio/render/blend";
import type { OutputColorSpace, WorkingSpace } from "@/lib/studio/render/color";
import { RenderEngine, type EngineFrameReport, type ExportProgress, type ExportResult } from "@/lib/studio/render/engine";
import { buildStressDocument, STRESS_MAX_LAYERS, STRESS_MIN_LAYERS } from "@/lib/studio/render/stress";
import { formatBytes, MAX_EXPORT_EDGE, resolveExportSize, type ExportSizeRequest } from "@/lib/studio/render/tiles";
import type { ExportFormat } from "@/lib/studio/render/worker/protocol";
import { planLayers } from "@/lib/studio/render/plan";

type SourceId = "carga" | `banner:${string}` | `post:${string}`;

const SIZE_OPTIONS: Array<{ id: string; label: string; request: ExportSizeRequest }> = [
  { id: "1x", label: "1× (tamanho do documento)", request: { mode: "scale", scale: 1 } },
  { id: "2x", label: "2×", request: { mode: "scale", scale: 2 } },
  { id: "4k", label: "4K (3840 px no lado maior)", request: { mode: "long-edge", pixels: 3840 } },
  { id: "8k", label: `8K (${MAX_EXPORT_EDGE} px no lado maior)`, request: { mode: "long-edge", pixels: MAX_EXPORT_EDGE } },
];

const FORMAT_LABEL: Record<ExportFormat, string> = { png: "PNG (transparência)", jpeg: "JPG", webp: "WEBP" };

type DragBench = {
  id: number;
  label: string;
  layers: number;
  mode: string;
  seconds: number;
  fps: number;
  p95: number;
  gpuP50: number | null;
  gpuP95: number | null;
  minScale: number;
  pixels: string;
};

type LiveStats = { fps: number; latency: number; gpu: number | null; scale: number; textures: number; textureBytes: number; cached: number; pending: number; pixels: string };

function loadSource(source: SourceId, layers: number): StudioDocument {
  if (source === "carga") return buildStressDocument(layers);
  const [kind, key] = source.split(":") as ["banner" | "post", string];
  if (kind === "banner") return migrateSceneToStudio(bannerConfigToScene(OFFICIAL_SMKON_PRESETS[key]));
  return migrateSceneToStudio(postPackageToScene(OFFICIAL_POST_PRESETS[key]));
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function layerLabel(layer: StudioLayer): string {
  if (layer.name) return layer.name;
  if (layer.type === "text") return `“${layer.text.slice(0, 24)}”`;
  return layer.id;
}

const TYPE_LABEL: Record<StudioLayer["type"], string> = { text: "Texto", rect: "Forma", image: "Imagem", brand: "Marca" };

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function insertImageLayer(doc: StudioDocument, assetId: string, image: { width: number; height: number }): StudioDocument {
  const s = Math.min(1, (doc.width * 0.8) / image.width, (doc.height * 0.8) / image.height);
  const width = Math.max(1, Math.round(image.width * s));
  const height = Math.max(1, Math.round(image.height * s));
  const used = new Set(flattenLayers(doc.pages[0].nodes).map((layer) => layer.id));
  let n = 1;
  while (used.has(`foto-${n}`)) n++;
  const layer: StudioNode = { id: `foto-${n}`, type: "image", name: `Foto ${n}`, assetId, x: Math.round((doc.width - width) / 2), y: Math.round((doc.height - height) / 2), width, height, fit: "contain" };
  const pages = doc.pages.map((page, index) => (index === 0 ? { ...page, nodes: [...page.nodes, layer] } : page));
  return parseStudioDocument({ ...doc, pages });
}

export function CompositorLab() {
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const outlineRef = useRef<SVGPolygonElement>(null);
  const engineRef = useRef<RenderEngine | null>(null);
  const bitmapsRef = useRef(new Map<string, ImageBitmap>());
  const framesRef = useRef<EngineFrameReport[]>([]);
  /** Instante de chegada de cada quadro (FPS do último segundo). */
  const stampsRef = useRef<number[]>([]);
  const benchFramesRef = useRef<EngineFrameReport[] | null>(null);
  const dragRef = useRef<{ id: string; pointer: number; start: { x: number; y: number }; origin: { x: number; y: number } } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [status, setStatus] = useState<"iniciando" | "pronto" | "erro">("iniciando");
  const [fatal, setFatal] = useState("");
  const [notice, setNotice] = useState("");
  const [source, setSource] = useState<SourceId>("carga");
  const [stressLayers, setStressLayers] = useState(50);
  const [doc, setDoc] = useState<StudioDocument | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [working, setWorking] = useState<WorkingSpace>("srgb");
  const [output, setOutput] = useState<OutputColorSpace>("srgb");
  const [checker, setChecker] = useState(true);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [live, setLive] = useState<LiveStats | null>(null);
  const [benches, setBenches] = useState<DragBench[]>([]);
  const [benchRunning, setBenchRunning] = useState(false);
  const [sizeId, setSizeId] = useState("1x");
  const [format, setFormat] = useState<ExportFormat>("png");
  const [quality, setQuality] = useState(92);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<(ExportResult & { filename: string }) | null>(null);
  const [exportError, setExportError] = useState("");
  // Componente só de navegador (ssr:false): window existe no primeiro render.
  const [isolated] = useState<boolean>(() => window.crossOriginIsolated === true);
  /** Mesmo motor do ref, em estado para a interface reagir quando ele fica pronto. */
  const [engine, setEngine] = useState<RenderEngine | null>(null);
  /** Versão do plano: muda a cada edição sincronizada (avisos, contagem de camadas). */
  const [planInfo, setPlanInfo] = useState<{ layerCount: number; isolatedGroups: number; warnings: string[] } | null>(null);

  const capabilities = status === "pronto" ? engine?.capabilities : undefined;
  const layers = useMemo(() => (doc ? flattenLayers(doc.pages[0].nodes) : []), [doc]);
  const selected = layers.find((layer) => layer.id === selectedId) ?? null;
  const plan = planInfo;

  // ---- motor ----------------------------------------------------------------------------

  /** Abre um documento no motor (troca de documento ou de quantidade de camadas da cena de carga). */
  const openDocument = useCallback((next: StudioDocument) => {
    engineRef.current?.setDocument(next);
    setDoc(next);
    setPlanInfo(engineRef.current?.currentPlan ?? null);
    setSelectedId(null);
    setExportResult(null);
  }, []);

  const updateOutline = useCallback(() => {
    const polygon = outlineRef.current;
    const current = engineRef.current;
    if (!polygon || !current) return;
    const id = dragRef.current?.id ?? polygon.dataset.layer;
    const points = id ? current.outline(id) : null;
    polygon.setAttribute("points", points ? points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") : "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    const bitmaps = bitmapsRef.current;
    RenderEngine.create({
      host,
      resolveBitmap: (assetId) => bitmaps.get(assetId),
      onFrame: (report) => {
        framesRef.current.push(report);
        if (framesRef.current.length > 240) framesRef.current.splice(0, 120);
        stampsRef.current.push(performance.now());
        if (stampsRef.current.length > 600) stampsRef.current.splice(0, 300);
        benchFramesRef.current?.push(report);
        updateOutline();
      },
      onError: (message) => setNotice(message),
    })
      .then((created) => {
        if (cancelled) {
          created.dispose();
          return;
        }
        engineRef.current = created;
        setEngine(created);
        setStatus("pronto");
        openDocument(loadSource("carga", 50));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStatus("erro");
        setFatal(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
      for (const bitmap of bitmaps.values()) bitmap.close();
      bitmaps.clear();
    };
  }, [updateOutline, openDocument]);

  useEffect(() => {
    engineRef.current?.setWorkingSpace(working);
  }, [working, status]);

  useEffect(() => {
    engineRef.current?.setOutput(output);
  }, [output, status]);

  useEffect(() => {
    engineRef.current?.setBackground(checker ? { kind: "checker", size: 8 } : { kind: "transparent" });
  }, [checker, status]);

  // Palco com a proporção do documento, no maior tamanho que cabe.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !doc) return;
    const fit = () => {
      const available = stage.clientWidth;
      const maxHeight = Math.max(240, window.innerHeight * 0.72);
      let width = available;
      let height = (width * doc.height) / doc.width;
      if (height > maxHeight) {
        height = maxHeight;
        width = (height * doc.width) / doc.height;
      }
      setStageSize({ width: Math.floor(width), height: Math.floor(height) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [doc]);

  useEffect(() => {
    if (!stageSize.width) return;
    engineRef.current?.resize(stageSize.width, stageSize.height, window.devicePixelRatio || 1);
    requestAnimationFrame(updateOutline);
  }, [stageSize, status, updateOutline]);

  useEffect(() => {
    if (outlineRef.current) outlineRef.current.dataset.layer = selectedId ?? "";
    updateOutline();
  }, [selectedId, doc, updateOutline]);

  // Painel ao vivo: 4 atualizações por segundo, a partir dos quadros do último segundo.
  useEffect(() => {
    const timer = setInterval(() => {
      const frames = framesRef.current;
      const last = frames.at(-1);
      if (!last) return;
      const now = performance.now();
      setLive({
        fps: stampsRef.current.filter((t) => now - t <= 1000).length,
        latency: last.latencyMs,
        gpu: last.gpuMs,
        scale: last.renderScale,
        textures: last.textureCount,
        textureBytes: last.textureBytes,
        cached: last.cachedItems,
        pending: last.pendingRasters,
        pixels: `${last.pixelWidth}×${last.pixelHeight}`,
      });
    }, 250);
    return () => clearInterval(timer);
  }, []);

  const syncDoc = useCallback(() => {
    const current = engineRef.current?.document;
    if (!current) return;
    try {
      setDoc(parseStudioDocument(current));
      setPlanInfo(engineRef.current?.currentPlan ?? null);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const patchSelected = useCallback(
    (patch: Partial<Pick<StudioLayer, "x" | "y" | "rotation" | "opacity" | "hidden">> & { blendMode?: BlendMode }, id = selectedId) => {
      if (!id) return;
      engineRef.current?.updateLayer(id, patch);
      syncDoc();
    },
    [selectedId, syncDoc],
  );

  // ---- interação no palco ------------------------------------------------------------

  function localPoint(event: React.PointerEvent): { x: number; y: number } {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const current = engineRef.current;
    if (!current || event.button !== 0) return;
    event.currentTarget.focus();
    const point = localPoint(event);
    const id = current.hitTest(point);
    setSelectedId(id);
    if (!id) return;
    const layer = current.layer(id);
    if (!layer) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id, pointer: event.pointerId, start: current.cssToDoc(point), origin: { x: layer.x, y: layer.y } };
    current.setInteracting(true);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const current = engineRef.current;
    if (!drag || !current || drag.pointer !== event.pointerId) return;
    const now = current.cssToDoc(localPoint(event));
    current.updateLayer(drag.id, { x: Math.round(drag.origin.x + now.x - drag.start.x), y: Math.round(drag.origin.y + now.y - drag.start.y) });
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    dragRef.current = null;
    engineRef.current?.setInteracting(false);
    syncDoc();
  }

  function onStageKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!selected) return;
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      patchSelected({ x: selected.x + move[0], y: selected.y + move[1] });
    } else if (event.key === "Escape") setSelectedId(null);
  }

  // ---- medição -----------------------------------------------------------------------

  async function runDragBench() {
    const current = engineRef.current;
    if (!current || !current.currentPlan || benchRunning) return;
    const items = planLayers(current.currentPlan.items).filter((item) => !item.layer.locked);
    const target = (selectedId && items.find((item) => item.id === selectedId)) || items[Math.floor(items.length / 2)];
    if (!target) return;
    setBenchRunning(true);
    setNotice("");
    await current.whenIdle();
    const origin = { x: target.layer.x, y: target.layer.y };
    const frames: EngineFrameReport[] = [];
    benchFramesRef.current = frames;
    current.setInteracting(true);
    const seconds = 5;
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= seconds) return resolve();
        current.updateLayer(target.id, { x: Math.round(origin.x + 160 * Math.cos(t * 3)), y: Math.round(origin.y + 160 * Math.sin(t * 3)) });
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const elapsed = (performance.now() - t0) / 1000;
    benchFramesRef.current = null;
    current.setInteracting(false);
    current.updateLayer(target.id, origin);
    syncDoc();
    const gpu = frames.map((f) => f.gpuMs).filter((v): v is number => typeof v === "number");
    const intervals = frames.map((f) => f.latencyMs);
    const last = frames.at(-1);
    setBenches((list) => [
      {
        id: Date.now(),
        label: layerLabel(target.layer),
        layers: current.currentPlan?.layerCount ?? 0,
        mode: current.mode === "worker" ? "Worker" : "Thread principal",
        seconds: elapsed,
        fps: frames.length / elapsed,
        p95: percentile(intervals, 95),
        gpuP50: gpu.length ? percentile(gpu, 50) : null,
        gpuP95: gpu.length ? percentile(gpu, 95) : null,
        minScale: Math.min(...frames.map((f) => f.renderScale), 1),
        pixels: last ? `${last.pixelWidth}×${last.pixelHeight}` : "—",
      },
      ...list,
    ]);
    setBenchRunning(false);
  }

  // ---- exportação --------------------------------------------------------------------

  const sizeOption = SIZE_OPTIONS.find((option) => option.id === sizeId) ?? SIZE_OPTIONS[0];
  const exportSize = doc ? resolveExportSize(doc.width, doc.height, sizeOption.request) : null;

  async function runExport() {
    const current = engineRef.current;
    if (!current || !doc || progress) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setExportError("");
    setExportResult(null);
    setProgress({ tile: 0, tiles: 1, phase: "rasterizando" });
    try {
      const result = await current.exportImage({ size: sizeOption.request, format, quality: quality / 100, onProgress: setProgress, signal: controller.signal });
      const extension = result.blob.type === "image/jpeg" ? "jpg" : (result.blob.type.split("/")[1] ?? format);
      const filename = `smkon-${source.replace(/[^a-z0-9]+/gi, "-")}-${result.size.width}x${result.size.height}.${extension}`;
      downloadBlob(result.blob, filename);
      setExportResult({ ...result, filename });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") setExportError("Exportação cancelada.");
      else setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  }

  async function addImage(file: File) {
    const current = engineRef.current;
    if (!current || !doc) return;
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > MAX_EXPORT_EDGE || bitmap.height > MAX_EXPORT_EDGE) {
        bitmap.close();
        setNotice(`A imagem tem ${bitmap.width}×${bitmap.height} px; o limite do motor é ${MAX_EXPORT_EDGE} px por lado (8K).`);
        return;
      }
      const assetId = crypto.randomUUID();
      bitmapsRef.current.set(assetId, bitmap);
      const next = insertImageLayer(current.document ?? doc, assetId, bitmap);
      current.setDocument(next);
      setDoc(next);
      setPlanInfo(current.currentPlan);
      setSelectedId(flattenLayers(next.pages[0].nodes).at(-1)?.id ?? null);
      setNotice(`Imagem ${bitmap.width}×${bitmap.height} px adicionada (só nesta sessão; não vai para a biblioteca).`);
    } catch (error) {
      setNotice(`Não foi possível abrir a imagem: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ---- interface ---------------------------------------------------------------------

  const busy = status !== "pronto";

  return (
    <div className="motor">
      <header className="motor-header">
        <div>
          <p className="eyebrow">03 · Content Studio · Motor de render</p>
          <h1>Compositor WebGL2</h1>
          <p className="page-description">
            Camadas em textura na GPU, 16 modos de mesclagem em shader, luz linear opcional, saída sRGB ou Display P3 e exportação em blocos até 8K. As medições são da sua máquina.
          </p>
        </div>
        <div className="motor-header-actions">
          <Link className="link" href="/studio">Voltar ao Studio</Link>
        </div>
      </header>

      <div className="motor-caps" role="status" aria-live="polite">
        {status === "iniciando" ? <span className="badge">Iniciando a GPU…</span> : null}
        {status === "erro" ? <span className="badge badge-danger">WebGL2 indisponível</span> : null}
        {capabilities ? (
          <>
            <span className="badge badge-ok">WebGL2 · {engine?.mode === "worker" ? "Worker (OffscreenCanvas)" : "thread principal"}</span>
            <span className="badge" title={capabilities.renderer}>{capabilities.renderer.length > 48 ? `${capabilities.renderer.slice(0, 48)}…` : capabilities.renderer}</span>
            <span className={`badge ${capabilities.floatTargets ? "badge-ok" : "badge-warn"}`}>{capabilities.floatTargets ? "Acumulador meio-float" : "Sem meio-float (luz linear indisponível)"}</span>
            <span className={`badge ${capabilities.displayP3 ? "badge-ok" : "badge-warn"}`}>{capabilities.displayP3 ? "Display P3" : "Só sRGB"}</span>
            <span className="badge">Textura máx. {capabilities.maxTextureSize}px</span>
            <span className={`badge ${capabilities.timerQuery ? "badge-ok" : ""}`}>{capabilities.timerQuery ? "Tempo de GPU medido" : "Sem tempo de GPU"}</span>
            <span className={`badge ${isolated ? "badge-ok" : "badge-warn"}`}>{isolated ? "Isolado (COOP/COEP)" : "Sem isolamento de origem"}</span>
          </>
        ) : null}
      </div>

      {fatal ? (
        <p className="feedback feedback-error" role="alert">
          O motor não iniciou: {fatal} Use uma versão recente do Chrome, Edge, Firefox ou Safari com aceleração de hardware ligada.
        </p>
      ) : null}
      {notice ? (
        <p className="feedback feedback-info motor-notice" role="status">
          {notice}
        </p>
      ) : null}
      {plan?.warnings.length ? (
        <ul className="feedback feedback-info motor-notice" aria-label="Avisos do documento">
          {plan.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      <div className="motor-grid">
        <section className="motor-stage-wrap" aria-label="Palco">
          <div className="motor-toolbar">
            <label className="motor-field">
              <span>Documento</span>
              <select
                value={source}
                onChange={(event) => {
                  const next = event.target.value as SourceId;
                  setSource(next);
                  openDocument(loadSource(next, stressLayers));
                }}
                disabled={busy}
              >
                <option value="carga">Cena de carga (medição)</option>
                <optgroup label="Banners oficiais">
                  {Object.keys(OFFICIAL_SMKON_PRESETS).map((key) => (
                    <option key={key} value={`banner:${key}`}>{key}</option>
                  ))}
                </optgroup>
                <optgroup label="Posts oficiais">
                  {Object.keys(OFFICIAL_POST_PRESETS).map((key) => (
                    <option key={key} value={`post:${key}`}>{key}</option>
                  ))}
                </optgroup>
              </select>
            </label>
            {source === "carga" ? (
              <label className="motor-field motor-field-range">
                <span>Camadas: {stressLayers}</span>
                <input
                  type="range"
                  min={STRESS_MIN_LAYERS}
                  max={STRESS_MAX_LAYERS}
                  step={10}
                  value={stressLayers}
                  onChange={(event) => {
                    const count = Number(event.target.value);
                    setStressLayers(count);
                    openDocument(loadSource("carga", count));
                  }}
                  disabled={busy}
                />
              </label>
            ) : null}
            <label className="button button-secondary motor-file">
              Adicionar foto (até 8K)
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void addImage(file);
                }}
              />
            </label>
          </div>

          <div ref={stageRef} className="motor-stage-area">
            <div className="motor-stage" style={{ width: stageSize.width || undefined, height: stageSize.height || undefined }}>
              <div ref={hostRef} className="motor-canvas-host" />
              <svg className="motor-overlay" aria-hidden="true" width={stageSize.width} height={stageSize.height}>
                <polygon ref={outlineRef} className="motor-outline" points="" />
              </svg>
              <div
                className="motor-hit"
                role="application"
                aria-label="Palco do motor. Clique numa camada para selecionar e arraste para mover; com uma camada selecionada, as setas movem 1 px (Shift: 10 px) e Esc desmarca."
                tabIndex={0}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={onStageKey}
              />
            </div>
          </div>
          <p className="muted motor-hint">
            {doc ? `${doc.width}×${doc.height} · ${plan?.layerCount ?? 0} camadas · ${plan?.isolatedGroups ?? 0} grupos isolados` : "Carregando…"}
            {selected ? ` · selecionada: ${layerLabel(selected)}` : " · clique numa camada para selecionar"}
          </p>
        </section>

        <aside className="motor-side" aria-label="Painéis do motor">
          <section className="motor-panel" aria-labelledby="motor-layers-title">
            <h2 id="motor-layers-title">Camadas</h2>
            <ol className="motor-layers">
              {[...layers].reverse().map((layer) => (
                <li key={layer.id} className={layer.id === selectedId ? "selected" : undefined}>
                  <button type="button" className="motor-layer-name" onClick={() => setSelectedId(layer.id)} aria-pressed={layer.id === selectedId}>
                    <span className="motor-layer-type">{TYPE_LABEL[layer.type]}</span>
                    <span className="motor-layer-label">{layerLabel(layer)}</span>
                    <span className="motor-layer-blend">{layer.blendMode && layer.blendMode !== "normal" ? BLEND_MODE_LABEL[layer.blendMode] : ""}</span>
                  </button>
                  <button
                    type="button"
                    className="motor-layer-eye"
                    onClick={() => patchSelected({ hidden: !layer.hidden }, layer.id)}
                    aria-label={layer.hidden ? `Mostrar ${layerLabel(layer)}` : `Ocultar ${layerLabel(layer)}`}
                    aria-pressed={!layer.hidden}
                  >
                    {layer.hidden ? "Oculta" : "Visível"}
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="motor-panel" aria-labelledby="motor-props-title">
            <h2 id="motor-props-title">Camada selecionada</h2>
            {selected ? (
              <div className="motor-props">
                <label className="motor-field">
                  <span>Modo de mesclagem</span>
                  <select value={selected.blendMode ?? "normal"} onChange={(event) => patchSelected({ blendMode: event.target.value as BlendMode })}>
                    {BLEND_MODES.map((mode) => (
                      <option key={mode} value={mode}>{BLEND_MODE_LABEL[mode]}</option>
                    ))}
                  </select>
                </label>
                <label className="motor-field motor-field-range">
                  <span>Opacidade: {Math.round((selected.opacity ?? 1) * 100)}%</span>
                  <input type="range" min={0} max={100} value={Math.round((selected.opacity ?? 1) * 100)} onChange={(event) => patchSelected({ opacity: Number(event.target.value) / 100 })} />
                </label>
                <div className="motor-props-row">
                  <label className="motor-field">
                    <span>X</span>
                    <input type="number" value={selected.x} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && patchSelected({ x: event.target.valueAsNumber })} />
                  </label>
                  <label className="motor-field">
                    <span>Y</span>
                    <input type="number" value={selected.y} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && patchSelected({ y: event.target.valueAsNumber })} />
                  </label>
                  <label className="motor-field">
                    <span>Giro (°)</span>
                    <input type="number" min={-360} max={360} value={selected.rotation ?? 0} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && patchSelected({ rotation: event.target.valueAsNumber })} />
                  </label>
                </div>
                {selected.locked ? <p className="muted">Camada travada ({selected.locked === "brand" ? "marca" : "posição"}): não arrasta no palco.</p> : null}
              </div>
            ) : (
              <p className="muted">Nenhuma camada selecionada.</p>
            )}
          </section>

          <section className="motor-panel" aria-labelledby="motor-color-title">
            <h2 id="motor-color-title">Cor</h2>
            <fieldset className="motor-segmented">
              <legend>Mesclar em</legend>
              <label>
                <input type="radio" name="working" checked={working === "srgb"} onChange={() => setWorking("srgb")} /> sRGB (como CSS e Photoshop)
              </label>
              <label>
                <input type="radio" name="working" checked={working === "linear"} disabled={capabilities ? !capabilities.floatTargets : true} onChange={() => setWorking("linear")} /> Luz linear (gama 1,0)
              </label>
            </fieldset>
            <fieldset className="motor-segmented">
              <legend>Tela</legend>
              <label>
                <input type="radio" name="output" checked={output === "srgb"} onChange={() => setOutput("srgb")} /> sRGB
              </label>
              <label>
                <input type="radio" name="output" checked={output === "display-p3"} disabled={capabilities ? !capabilities.displayP3 : true} onChange={() => setOutput("display-p3")} /> Display P3
              </label>
            </fieldset>
            <label className="motor-check">
              <input type="checkbox" checked={checker} onChange={(event) => setChecker(event.target.checked)} /> Xadrez de transparência
            </label>
          </section>

          <section className="motor-panel" aria-labelledby="motor-perf-title">
            <h2 id="motor-perf-title">Desempenho</h2>
            <dl className="motor-stats">
              <div><dt>Quadros/s (último segundo)</dt><dd>{live ? (live.fps ? live.fps : "0 · parado, sem mudanças") : "—"}</dd></div>
              <div><dt>Quadro (envio→resposta)</dt><dd>{live ? `${live.latency.toFixed(1)} ms` : "—"}</dd></div>
              <div><dt>GPU</dt><dd>{live?.gpu != null ? `${live.gpu.toFixed(1)} ms` : "—"}</dd></div>
              <div><dt>Resolução</dt><dd>{live ? `${Math.round(live.scale * 100)}% · ${live.pixels}` : "—"}</dd></div>
              <div><dt>Texturas</dt><dd>{live ? `${live.textures} · ${formatBytes(live.textureBytes)}` : "—"}</dd></div>
              <div><dt>Cache do fundo</dt><dd>{live ? `${live.cached} itens` : "—"}</dd></div>
              <div><dt>Rasterizando</dt><dd>{live ? live.pending : "—"}</dd></div>
            </dl>
            <button type="button" className="button button-secondary" onClick={() => void runDragBench()} disabled={busy || benchRunning}>
              {benchRunning ? "Medindo arrasto (5 s)…" : "Medir arrasto (5 s)"}
            </button>
            {benches.length ? (
              <div className="motor-table-wrap">
                <table className="motor-table">
                  <caption className="muted">Arrasto automático em círculo; quadros entregues pela GPU.</caption>
                  <thead>
                    <tr>
                      <th scope="col">Camadas</th>
                      <th scope="col">FPS</th>
                      <th scope="col">p95</th>
                      <th scope="col">GPU p50/p95</th>
                      <th scope="col">Res. mín.</th>
                      <th scope="col">Onde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benches.map((bench) => (
                      <tr key={bench.id}>
                        <td>{bench.layers}</td>
                        <td>{bench.fps.toFixed(1)}</td>
                        <td>{bench.p95.toFixed(1)} ms</td>
                        <td>{bench.gpuP50 != null ? `${bench.gpuP50.toFixed(1)} / ${bench.gpuP95?.toFixed(1)} ms` : "—"}</td>
                        <td>{Math.round(bench.minScale * 100)}%</td>
                        <td>{bench.mode} · {bench.pixels}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          <section className="motor-panel" aria-labelledby="motor-export-title">
            <h2 id="motor-export-title">Exportar</h2>
            <label className="motor-field">
              <span>Tamanho</span>
              <select value={sizeId} onChange={(event) => setSizeId(event.target.value)}>
                {SIZE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
            <div className="motor-props-row">
              <label className="motor-field">
                <span>Formato</span>
                <select value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
                  {(Object.keys(FORMAT_LABEL) as ExportFormat[]).map((key) => (
                    <option key={key} value={key}>{FORMAT_LABEL[key]}</option>
                  ))}
                </select>
              </label>
              {format !== "png" ? (
                <label className="motor-field motor-field-range">
                  <span>Qualidade: {quality}</span>
                  <input type="range" min={40} max={100} value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                </label>
              ) : null}
            </div>
            {exportSize ? (
              <p className="muted">
                Saída {exportSize.width}×{exportSize.height} px · {formatBytes(exportSize.width * exportSize.height * 4)} na montagem
              </p>
            ) : null}
            {progress ? (
              <div className="motor-progress" role="status" aria-live="polite">
                <progress max={progress.tiles} value={progress.phase === "codificando" ? progress.tiles : progress.tile} />
                <span>
                  {progress.phase === "codificando" ? "Codificando o arquivo…" : `Bloco ${progress.tile + 1} de ${progress.tiles}: ${progress.phase}…`}
                </span>
                <button type="button" className="button button-ghost" onClick={() => abortRef.current?.abort()}>
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" className="button button-primary" onClick={() => void runExport()} disabled={busy || !doc}>
                Exportar {format.toUpperCase()}
              </button>
            )}
            {exportError ? <p className="feedback feedback-error" role="alert">{exportError}</p> : null}
            {exportResult ? (
              <div className="feedback feedback-ok" role="status">
                <p>
                  {exportResult.filename} · {exportResult.size.width}×{exportResult.size.height} · {formatBytes(exportResult.blob.size)} · {exportResult.tiles} bloco(s)
                </p>
                <p className="muted">
                  Total {(exportResult.ms.total / 1000).toFixed(2)} s · rasterização {(exportResult.ms.raster / 1000).toFixed(2)} s · composição {(exportResult.ms.compose / 1000).toFixed(2)} s · codificação{" "}
                  {(exportResult.ms.encode / 1000).toFixed(2)} s
                </p>
                {exportResult.blob.type !== exportResult.requestedType ? (
                  <p className="muted">Este navegador não codifica {exportResult.requestedType}; o arquivo saiu como {exportResult.blob.type}.</p>
                ) : null}
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

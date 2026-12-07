"use client";

/**
 * Editor do Content Studio PRO — workspace profissional (Marco M2).
 *
 * Sobre o motor WebGL2 do M1 (RenderEngine): matriz única tela ↔ canvas (viewport.ts), zoom
 * ancorado no cursor (Ctrl/⌘/Alt + roda, pinça do trackpad e da tela, gestos do Safari), pan
 * com Espaço, botão do meio, roda ou Mão; réguas, guias, encaixe inteligente com medidas;
 * painéis encaixáveis; paleta de comandos (Ctrl+K); atalhos personalizáveis; menus de
 * contexto; histórico visual ilimitado por comandos; autosave e versões no IndexedDB.
 *
 * Só existe no navegador: entra por next/dynamic com ssr:false (StudioWorkspaceLoader) e está
 * em CLIENT_ONLY_STUDIO_MODULES no vite.config.ts (ADR-002).
 */
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { parseStudioDocument } from "@/lib/studio/document/schema";
import { parseStudioJson, serializeStudioDocument } from "@/lib/studio/document/migrate";
import type { StudioDocument, StudioNode } from "@/lib/studio/document/types";
import { assertStudioLocksRespected } from "@/lib/studio/document/locks";
import { cloneWithNewIds, findNode, locateNode, pageNodes, siblingsOf, uniqueNodeId } from "@/lib/studio/document/tree";
import { insertNodeCommand, patchFromDoc, removeNodeCommand, reorderNodeCommand, replaceDocumentCommand, type NodeFields, type StudioCommand } from "@/lib/studio/commands/commands";
import { canRedo, canUndo, createHistory, execute, jumpTo, redo, undo, type CommandHistory } from "@/lib/studio/commands/history";
import type { Point, Rect } from "@/lib/studio/render/affine";
import { RenderEngine } from "@/lib/studio/render/engine";
import { formatBytes } from "@/lib/studio/render/tiles";
import {
  canvasPlacement,
  clampPan,
  fitViewport,
  formatZoom,
  panBy,
  parseZoomInput,
  screenToCanvas,
  steppedZoom,
  wheelZoomFactor,
  zoomAt,
  ZOOM_STEPS,
  type Size,
  type Viewport,
} from "@/lib/studio/workspace/viewport";
import type { Guide } from "@/lib/studio/workspace/rulers";
import { measureGaps, snapMove } from "@/lib/studio/workspace/snapping";
import { ACTIONS, buildKeymap, bindingsFor, eventCombo, formatCombo, sanitizeOverrides, type ActionId, type ShortcutOverrides } from "@/lib/studio/workspace/shortcuts";
import { DEFAULT_DOCK, movePanel, PANEL_IDS, PANEL_TITLE, sanitizeDock, sidePanels, toggleCollapsed, type DockLayout, type DockSide, type PanelId } from "@/lib/studio/workspace/dock";
import { documentFromSource, sourceLabel, sourceOptions } from "@/lib/studio/workspace/sources";
import * as storage from "@/lib/studio/workspace/storage";
import { AUTOSAVE_DELAY_MS, formatVersionTime, mergeVersions, shouldAutoVersion, type VersionMeta } from "@/lib/studio/workspace/versions";
import { CloudSync, lineageAfterSync, type SyncStatus, type TabLineage } from "@/lib/studio/cloud/sync";
import { canArchiveCloud, canWriteCloud, type CloudApi, type CloudProject, type CloudProjectMeta } from "@/lib/studio/cloud/types";
import { LICENSE_STATUS_LABEL } from "@/lib/media/types";
import { documentAssetIds, imageLayerFor, imageLayersUsing } from "@/lib/studio/media/assets";
import { fetchImageBitmap, MediaBitmapCache } from "@/lib/studio/media/cache";
import { SIGNED_URL_TTL_SECONDS, type MediaApi } from "@/lib/studio/media/types";
import { CloudChip, ConflictPanel } from "./CloudParts";
import { MediaLibraryDialog, type PickedLibraryImage } from "./MediaLibraryDialog";
import { CommandPalette, type PaletteItem } from "./CommandPalette";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { ProjectsDialog, type ProjectsCloud } from "./ProjectsDialog";
import { WorkspaceOverlay, type OverlayHandle } from "./WorkspaceOverlay";
import { WorkspaceRulers, type RulersHandle } from "./WorkspaceRulers";
import { HistoryPanel, LayersPanel, nodeLabel, PropertiesPanel, VersionsPanel } from "./panels";
import { WsIcon } from "./icons";

type Tool = "move" | "hand" | "zoom" | "text" | "rect";

const TOOLS: Array<{ id: Tool; label: string; action: ActionId; icon: string }> = [
  { id: "move", label: "Mover", action: "tool.move", icon: "move" },
  { id: "hand", label: "Mão", action: "tool.hand", icon: "hand" },
  { id: "zoom", label: "Zoom (Alt: afastar)", action: "tool.zoom", icon: "zoom" },
  { id: "text", label: "Texto", action: "tool.text", icon: "text" },
  { id: "rect", label: "Retângulo", action: "tool.rect", icon: "rect" },
];

const LOCAL = { last: "smkon.studio.ultimoProjeto", dock: "smkon.studio.docas", shortcuts: "smkon.studio.atalhos", display: "smkon.studio.exibir" } as const;

type Display = { rulers: boolean; guides: boolean; snap: boolean };
type Project = { id: string; name: string; createdAt?: number };
type SaveState = { state: "ocioso" | "salvando" | "salvo" | "erro"; at?: number; ms?: number; bytes?: number; message?: string };

type Gesture =
  | { kind: "pan"; pointer: number; start: Point; startVp: Viewport }
  | { kind: "move"; pointer: number; id: string; startDoc: Point; origin: Point; box0: Rect; others: Rect[]; moved: boolean; last: Point }
  | { kind: "rect"; pointer: number; startDoc: Point; draft: Rect | null }
  | { kind: "guide"; pointer: number; guide: Guide; isNew: boolean }
  | { kind: "pinch"; startDist: number; startMid: Point; startVp: Viewport };

function readLocal<T>(key: string, sanitize: (value: unknown) => T, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? sanitize(JSON.parse(raw)) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento cheio ou bloqueado: preferências ficam só na sessão.
  }
}

function sanitizeDisplay(value: unknown): Display {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return { rulers: raw.rulers !== false, guides: raw.guides !== false, snap: raw.snap !== false };
}

function slug(text: string): string {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "smkon"
  );
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

const validate = (doc: StudioDocument) => parseStudioDocument(doc);

/**
 * `canEditBrand`: owner/admin do workspace (camadas de marca e destravar posição), como no editor v1.
 * `cloud`: nuvem do workspace (M2.2). Sem ela (sem sessão), o editor fica só no navegador.
 */
export function StudioWorkspace({ canEditBrand, cloud = null, media = null }: { canEditBrand: boolean; cloud?: CloudApi | null; media?: MediaApi | null }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<RenderEngine | null>(null);
  const overlayRef = useRef<OverlayHandle>(null);
  const rulersRef = useRef<RulersHandle>(null);
  const cursorRef = useRef<HTMLSpanElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const projectIdRef = useRef<string | null>(null);
  const openMenuRef = useRef<((x: number, y: number, targetId: string | null) => void) | null>(null);
  const touchesRef = useRef(new Map<number, Point>());
  const stampsRef = useRef<number[]>([]);
  const interactTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fitNext = useRef(true);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedRef = useRef<{ doc: StudioDocument | null; guides: Guide[] | null; name: string | null }>({ doc: null, guides: null, name: null });
  const versionClock = useRef<{ lastAt: number | null; changed: boolean }>({ lastAt: null, changed: false });
  const syncRef = useRef<CloudSync | null>(null);
  /** Linhagem do documento desta aba (o IndexedDB é compartilhado com outras abas). */
  const tabRef = useRef<TabLineage | null>(null);
  const applyRemoteRef = useRef<(id: string, remote: CloudProject) => void>(() => undefined);
  const versionsTicket = useRef(0);
  const refreshVersionsRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  const cloudWrite = cloud ? canWriteCloud(cloud.session.role) : false;
  /** Bitmaps da biblioteca (M2.3); o motor lê daqui ao rasterizar camadas de imagem. */
  const mediaRef = useRef<MediaBitmapCache | null>(null);

  const [status, setStatus] = useState<"iniciando" | "pronto" | "erro">("iniciando");
  const [fatal, setFatal] = useState("");
  const [history, setHistory] = useState<CommandHistory | null>(null);
  const historyRef = useRef(history);
  const [pageIndex, setPageIndex] = useState(0);
  const [project, setProject] = useState<Project | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [viewport, setViewport] = useState<Viewport>({ zoom: 1, x: 0, y: 0 });
  const viewportRef = useRef(viewport);
  const [area, setArea] = useState<Size>({ width: 0, height: 0 });
  const areaSizeRef = useRef(area);
  const [tool, setTool] = useState<Tool>("move");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [display, setDisplay] = useState<Display>(() => readLocal(LOCAL.display, sanitizeDisplay, { rulers: true, guides: true, snap: true }));
  const [dock, setDock] = useState<DockLayout>(() => readLocal(LOCAL.dock, sanitizeDock, DEFAULT_DOCK));
  const [overrides, setOverrides] = useState<ShortcutOverrides>(() => readLocal(LOCAL.shortcuts, sanitizeOverrides, {}));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; targetId: string | null; items: MenuItem[] } | null>(null);
  const [propError, setPropError] = useState("");
  const [notice, setNotice] = useState<{ kind: "info" | "erro"; text: string } | null>(null);
  const [save, setSave] = useState<SaveState>({ state: "ocioso" });
  const [versions, setVersions] = useState<VersionMeta[] | null>(null);
  const [versionBusy, setVersionBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<SyncStatus | null>(null);
  const [pendingUids, setPendingUids] = useState<ReadonlySet<string>>(() => new Set());
  const [compare, setCompare] = useState<{ showing: "minha" | "nuvem"; busy: boolean; error: string }>({ showing: "minha", busy: false, error: "" });
  const [live, setLive] = useState<{ fps: number; mode: string } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [zoomText, setZoomText] = useState<string | null>(null);
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 760px)").matches);
  const [mobilePanel, setMobilePanel] = useState<PanelId | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [isMac] = useState(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent));
  const [isolated] = useState(() => window.crossOriginIsolated === true);

  const doc = history?.doc ?? null;
  const conflict = cloudStatus?.state === "conflito" ? cloudStatus.remote : null;
  const remoteDoc = useMemo(() => {
    if (!conflict) return null;
    try {
      return parseStudioJson(conflict.document);
    } catch {
      return null;
    }
  }, [conflict]);
  // Comparando no conflito: o canvas mostra a versão escolhida (só leitura).
  const shownDoc = conflict && compare.showing === "nuvem" && remoteDoc ? remoteDoc : doc;
  const nodes = useMemo(() => (doc ? (doc.pages[pageIndex]?.nodes ?? []) : []), [doc, pageIndex]);
  const selected = useMemo(() => (selectedId ? findNode(nodes, selectedId) : null), [nodes, selectedId]);
  const keymap = useMemo(() => buildKeymap(overrides), [overrides]);
  const docSize = useMemo<Size>(() => ({ width: shownDoc?.width ?? 1, height: shownDoc?.height ?? 1 }), [shownDoc?.width, shownDoc?.height]);
  const docSizeRef = useRef(docSize);
  // Valores mais recentes para os manipuladores de evento (atualizados antes da pintura).
  useLayoutEffect(() => {
    historyRef.current = history;
    viewportRef.current = viewport;
    areaSizeRef.current = area;
    docSizeRef.current = docSize;
  });
  const showRulers = display.rulers && !compact;
  const hint = useCallback((id: ActionId) => {
    const combo = bindingsFor(id, overrides)[0];
    return combo ? formatCombo(combo, isMac) : undefined;
  }, [overrides, isMac]);

  const say = useCallback((text: string, kind: "info" | "erro" = "info") => setNotice({ kind, text }), []);

  // ---- motor ------------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    RenderEngine.create({
      host,
      resolveBitmap: (assetId) => mediaRef.current?.get(assetId),
      onFrame: () => {
        stampsRef.current.push(performance.now());
        if (stampsRef.current.length > 400) stampsRef.current.splice(0, 200);
        overlayRef.current?.refresh();
        rulersRef.current?.refresh();
      },
      onError: (message) => say(message, "erro"),
    })
      .then((engine) => {
        if (cancelled) {
          engine.dispose();
          return;
        }
        engine.setBackground({ kind: "checker", size: 8 });
        engineRef.current = engine;
        setStatus("pronto");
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
    };
  }, [say]);

  useEffect(() => {
    const timer = setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const now = performance.now();
      const fps = stampsRef.current.filter((t) => now - t <= 1000).length;
      const mode = engine.mode === "worker" ? "Worker" : "thread principal";
      setLive((prev) => (prev && prev.fps === fps && prev.mode === mode ? prev : { fps, mode }));
    }, 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (shownDoc && status === "pronto") engineRef.current?.setDocument(shownDoc, Math.min(pageIndex, shownDoc.pages.length - 1));
  }, [shownDoc, pageIndex, status]);

  // ---- mídia da biblioteca (M2.3) -----------------------------------------------------------

  const [mediaCache, setMediaCache] = useState<MediaBitmapCache | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [placing, setPlacing] = useState<string | null>(null);

  useEffect(() => {
    if (!media) return;
    const cache = new MediaBitmapCache<ImageBitmap>({
      sign: (ids) => media.sign(ids),
      load: fetchImageBitmap,
      close: (bitmap) => bitmap.close(),
      // Bitmap chegou: só as camadas que usam essa mídia são rasterizadas de novo.
      onReady: (ids) => engineRef.current?.refreshAssets(ids),
    });
    mediaRef.current = cache;
    setMediaCache(cache);
    return () => {
      cache.dispose();
      if (mediaRef.current === cache) mediaRef.current = null;
      setMediaCache(null);
    };
  }, [media]);

  const subscribeMedia = useCallback((notify: () => void) => (mediaCache ? mediaCache.subscribe(notify) : () => undefined), [mediaCache]);
  const mediaRev = useSyncExternalStore(subscribeMedia, () => mediaCache?.revision ?? 0, () => 0);

  // Só os ids do documento aberto (e da versão da nuvem em comparação) são assinados e baixados.
  const wantedAssets = useMemo(() => {
    const ids = new Set<string>();
    if (doc) for (const id of documentAssetIds(doc)) ids.add(id);
    if (remoteDoc) for (const id of documentAssetIds(remoteDoc)) ids.add(id);
    return [...ids];
  }, [doc, remoteDoc]);
  useEffect(() => {
    mediaCache?.want(wantedAssets);
  }, [mediaCache, wantedAssets]);

  useLayoutEffect(() => {
    const engine = engineRef.current;
    if (!engine || !doc || area.width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    engine.setPlacement(canvasPlacement(viewport, area, docSize, dpr), dpr);
  }, [viewport, area, docSize, doc, status]);

  // Área de trabalho: tamanho e enquadramento inicial.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setArea(next);
      // Janela menor ou painel aberto: o documento continua na área.
      if (next.width > 0 && next.height > 0) setViewport((v) => clampPan(v, docSizeRef.current, next));
    });
    observer.observe(el);
    setArea({ width: el.clientWidth, height: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!fitNext.current || !doc || area.width <= 0 || area.height <= 0) return;
    fitNext.current = false;
    setViewport(fitViewport(docSize, area, compact ? 16 : 48));
  }, [doc, docSize, area, compact]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  useEffect(() => writeLocal(LOCAL.display, display), [display]);
  useEffect(() => writeLocal(LOCAL.dock, dock), [dock]);
  useEffect(() => writeLocal(LOCAL.shortcuts, overrides), [overrides]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.kind === "erro" ? 9000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const setView = useCallback((next: Viewport | ((v: Viewport) => Viewport)) => {
    setViewport((v) => clampPan(typeof next === "function" ? next(v) : next, docSizeRef.current, areaSizeRef.current));
  }, []);

  /** Interação contínua (roda, pinça): prévia leve e, 160 ms depois do último evento, quadro nítido. */
  const pulseInteracting = useCallback(() => {
    engineRef.current?.setInteracting(true);
    if (interactTimer.current) clearTimeout(interactTimer.current);
    interactTimer.current = setTimeout(() => engineRef.current?.setInteracting(false), 160);
  }, []);

  // ---- projeto, autosave e versões ----------------------------------------------------------

  const refreshVersions = useCallback(async (projectId: string) => {
    // Listas chegam fora de ordem (rede): só a pedida por último é aplicada.
    const ticket = ++versionsTicket.current;
    try {
      const [local, pending, remote] = await Promise.all([
        storage.listVersions(projectId),
        cloud ? storage.pendingVersionUids(projectId) : Promise.resolve(new Set<string>()),
        cloud ? cloud.listVersions(projectId).catch(() => null) : Promise.resolve(null),
      ]);
      // O usuário pode ter trocado de projeto enquanto a lista chegava.
      if (projectIdRef.current !== projectId || ticket !== versionsTicket.current) return;
      const fromCloud: VersionMeta[] = remote?.ok
        ? remote.versions.map((item) => ({ uid: item.id, savedAt: Date.parse(item.createdAt), kind: item.kind, label: item.label, bytes: item.bytes, local: false, cloud: true }))
        : [];
      const merged = mergeVersions(local, fromCloud);
      setVersions(merged);
      setPendingUids(pending);
      versionClock.current.lastAt = local[0]?.savedAt ?? null;
    } catch (error) {
      if (projectIdRef.current !== projectId) return;
      setVersions([]);
      say(`Versões indisponíveis: ${error instanceof Error ? error.message : String(error)}`, "erro");
    }
  }, [say, cloud]);
  refreshVersionsRef.current = refreshVersions;

  // ---- nuvem (M2.2) ---------------------------------------------------------------------------

  useEffect(() => {
    if (!cloud) return;
    const sync = new CloudSync({
      api: cloud,
      store: storage.syncStore,
      organizationId: cloud.session.organizationId,
      canWrite: canWriteCloud(cloud.session.role),
      now: Date.now,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      isOnline: () => navigator.onLine !== false,
      onStatus: (id, next) => {
        if (projectIdRef.current !== id) return;
        setCloudStatus(next);
        if (next.state === "sincronizado" && tabRef.current) tabRef.current = lineageAfterSync(tabRef.current, next.rev, next.version);
      },
      onRemoteNewer: (id, remote) => applyRemoteRef.current(id, remote),
      // Versões que estavam na fila subiram: atualiza as marcas do painel.
      onVersionsUploaded: (id) => {
        if (projectIdRef.current === id) void refreshVersionsRef.current(id);
      },
    });
    syncRef.current = sync;
    const onOnline = () => void sync.resumeAll();
    const onOffline = () => {
      const id = projectIdRef.current;
      if (id) sync.request(id, true);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void sync.resumeAll();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      sync.dispose();
      syncRef.current = null;
    };
  }, [cloud]);

  const openProject = useCallback(
    (next: { id: string; name: string; doc: StudioDocument; guides: Guide[]; createdAt?: number; rev?: number; cloudVersion?: number | null }, saved: boolean) => {
      setHistory(createHistory(next.doc, `Aberto: ${next.name}`));
      setProject({ id: next.id, name: next.name, createdAt: next.createdAt });
      setGuides(next.guides);
      setPageIndex(0);
      setSelectedId(null);
      setHoverId(null);
      setPropError("");
      setVersions(null);
      fitNext.current = true;
      savedRef.current = saved ? { doc: next.doc, guides: next.guides, name: next.name } : { doc: null, guides: null, name: null };
      versionClock.current = { lastAt: null, changed: false };
      projectIdRef.current = next.id;
      writeLocal(LOCAL.last, next.id);
      tabRef.current = saved && next.rev !== undefined ? { from: next.rev, rev: next.rev, cloudVersion: next.cloudVersion ?? null } : null;
      const sync = syncRef.current;
      // Conflito ou parada de quando este projeto foi deixado continuam valendo: mostra de novo.
      setCloudStatus(sync?.status(next.id) ?? null);
      setCompare({ showing: "minha", busy: false, error: "" });
      void refreshVersions(next.id);
      if (sync && saved) {
        // Nuvem mais nova sem nada pendente aqui: aplica; pendente: envia; nunca enviado: sobe agora.
        void sync.checkRemote(next.id, tabRef.current?.cloudVersion).then(() => {
          if (projectIdRef.current === next.id && !sync.status(next.id)) sync.request(next.id, true);
        });
      }
    },
    [refreshVersions],
  );

  const createProject = useCallback(
    (sourceId: string) => {
      try {
        const created = documentFromSource(sourceId);
        openProject({ id: crypto.randomUUID(), name: sourceLabel(sourceId), doc: created, guides: [] }, false);
        setProjectsOpen(false);
        say(`Projeto novo: ${sourceLabel(sourceId)}. Salvo automaticamente neste navegador${cloudWrite ? " e na nuvem do workspace" : ""}.`);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error), "erro");
      }
    },
    [openProject, say, cloudWrite],
  );

  // Abre o último projeto deste navegador ou cria um a partir do primeiro post oficial.
  useEffect(() => {
    if (status !== "pronto" || historyRef.current) return;
    let alive = true;
    const fallback = sourceOptions().find((option) => option.group === "Posts oficiais")?.id ?? "branco:feed-4x5";
    const lastId = readLocal<string | null>(LOCAL.last, (value) => (typeof value === "string" ? value : null), null);
    (async () => {
      if (lastId) {
        try {
          const stored = await storage.loadProject(lastId);
          if (stored && alive) {
            openProject(stored, true);
            return;
          }
        } catch (error) {
          if (alive) say(`Não foi possível abrir o último projeto: ${error instanceof Error ? error.message : String(error)}`, "erro");
        }
      }
      if (alive) createProject(fallback);
    })();
    return () => {
      alive = false;
    };
  }, [status, openProject, createProject, say]);

  /** Grava agora o que estiver pendente. false = não gravou (o chamador decide se segue). */
  const flushSave = useCallback(async (): Promise<boolean> => {
    const h = historyRef.current;
    if (!h || !project) return true;
    const pending = savedRef.current;
    if (pending.doc === h.doc && pending.guides === guides && pending.name === project.name) return true;
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    const snapshot = { doc: h.doc, guides, name: project.name };
    setSave((prev) => ({ ...prev, state: "salvando" }));
    const started = performance.now();
    try {
      const result = await storage.saveProject({ id: project.id, name: project.name, doc: snapshot.doc, guides: snapshot.guides, createdAt: project.createdAt }, { tab: tabRef.current });
      if (projectIdRef.current === project.id) tabRef.current = result.tab;
      savedRef.current = snapshot;
      setSave({ state: "salvo", at: result.updatedAt, ms: performance.now() - started, bytes: result.bytes });
      syncRef.current?.request(project.id);
      if (shouldAutoVersion(versionClock.current.lastAt, Date.now(), versionClock.current.changed)) {
        await storage.saveVersion(project.id, snapshot.doc, "auto", "Automática", { enqueue: cloudWrite });
        versionClock.current = { lastAt: Date.now(), changed: false };
        void refreshVersions(project.id);
      }
      return true;
    } catch (error) {
      setSave({ state: "erro", message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }, [project, guides, refreshVersions, cloudWrite]);

  /** Antes de trocar de projeto: grava; se não conseguir, pede confirmação para não perder edições. */
  const leaveProject = useCallback(async (): Promise<boolean> => {
    const saved = await flushSave();
    if (!saved && !window.confirm("Não foi possível salvar este projeto neste navegador. Trocar mesmo assim e perder as últimas alterações?")) return false;
    const sync = syncRef.current;
    if (sync && project) {
      // Sobe já o que ficou pendente (sem esperar: a fila do IndexedDB garante o envio depois).
      void sync.flush(project.id);
      sync.forget(project.id);
    }
    return true;
  }, [flushSave, project]);

  useEffect(() => {
    if (!doc || !project) return;
    const saved = savedRef.current;
    if (saved.doc === doc && saved.guides === guides && saved.name === project.name) return;
    if (saved.doc !== doc) versionClock.current.changed = true;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => void flushSave(), AUTOSAVE_DELAY_MS);
  }, [doc, guides, project, flushSave]);

  useEffect(() => {
    const onHide = () => {
      const id = projectIdRef.current;
      if (document.visibilityState === "hidden") {
        const pending = autosaveTimer.current ? flushSave() : Promise.resolve(true);
        void pending.then(() => (id ? syncRef.current?.flush(id) : undefined));
      } else if (id) {
        // Voltou para a aba: a nuvem (ou outra aba) pode ter versão nova.
        void syncRef.current?.checkRemote(id, tabRef.current?.cloudVersion);
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [flushSave]);

  const saveManualVersion = useCallback(
    async (label: string) => {
      const h = historyRef.current;
      if (!h || !project) return;
      setVersionBusy(true);
      try {
        if (!(await flushSave())) throw new Error("o projeto não foi gravado neste navegador.");
        await storage.saveVersion(project.id, h.doc, "manual", label, { enqueue: cloudWrite });
        versionClock.current = { lastAt: Date.now(), changed: false };
        await refreshVersions(project.id);
        if (cloudWrite) syncRef.current?.request(project.id, true);
        say(cloudWrite ? `Versão “${label}” salva neste navegador; sobe para a nuvem em seguida.` : `Versão “${label}” salva neste navegador.`);
      } catch (error) {
        say(`Não foi possível salvar a versão: ${error instanceof Error ? error.message : String(error)}`, "erro");
      } finally {
        setVersionBusy(false);
      }
    },
    [project, flushSave, refreshVersions, say, cloudWrite],
  );

  // ---- comandos -----------------------------------------------------------------------------

  /** Executa um comando no histórico (validado). Devolve false e avisa se o documento ficaria inválido. */
  const run = useCallback(
    (command: StudioCommand | null, onError?: (message: string) => void): boolean => {
      const h = historyRef.current;
      if (!h || !command) return false;
      try {
        const next = execute(h, command, {
          validate: (doc) => {
            const parsed = validate(doc);
            assertStudioLocksRespected(h.doc, parsed, { allowBrand: canEditBrand });
            return parsed;
          },
        });
        historyRef.current = next;
        setHistory(next);
        setPropError("");
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (onError) onError(message);
        else say(message, "erro");
        return false;
      }
    },
    [say, canEditBrand],
  );

  const stepHistory = useCallback(
    (kind: "undo" | "redo" | number) => {
      const h = historyRef.current;
      if (!h) return;
      try {
        const next = kind === "undo" ? undo(h, { validate }) : kind === "redo" ? redo(h, { validate }) : jumpTo(h, kind, { validate });
        historyRef.current = next;
        setHistory(next);
        if (selectedId && !findNode(next.doc.pages[pageIndex]?.nodes ?? [], selectedId)) setSelectedId(null);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error), "erro");
      }
    },
    [selectedId, pageIndex, say],
  );

  const patchNode = useCallback(
    (id: string, after: NodeFields, label: string, mergeKey?: string, onError?: (message: string) => void) => {
      const h = historyRef.current;
      if (!h) return false;
      try {
        return run(patchFromDoc(h.doc, id, after, label, { pageIndex, mergeKey }), onError);
      } catch (error) {
        (onError ?? ((message: string) => say(message, "erro")))(error instanceof Error ? error.message : String(error));
        return false;
      }
    },
    [run, pageIndex, say],
  );

  const insertLayer = useCallback(
    (node: StudioNode, label: string) => {
      const h = historyRef.current;
      if (!h) return;
      const count = pageNodes(h.doc, pageIndex).length;
      if (run(insertNodeCommand({ pageIndex, node, location: { parentId: null, index: count }, label }))) setSelectedId(node.id);
    },
    [run, pageIndex],
  );

  /** Escolha no seletor da biblioteca: baixa a imagem inteira e cria a camada na proporção original. */
  const placeImage = useCallback(
    async (item: PickedLibraryImage) => {
      const cache = mediaRef.current;
      if (!cache || !historyRef.current) return;
      setPlacing(item.id);
      cache.remember(item.id, { name: item.name, licenseStatus: item.licenseStatus });
      // A miniatura já veio assinada: aproveita a URL enquanto vale (margem de 15 s).
      if (item.url) cache.seed(item.id, item.url, item.listedAt + SIGNED_URL_TTL_SECONDS * 1000 - 15_000);
      const result = await cache.ensure([item.id], 60_000);
      setPlacing(null);
      const info = cache.info(item.id);
      const h = historyRef.current;
      if (!h) return;
      if (!result.ready.length || !info?.width || !info.height) {
        say(`Não foi possível inserir “${item.name}”: ${result.failed[0]?.message ?? "a imagem não carregou."}`, "erro");
        return;
      }
      const v = viewportRef.current;
      const a = areaSizeRef.current;
      const center = screenToCanvas(v, { x: a.width / 2, y: a.height / 2 });
      const at = { x: Math.min(h.doc.width, Math.max(0, center.x)), y: Math.min(h.doc.height, Math.max(0, center.y)) };
      let node;
      try {
        node = imageLayerFor(h.doc, pageIndex, { id: item.id, name: item.name, width: info.width, height: info.height }, at);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error), "erro");
        return;
      }
      insertLayer(node, `Inserir imagem ${node.name}`);
      setLibraryOpen(false);
      if (item.licenseStatus !== "valid") {
        say(`“${item.name}” entrou com “${LICENSE_STATUS_LABEL[item.licenseStatus]}”: registre a licença comercial em Mídia antes de publicar a peça.`);
      } else {
        say(`Imagem “${node.name}” inserida (${info.width}×${info.height} px).`);
      }
    },
    [insertLayer, pageIndex, say],
  );

  const deleteNode = useCallback(
    (id: string) => {
      const h = historyRef.current;
      if (!h) return;
      const node = findNode(pageNodes(h.doc, pageIndex), id);
      if (!node) return;
      if (run(removeNodeCommand(h.doc, id, `Excluir ${nodeLabel(node)}`, pageIndex))) setSelectedId(null);
    },
    [run, pageIndex],
  );

  const duplicateNode = useCallback(
    (id: string) => {
      const h = historyRef.current;
      if (!h) return;
      const nodesNow = pageNodes(h.doc, pageIndex);
      const node = findNode(nodesNow, id);
      const location = locateNode(nodesNow, id);
      if (!node || !location) return;
      const copy = cloneWithNewIds(node, nodesNow);
      copy.name = `${nodeLabel(node).replace(/^“|”$/g, "").slice(0, 70)} cópia`;
      if (copy.type !== "group" && !copy.locked) {
        copy.x += 20;
        copy.y += 20;
      }
      if (run(insertNodeCommand({ pageIndex, node: copy, location: { parentId: location.parentId, index: location.index + 1 }, label: `Duplicar ${nodeLabel(node)}` }))) setSelectedId(copy.id);
    },
    [run, pageIndex],
  );

  const arrange = useCallback(
    (id: string, where: "forward" | "backward" | "front" | "back") => {
      const h = historyRef.current;
      if (!h) return;
      const nodesNow = pageNodes(h.doc, pageIndex);
      const location = locateNode(nodesNow, id);
      const siblings = location && siblingsOf(nodesNow, location.parentId);
      if (!location || !siblings) return;
      const last = siblings.length - 1;
      const to = where === "forward" ? Math.min(last, location.index + 1) : where === "backward" ? Math.max(0, location.index - 1) : where === "front" ? last : 0;
      const labels = { forward: "Trazer para frente", backward: "Enviar para trás", front: "Trazer para o topo", back: "Enviar para o fundo" };
      run(reorderNodeCommand(h.doc, id, to, `${labels[where]}: ${nodeLabel(siblings[location.index])}`, pageIndex));
    },
    [run, pageIndex],
  );

  const toggleHidden = useCallback(
    (id: string) => {
      const h = historyRef.current;
      const node = h && findNode(pageNodes(h.doc, pageIndex), id);
      if (!node) return;
      patchNode(id, { hidden: node.hidden ? undefined : true }, `${node.hidden ? "Mostrar" : "Ocultar"} ${nodeLabel(node)}`);
    },
    [patchNode, pageIndex],
  );

  const replaceDocument = useCallback(
    (next: StudioDocument, label: string) => {
      const h = historyRef.current;
      if (!h) return false;
      const ok = run(replaceDocumentCommand(h.doc, next, label));
      if (ok) {
        setSelectedId(null);
        setPageIndex(0);
        fitNext.current = h.doc.width !== next.width || h.doc.height !== next.height;
      }
      return ok;
    },
    [run],
  );

  const restoreVersion = useCallback(
    async (version: VersionMeta) => {
      const h = historyRef.current;
      if (!h || !project) return;
      setVersionBusy(true);
      try {
        let restored = version.local ? await storage.loadVersion(version.uid) : null;
        if (!restored && cloud && version.cloud) {
          const remote = await cloud.getVersion(version.uid);
          if (!remote.ok) throw new Error(remote.message);
          restored = parseStudioJson(remote.document);
        }
        if (!restored) throw new Error("Versão não encontrada (pode ter saído pela limpeza automática).");
        await storage.saveVersion(project.id, h.doc, "restauracao", `Antes de restaurar “${version.label}”`, { enqueue: cloudWrite });
        if (replaceDocument(restored, `Restaurar versão “${version.label}”`)) say(`Versão de ${formatVersionTime(version.savedAt)} restaurada. Ctrl+Z desfaz.`);
        await refreshVersions(project.id);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error), "erro");
      } finally {
        setVersionBusy(false);
      }
    },
    [project, replaceDocument, refreshVersions, say, cloud, cloudWrite],
  );

  // ---- nuvem: aplicar versão remota, conflito, abrir da nuvem --------------------------------

  /**
   * Troca o documento do projeto aberto pelo da nuvem, como um passo desfazível, e grava no
   * IndexedDB já ligado à versão remota (sem reenviar o que veio de lá). As travas de marca
   * não se aplicam aqui: a mudança foi feita (e conferida) por quem gravou na nuvem.
   */
  const adoptRemote = useCallback(
    async (remote: CloudProject, label: string): Promise<boolean> => {
      const h = historyRef.current;
      const sync = syncRef.current;
      if (!h || !cloud || !sync || projectIdRef.current !== remote.id) return false;
      const remoteDocument = parseStudioJson(remote.document);
      // Troca o histórico ANTES de gravar: uma edição feita durante a gravação já nasce sobre o
      // documento da nuvem (e o autosave dela entra depois, como passo novo).
      const next = execute(h, replaceDocumentCommand(h.doc, remoteDocument, label), { validate });
      historyRef.current = next;
      setHistory(next);
      setGuides(remote.guides);
      setProject((current) => (current && current.id === remote.id ? { ...current, name: remote.name } : current));
      savedRef.current = { doc: next.doc, guides: remote.guides, name: remote.name };
      if (selectedId && !findNode(next.doc.pages[pageIndex]?.nodes ?? [], selectedId)) setSelectedId(null);
      if (pageIndex >= next.doc.pages.length) setPageIndex(0);
      fitNext.current = h.doc.width !== next.doc.width || h.doc.height !== next.doc.height;
      const saved = await storage.saveProject(
        { id: remote.id, name: remote.name, doc: next.doc, guides: remote.guides },
        { link: { organizationId: cloud.session.organizationId, version: remote.version, syncedAt: Date.now() } },
      );
      if (projectIdRef.current === remote.id) tabRef.current = saved.tab;
      await sync.adoptRemote(remote.id, remote, saved.rev);
      return true;
    },
    [cloud, selectedId, pageIndex],
  );

  applyRemoteRef.current = (id, remote) => {
    const h = historyRef.current;
    if (!h || projectIdRef.current !== id) return;
    // Edição local ainda não gravada: não sobrescreve; o envio dela vai revelar o conflito.
    if (savedRef.current.doc !== h.doc || autosaveTimer.current) {
      syncRef.current?.request(id, true);
      return;
    }
    void adoptRemote(remote, `Atualizado da nuvem (v${remote.version})`)
      .then((ok) => {
        if (ok) say(`Projeto atualizado com a versão ${remote.version} da nuvem${remote.updatedByMe ? " (salva em outra aba ou dispositivo)" : " (outro membro)"}. Ctrl+Z volta.`);
      })
      .catch((error: unknown) => say(`Não foi possível aplicar a versão da nuvem: ${error instanceof Error ? error.message : String(error)}`, "erro"));
  };

  const resolveConflict = useCallback(
    async (choice: "minha" | "nuvem" | "duas") => {
      const h = historyRef.current;
      const sync = syncRef.current;
      if (!h || !project || !sync || !conflict) return;
      setCompare((current) => ({ ...current, busy: true, error: "" }));
      try {
        if (!(await flushSave())) throw new Error("o projeto não foi gravado neste navegador.");
        const when = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        if (choice === "minha") {
          await sync.keepMine(project.id, conflict, crypto.randomUUID(), `Da nuvem v${conflict.version}, substituída às ${when}`);
          say(`Mantida a sua versão. A da nuvem (v${conflict.version}) ficou no histórico de versões.`);
        } else if (choice === "nuvem") {
          await storage.saveVersion(project.id, h.doc, "conflito", `Minha, substituída pela nuvem às ${when}`, { enqueue: cloudWrite });
          await adoptRemote(conflict, `Usar a versão da nuvem (v${conflict.version})`);
          say(`Aberta a versão ${conflict.version} da nuvem. A sua ficou no histórico de versões (e Ctrl+Z volta).`);
        } else {
          const copyId = crypto.randomUUID();
          const copyName = `${project.name.slice(0, 64)} (minha cópia)`;
          await storage.saveProject({ id: copyId, name: copyName, doc: h.doc, guides });
          sync.request(copyId, true);
          await adoptRemote(conflict, `Usar a versão da nuvem (v${conflict.version})`);
          say(`A sua versão virou o projeto “${copyName}” (em Projetos); este agora tem a versão ${conflict.version} da nuvem.`);
        }
        setCompare({ showing: "minha", busy: false, error: "" });
        void refreshVersions(project.id);
      } catch (error) {
        setCompare((current) => ({ ...current, busy: false, error: `Não foi possível resolver: ${error instanceof Error ? error.message : String(error)}` }));
      }
    },
    [project, conflict, flushSave, adoptRemote, guides, cloudWrite, refreshVersions, say],
  );

  const openCloudProject = useCallback(
    async (meta: CloudProjectMeta) => {
      if (!cloud) return;
      try {
        if (!(await leaveProject())) return;
        const local = await storage.loadProject(meta.id);
        if (local && local.cloudOrganizationId === cloud.session.organizationId) {
          // Já está neste navegador: abre a cópia local; a checagem traz a versão nova (ou o conflito).
          openProject(local, true);
          setProjectsOpen(false);
          return;
        }
        const result = await cloud.get(meta.id);
        if (!result.ok) throw new Error(result.message);
        if (!result.project) throw new Error("Projeto não encontrado na nuvem.");
        const remoteDocument = parseStudioJson(result.project.document);
        if (local) await storage.saveVersion(meta.id, local.doc, "conflito", "Cópia deste navegador antes de abrir da nuvem");
        await storage.saveProject(
          { id: meta.id, name: result.project.name, doc: remoteDocument, guides: result.project.guides },
          { link: { organizationId: cloud.session.organizationId, version: result.project.version, syncedAt: Date.now() } },
        );
        const stored = await storage.loadProject(meta.id);
        if (!stored) throw new Error("Não foi possível gravar o projeto neste navegador.");
        openProject(stored, true);
        setProjectsOpen(false);
        say(`“${stored.name}” aberto da nuvem (v${result.project.version}).`);
      } catch (error) {
        say(`Não foi possível abrir da nuvem: ${error instanceof Error ? error.message : String(error)}`, "erro");
      }
    },
    [cloud, leaveProject, openProject, say],
  );

  const projectsCloud = useMemo<ProjectsCloud | null>(() => {
    if (!cloud) return null;
    return {
      organizationId: cloud.session.organizationId,
      load: async () => {
        const result = await cloud.list();
        if (!result.ok) throw new Error(result.message);
        return result.projects;
      },
      onOpen: (meta) => void openCloudProject(meta),
      canArchive: (meta) => canArchiveCloud(cloud.session.role, meta.createdByMe),
      onArchive: async (id) => {
        const result = await cloud.archive(id);
        if (!result.ok) throw new Error(result.message);
      },
    };
  }, [cloud, openCloudProject]);

  const exportPng = useCallback(
    async (scale: number) => {
      const engine = engineRef.current;
      if (!engine || !project || exporting) return;
      setExporting("Preparando…");
      try {
        // Imagens da biblioteca precisam estar baixadas: exportar marcador de posição seria mentir.
        const current = historyRef.current?.doc;
        const ids = current ? documentAssetIds(current) : [];
        if (ids.length) {
          const cache = mediaRef.current;
          if (!cache) throw new Error("o documento tem imagens da biblioteca e o editor está sem sessão; entre na conta para carregá-las.");
          setExporting("Baixando imagens…");
          const { failed } = await cache.ensure(ids, 60_000);
          if (failed.length) {
            const names = failed.map((item) => imageLayersUsing(current!, item.id).map((layer) => `“${nodeLabel(layer)}”`).join(", ") || item.id);
            throw new Error(`imagem indisponível em ${names.join(", ")} (${failed[0].message})`);
          }
          await engine.whenIdle(10_000);
        }
        const result = await engine.exportImage({
          size: { mode: "scale", scale },
          format: "png",
          quality: 1,
          onProgress: (progress) => setExporting(progress.phase === "codificando" ? "Codificando PNG…" : `Bloco ${progress.tile + 1}/${progress.tiles}`),
        });
        download(result.blob, `${slug(project.name)}-${result.size.width}x${result.size.height}.png`);
        say(`PNG ${result.size.width}×${result.size.height} exportado em ${(result.ms.total / 1000).toFixed(2)} s (${formatBytes(result.blob.size)}).`);
      } catch (error) {
        say(`Exportação falhou: ${error instanceof Error ? error.message : String(error)}`, "erro");
      } finally {
        setExporting(null);
      }
    },
    [project, exporting, say],
  );

  const downloadJson = useCallback(() => {
    const h = historyRef.current;
    if (!h || !project) return;
    download(new Blob([serializeStudioDocument(h.doc)], { type: "application/json" }), `${slug(project.name)}.studio.json`);
  }, [project]);

  const importJson = useCallback(
    async (file: File) => {
      try {
        if (file.size > 1024 * 1024) throw new Error("Arquivo maior que 1 MB não é um documento do estúdio.");
        const imported = parseStudioJson(await file.text());
        if (!(await leaveProject())) return;
        openProject({ id: crypto.randomUUID(), name: file.name.replace(/\.(studio\.)?json$/i, "").slice(0, 80) || "Importado", doc: imported, guides: [] }, false);
        setProjectsOpen(false);
        say(`Documento “${file.name}” importado como projeto novo.`);
      } catch (error) {
        say(`Não foi possível importar: ${error instanceof Error ? error.message : String(error)}`, "erro");
      }
    },
    [openProject, leaveProject, say],
  );

  // ---- vista --------------------------------------------------------------------------------

  const areaCenter = useCallback((): Point => ({ x: areaSizeRef.current.width / 2, y: areaSizeRef.current.height / 2 }), []);

  const zoomTo = useCallback(
    (zoom: number, anchor?: Point) => {
      setView((v) => zoomAt(v, zoom, anchor ?? areaCenter()));
      pulseInteracting();
    },
    [setView, areaCenter, pulseInteracting],
  );

  // ---- ações (atalhos, paleta, menus) -------------------------------------------------------

  const runAction = useCallback(
    (id: ActionId) => {
      const sel = selectedId;
      switch (id) {
        case "tool.move":
          return setTool("move");
        case "tool.hand":
          return setTool("hand");
        case "tool.zoom":
          return setTool("zoom");
        case "tool.text":
          return setTool("text");
        case "tool.rect":
          return setTool("rect");
        case "edit.undo":
          return stepHistory("undo");
        case "edit.redo":
          return stepHistory("redo");
        case "edit.delete":
          return sel ? deleteNode(sel) : undefined;
        case "edit.duplicate":
          return sel ? duplicateNode(sel) : undefined;
        case "edit.deselect":
          setMenu(null);
          return setSelectedId(null);
        case "layer.forward":
          return sel ? arrange(sel, "forward") : undefined;
        case "layer.backward":
          return sel ? arrange(sel, "backward") : undefined;
        case "layer.front":
          return sel ? arrange(sel, "front") : undefined;
        case "layer.back":
          return sel ? arrange(sel, "back") : undefined;
        case "layer.toggleVisible":
          return sel ? toggleHidden(sel) : undefined;
        case "view.zoomIn":
          return zoomTo(steppedZoom(viewportRef.current.zoom, 1));
        case "view.zoomOut":
          return zoomTo(steppedZoom(viewportRef.current.zoom, -1));
        case "view.fit":
          setView(fitViewport(docSizeRef.current, areaSizeRef.current, compact ? 16 : 48));
          return pulseInteracting();
        case "view.actual":
          return zoomTo(1);
        case "view.rulers":
          return setDisplay((d) => ({ ...d, rulers: !d.rulers }));
        case "view.guides":
          return setDisplay((d) => ({ ...d, guides: !d.guides }));
        case "view.snap":
          setDisplay((d) => {
            say(d.snap ? "Encaixe desligado." : "Encaixe ligado.");
            return { ...d, snap: !d.snap };
          });
          return;
        case "view.clearGuides":
          return setGuides([]);
        case "app.palette":
          return setPaletteOpen(true);
        case "app.shortcuts":
          return setShortcutsOpen(true);
        case "file.saveVersion":
          return void saveManualVersion("Versão manual");
        case "file.exportPng":
          return void exportPng(1);
        case "file.placeImage":
          if (mediaRef.current) setLibraryOpen(true);
          else say("A biblioteca de mídia precisa de sessão: entre na conta para inserir imagens.", "erro");
          return;
      }
    },
    [selectedId, stepHistory, deleteNode, duplicateNode, arrange, toggleHidden, zoomTo, setView, compact, pulseInteracting, saveManualVersion, exportPng, say],
  );

  const actionEnabled = useCallback(
    (id: ActionId): boolean => {
      if (id.startsWith("layer.") || id === "edit.delete" || id === "edit.duplicate") return !!selected;
      if (id === "edit.undo") return !!history && canUndo(history);
      if (id === "edit.redo") return !!history && canRedo(history);
      if (id === "view.clearGuides") return guides.length > 0;
      if (id === "file.placeImage") return !!mediaCache && !!history && !conflict;
      return true;
    },
    [selected, history, guides.length, mediaCache, conflict],
  );

  // Teclado global do workspace.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (paletteOpen || shortcutsOpen || projectsOpen || libraryOpen || menu || conflict || event.defaultPrevented) return;
      if (isTyping(event.target) || (event.target as HTMLElement | null)?.closest?.("[role='menu'], [role='dialog']")) return;
      // Atalho no meio de um arrasto gravaria a posição por cima do passo desfeito.
      if (gestureRef.current && event.key !== " ") return;
      if (event.key === " " || event.code === "Space") {
        // Em botões, links e itens de menu o Espaço continua ativando o controle (teclado/leitor de tela).
        if ((event.target as HTMLElement | null)?.closest?.("button, a, [role='menuitem'], [role='tab'], [role='option'], summary")) return;
        if (!event.repeat) setSpaceHeld(true);
        event.preventDefault();
        return;
      }
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const arrow = arrows[event.key];
      if (arrow && selectedId && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const h = historyRef.current;
        const node = h && findNode(pageNodes(h.doc, pageIndex), selectedId);
        if (!node || node.type === "group") return;
        if (node.locked) {
          say("Camada com posição travada.", "erro");
          return;
        }
        const step = event.shiftKey ? 10 : 1;
        patchNode(node.id, { x: node.x + arrow[0] * step, y: node.y + arrow[1] * step }, `Mover ${nodeLabel(node)}`, `nudge:${node.id}`);
        return;
      }
      if ((event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) && selectedId) {
        event.preventDefault();
        const engine = engineRef.current;
        const corners = engine?.outlineDoc(selectedId);
        const rect = areaRef.current?.getBoundingClientRect();
        if (corners && rect) {
          const v = viewportRef.current;
          const c = corners.reduce((acc, p) => ({ x: acc.x + p.x / 4, y: acc.y + p.y / 4 }), { x: 0, y: 0 });
          openMenuRef.current?.(rect.left + c.x * v.zoom + v.x, rect.top + c.y * v.zoom + v.y, selectedId);
        }
        return;
      }
      const combo = eventCombo(event, isMac);
      const action = combo ? keymap.get(combo) : undefined;
      if (!action) return;
      event.preventDefault();
      if (actionEnabled(action)) runAction(action);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " " || event.code === "Space") setSpaceHeld(false);
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [paletteOpen, shortcutsOpen, projectsOpen, libraryOpen, menu, conflict, selectedId, pageIndex, keymap, isMac, runAction, actionEnabled, patchNode, say]);

  // ---- roda, pinça e gestos -----------------------------------------------------------------

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const local = (clientX: number, clientY: number): Point => {
      const rect = el.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const anchor = local(event.clientX, event.clientY);
      if (event.ctrlKey || event.metaKey || event.altKey) {
        const factor = wheelZoomFactor(event.deltaY || event.deltaX, event.deltaMode);
        setView((v) => zoomAt(v, v.zoom * factor, anchor));
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? areaSizeRef.current.height : 1;
        const horizontal = event.shiftKey && !event.deltaX;
        const dx = (horizontal ? event.deltaY : event.deltaX) * unit;
        const dy = (horizontal ? 0 : event.deltaY) * unit;
        setView((v) => panBy(v, -dx, -dy));
      }
      pulseInteracting();
    };
    // Safari (macOS): a pinça do trackpad chega como gesture*, não como wheel com ctrlKey.
    let gestureStart: { zoom: number; anchor: Point } | null = null;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      const e = event as unknown as { clientX: number; clientY: number };
      gestureStart = { zoom: viewportRef.current.zoom, anchor: local(e.clientX, e.clientY) };
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const e = event as unknown as { scale: number };
      if (!gestureStart) return;
      const start = gestureStart;
      setView((v) => zoomAt(v, start.zoom * e.scale, start.anchor));
      pulseInteracting();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [setView, pulseInteracting]);

  // ---- ponteiro no palco --------------------------------------------------------------------

  const localPoint = useCallback((clientX: number, clientY: number): Point => {
    const rect = areaRef.current?.getBoundingClientRect();
    return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: 0, y: 0 };
  }, []);

  const toDoc = useCallback((p: Point) => screenToCanvas(viewportRef.current, p), []);

  const endGesture = useCallback(
    (event: PointerEvent | null) => {
      const gesture = gestureRef.current;
      gestureRef.current = null;
      setPanning(false);
      const engine = engineRef.current;
      if (!gesture || !engine) return;
      if (gesture.kind === "pan" || gesture.kind === "pinch") {
        engine.setInteracting(false);
        return;
      }
      if (gesture.kind === "move") {
        engine.setInteracting(false);
        overlayRef.current?.setSnap([], []);
        if (!gesture.moved) return;
        const h = historyRef.current;
        const node = h && findNode(pageNodes(h.doc, pageIndex), gesture.id);
        if (!node || !event) {
          if (h) engine.setDocument(h.doc, pageIndex);
          return;
        }
        if (!patchNode(gesture.id, { x: gesture.last.x, y: gesture.last.y }, `Mover ${nodeLabel(node)}`)) engine.setDocument(h.doc, pageIndex);
        return;
      }
      if (gesture.kind === "rect") {
        overlayRef.current?.setDraft(null);
        if (!event) return;
        const h = historyRef.current;
        if (!h) return;
        let r = gesture.draft;
        if (!r || r.width < 2 || r.height < 2) r = { x: gesture.startDoc.x - 120, y: gesture.startDoc.y - 80, width: 240, height: 160 };
        const id = uniqueNodeId(pageNodes(h.doc, pageIndex), "retangulo");
        insertLayer({ id, type: "rect", name: "Retângulo", x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)), fill: "#2A2A2A" }, "Criar retângulo");
        setTool("move");
        return;
      }
      if (gesture.kind === "guide") {
        overlayRef.current?.setPendingGuide(null);
        if (!event) return;
        const p = localPoint(event.clientX, event.clientY);
        const onRuler = gesture.guide.axis === "y" ? p.y < 0 : p.x < 0;
        const outside = p.x > areaSizeRef.current.width || p.y > areaSizeRef.current.height;
        if (onRuler || outside) {
          if (!gesture.isNew) {
            setGuides((list) => list.filter((guide) => guide.id !== gesture.guide.id));
            say("Guia apagada.");
          }
          return;
        }
        const position = Math.round(gesture.guide.position);
        setGuides((list) => (gesture.isNew ? [...list, { ...gesture.guide, position }] : list.map((guide) => (guide.id === gesture.guide.id ? { ...guide, position } : guide))));
      }
    },
    [pageIndex, patchNode, insertLayer, localPoint, say],
  );

  const onWindowMove = useCallback(
    (event: PointerEvent) => {
      const gesture = gestureRef.current;
      const engine = engineRef.current;
      if (!gesture || !engine) return;
      if (event.pointerType === "touch" && touchesRef.current.has(event.pointerId)) touchesRef.current.set(event.pointerId, localPoint(event.clientX, event.clientY));
      if (gesture.kind === "pinch") {
        const [a, b] = [...touchesRef.current.values()];
        if (!a || !b) return;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const zoomed = zoomAt(gesture.startVp, gesture.startVp.zoom * (dist / Math.max(1, gesture.startDist)), gesture.startMid);
        setView(panBy(zoomed, mid.x - gesture.startMid.x, mid.y - gesture.startMid.y));
        return;
      }
      if (event.pointerId !== gesture.pointer) return;
      const p = localPoint(event.clientX, event.clientY);
      const d = toDoc(p);
      rulersRef.current?.setCursor(d);
      if (cursorRef.current) cursorRef.current.textContent = `${Math.round(d.x)}, ${Math.round(d.y)}`;
      if (gesture.kind === "pan") {
        setView({ ...gesture.startVp, x: gesture.startVp.x + p.x - gesture.start.x, y: gesture.startVp.y + p.y - gesture.start.y });
        return;
      }
      if (gesture.kind === "move") {
        let dx = d.x - gesture.startDoc.x;
        let dy = d.y - gesture.startDoc.y;
        if (!gesture.moved && Math.hypot(dx, dy) * viewportRef.current.zoom < 3) return;
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        let snapX = 0;
        let snapY = 0;
        let lines: ReturnType<typeof snapMove>["lines"] = [];
        const ctx = { doc: docSizeRef.current, others: gesture.others, guides: display.guides ? guides : [] };
        if (display.snap && !(event.ctrlKey || event.metaKey)) {
          const snapped = snapMove({ ...gesture.box0, x: gesture.box0.x + dx, y: gesture.box0.y + dy }, ctx, { threshold: 6 / viewportRef.current.zoom });
          snapX = snapped.dx;
          snapY = snapped.dy;
          lines = snapped.lines;
        }
        const nx = gesture.origin.x + dx + snapX;
        const ny = gesture.origin.y + dy + snapY;
        const x = snapX ? Math.round(nx * 100) / 100 : Math.round(nx);
        const y = snapY ? Math.round(ny * 100) / 100 : Math.round(ny);
        if (!gesture.moved) engine.setInteracting(true);
        gesture.moved = true;
        gesture.last = { x, y };
        engine.updateLayer(gesture.id, { x, y });
        const box = { ...gesture.box0, x: gesture.box0.x + (x - gesture.origin.x), y: gesture.box0.y + (y - gesture.origin.y) };
        overlayRef.current?.setSnap(lines, measureGaps(box, ctx));
        return;
      }
      if (gesture.kind === "rect") {
        let w = d.x - gesture.startDoc.x;
        let h = d.y - gesture.startDoc.y;
        if (event.shiftKey) {
          const side = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * side;
          h = Math.sign(h || 1) * side;
        }
        const draft = { x: Math.min(gesture.startDoc.x, gesture.startDoc.x + w), y: Math.min(gesture.startDoc.y, gesture.startDoc.y + h), width: Math.abs(w), height: Math.abs(h) };
        gesture.draft = draft;
        overlayRef.current?.setDraft(draft);
        return;
      }
      if (gesture.kind === "guide") {
        gesture.guide = { ...gesture.guide, position: gesture.guide.axis === "x" ? d.x : d.y };
        overlayRef.current?.setPendingGuide(gesture.guide);
      }
    },
    [localPoint, toDoc, setView, display.guides, display.snap, guides],
  );

  const onWindowUp = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType === "touch") touchesRef.current.delete(event.pointerId);
      const gesture = gestureRef.current;
      if (!gesture) return;
      if (gesture.kind === "pinch") {
        if (touchesRef.current.size < 2) endGesture(event);
        return;
      }
      if (event.pointerId !== gesture.pointer) return;
      endGesture(event.type === "pointercancel" ? null : event);
    },
    [endGesture],
  );

  useEffect(() => {
    window.addEventListener("pointermove", onWindowMove);
    window.addEventListener("pointerup", onWindowUp);
    window.addEventListener("pointercancel", onWindowUp);
    return () => {
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowUp);
      window.removeEventListener("pointercancel", onWindowUp);
    };
  }, [onWindowMove, onWindowUp]);

  const onSurfaceDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const engine = engineRef.current;
      if (!engine || !historyRef.current) return;
      event.currentTarget.focus({ preventScroll: true });
      const p = localPoint(event.clientX, event.clientY);
      if (event.pointerType === "touch") {
        touchesRef.current.set(event.pointerId, p);
        if (touchesRef.current.size === 2) {
          // Segundo dedo: cancela o gesto de um dedo (o documento volta ao histórico) e vira pinça.
          const current = gestureRef.current;
          if (current?.kind === "move" && current.moved) engine.setDocument(historyRef.current.doc, pageIndex);
          overlayRef.current?.setSnap([], []);
          overlayRef.current?.setDraft(null);
          const [a, b] = [...touchesRef.current.values()];
          gestureRef.current = { kind: "pinch", startDist: Math.hypot(b.x - a.x, b.y - a.y), startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, startVp: viewportRef.current };
          engine.setInteracting(true);
          return;
        }
        if (touchesRef.current.size > 2) return;
      }
      if (event.button === 2) return;
      const panGesture = event.button === 1 || (event.button === 0 && (spaceHeld || tool === "hand"));
      if (panGesture) {
        event.preventDefault();
        gestureRef.current = { kind: "pan", pointer: event.pointerId, start: p, startVp: viewportRef.current };
        setPanning(true);
        engine.setInteracting(true);
        return;
      }
      if (event.button !== 0) return;
      const d = toDoc(p);
      if (tool === "zoom") {
        zoomTo(steppedZoom(viewportRef.current.zoom, event.altKey ? -1 : 1), p);
        return;
      }
      if (tool === "text") {
        const h = historyRef.current;
        const id = uniqueNodeId(pageNodes(h.doc, pageIndex), "texto");
        insertLayer({ id, type: "text", name: "Texto", text: "Texto", font: "body", size: 64, weight: 600, color: "#FFFFFF", x: Math.round(d.x), y: Math.round(d.y) }, "Criar texto");
        setTool("move");
        say("Texto criado: edite o conteúdo em Propriedades.");
        return;
      }
      if (tool === "rect") {
        gestureRef.current = { kind: "rect", pointer: event.pointerId, startDoc: d, draft: null };
        return;
      }
      const id = engine.hitTestDoc(d);
      setSelectedId(id);
      setMenu(null);
      if (!id) return;
      const layer = engine.layer(id);
      const boxes = engine.layerBoxes();
      const own = boxes.find((item) => item.id === id);
      if (!layer || !own || layer.locked) return;
      gestureRef.current = {
        kind: "move",
        pointer: event.pointerId,
        id,
        startDoc: d,
        origin: { x: layer.x, y: layer.y },
        box0: own.box,
        // Fundos do tamanho do documento não servem de alvo (o documento já é).
        others: boxes.filter((item) => item.id !== id && !(item.box.width >= docSizeRef.current.width * 0.98 && item.box.height >= docSizeRef.current.height * 0.98)).map((item) => item.box),
        moved: false,
        last: { x: layer.x, y: layer.y },
      };
    },
    [localPoint, toDoc, spaceHeld, tool, zoomTo, insertLayer, pageIndex, say],
  );

  const onSurfaceHover = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (gestureRef.current) return;
      const p = localPoint(event.clientX, event.clientY);
      const d = toDoc(p);
      rulersRef.current?.setCursor(d);
      if (cursorRef.current) cursorRef.current.textContent = `${Math.round(d.x)}, ${Math.round(d.y)}`;
      if (tool !== "move" || spaceHeld || event.pointerType === "touch") return;
      const id = engineRef.current?.hitTestDoc(d) ?? null;
      setHoverId((prev) => (prev === id ? prev : id));
    },
    [localPoint, toDoc, tool, spaceHeld],
  );

  const onStartGuide = useCallback(
    (axis: "x" | "y", event: React.PointerEvent) => {
      if (event.button !== 0 || !display.guides) return;
      event.preventDefault();
      const d = toDoc(localPoint(event.clientX, event.clientY));
      const guide: Guide = { id: `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, axis, position: axis === "x" ? d.x : d.y };
      gestureRef.current = { kind: "guide", pointer: event.pointerId, guide, isNew: true };
      overlayRef.current?.setPendingGuide(guide);
    },
    [display.guides, toDoc, localPoint],
  );

  const onGuidePointerDown = useCallback((guide: Guide, event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    gestureRef.current = { kind: "guide", pointer: event.pointerId, guide, isNew: false };
    overlayRef.current?.setPendingGuide(guide);
  }, []);

  const outline = useCallback((id: string) => engineRef.current?.outlineDoc(id) ?? null, []);

  // ---- menus --------------------------------------------------------------------------------

  const layerMenu = useCallback(
    (id: string): MenuItem[] => {
      const h = historyRef.current;
      const node = h && findNode(pageNodes(h.doc, pageIndex), id);
      if (!node) return [];
      const brandBlocked = node.locked === "brand" && !canEditBrand;
      return [
        { label: "Duplicar", hint: hint("edit.duplicate"), disabled: brandBlocked, run: () => duplicateNode(id) },
        { label: node.hidden ? "Mostrar" : "Ocultar", hint: hint("layer.toggleVisible"), disabled: brandBlocked, run: () => toggleHidden(id) },
        node.locked === "brand"
          ? { label: canEditBrand ? "Destravar marca" : "Travada (marca: só owner/admin)", disabled: !canEditBrand, run: () => patchNode(id, { locked: undefined }, `Destravar ${nodeLabel(node)}`) }
          : { label: node.locked ? "Destravar posição" : "Travar posição", disabled: !!node.locked && !canEditBrand, run: () => patchNode(id, { locked: node.locked ? undefined : "position" }, `${node.locked ? "Destravar" : "Travar"} ${nodeLabel(node)}`) },
        "separador",
        { label: "Trazer para o topo", hint: hint("layer.front"), run: () => arrange(id, "front") },
        { label: "Trazer para frente", hint: hint("layer.forward"), run: () => arrange(id, "forward") },
        { label: "Enviar para trás", hint: hint("layer.backward"), run: () => arrange(id, "backward") },
        { label: "Enviar para o fundo", hint: hint("layer.back"), run: () => arrange(id, "back") },
        "separador",
        { label: "Excluir", hint: hint("edit.delete"), danger: true, disabled: brandBlocked, run: () => deleteNode(id) },
      ];
    },
    [pageIndex, canEditBrand, hint, duplicateNode, toggleHidden, patchNode, arrange, deleteNode],
  );

  const canvasMenu = useCallback(
    (): MenuItem[] => [
      { label: "Ajustar à tela", hint: hint("view.fit"), run: () => runAction("view.fit") },
      { label: "Tamanho real (100%)", hint: hint("view.actual"), run: () => runAction("view.actual") },
      "separador",
      { label: display.rulers ? "Ocultar réguas" : "Mostrar réguas", hint: hint("view.rulers"), run: () => runAction("view.rulers") },
      { label: display.snap ? "Desligar encaixe" : "Ligar encaixe", hint: hint("view.snap"), run: () => runAction("view.snap") },
      { label: "Apagar todas as guias", disabled: !guides.length, run: () => runAction("view.clearGuides") },
      "separador",
      { label: "Paleta de comandos", hint: hint("app.palette"), run: () => runAction("app.palette") },
    ],
    [hint, runAction, display.rulers, display.snap, guides.length],
  );

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = ACTIONS.map((action) => ({ id: `acao:${action.id}`, label: action.label, group: action.group, hint: hint(action.id), disabled: !actionEnabled(action.id) }));
    const extra: PaletteItem[] = [
      { id: "arquivo:projetos", label: "Projetos: novo, abrir, importar", group: "Arquivo" },
      { id: "arquivo:png2x", label: "Exportar PNG 2×", group: "Arquivo" },
      { id: "arquivo:json", label: "Baixar documento (.json)", group: "Arquivo" },
    ];
    const zooms: PaletteItem[] = [0.25, 0.5, 1, 2, 4].map((zoom) => ({ id: `zoom:${zoom}`, label: `Zoom ${formatZoom(zoom)}`, group: "Exibir" }));
    const layers: PaletteItem[] = [];
    const walk = (list: readonly StudioNode[]) => {
      for (const node of [...list].reverse()) {
        layers.push({ id: `camada:${node.id}`, label: `Selecionar: ${nodeLabel(node)}`, group: "Camadas" });
        if (node.type === "group") walk(node.children);
      }
    };
    walk(nodes);
    return [...actions, ...extra, ...zooms, ...layers];
  }, [hint, actionEnabled, nodes]);

  const runPaletteItem = useCallback(
    (item: PaletteItem) => {
      const [kind, value] = [item.id.slice(0, item.id.indexOf(":")), item.id.slice(item.id.indexOf(":") + 1)];
      if (kind === "acao") runAction(value as ActionId);
      else if (kind === "zoom") zoomTo(Number(value));
      else if (kind === "camada") setSelectedId(value);
      else if (value === "projetos") setProjectsOpen(true);
      else if (value === "png2x") void exportPng(2);
      else if (value === "json") downloadJson();
    },
    [runAction, zoomTo, exportPng, downloadJson],
  );

  const openMenu = useCallback((x: number, y: number, targetId: string | null) => setMenu({ x, y, targetId, items: targetId ? layerMenu(targetId) : canvasMenu() }), [layerMenu, canvasMenu]);
  useLayoutEffect(() => {
    openMenuRef.current = openMenu;
  });

  // ---- painéis ------------------------------------------------------------------------------

  const onPropPatch = useCallback(
    (id: string, after: NodeFields, label: string, field: string) => {
      patchNode(id, after, label, `prop:${id}:${field}`, setPropError);
    },
    [patchNode],
  );

  const onRename = useCallback(
    (id: string, name: string) => {
      const h = historyRef.current;
      const node = h && findNode(pageNodes(h.doc, pageIndex), id);
      if (node) patchNode(id, { name: name || undefined }, `Renomear ${nodeLabel(node)}`);
    },
    [patchNode, pageIndex],
  );

  const onReorder = useCallback(
    (id: string, toIndex: number) => {
      const h = historyRef.current;
      const node = h && findNode(pageNodes(h.doc, pageIndex), id);
      if (h && node) run(reorderNodeCommand(h.doc, id, toIndex, `Reordenar ${nodeLabel(node)}`, pageIndex));
    },
    [run, pageIndex],
  );

  const onLayerMenu = useCallback((id: string, x: number, y: number) => openMenu(x, y, id), [openMenu]);
  const onToggleDisplay = useCallback((key: keyof Display) => setDisplay((d) => ({ ...d, [key]: !d[key] })), []);
  const onClearGuides = useCallback(() => setGuides([]), []);
  const onSaveVersion = useCallback((label: string) => void saveManualVersion(label), [saveManualVersion]);
  const onRestore = useCallback((version: VersionMeta) => void restoreVersion(version), [restoreVersion]);
  const onJump = useCallback((count: number) => stepHistory(count), [stepHistory]);
  const workspaceInfo = useMemo(() => ({ rulers: display.rulers, guides: display.guides, snap: display.snap, guideCount: guides.length }), [display, guides.length]);

  const onRetryMedia = useCallback((assetId: string) => mediaRef.current?.retry(assetId), []);
  const selectedMedia = useMemo(() => {
    if (!selected || selected.type !== "image") return null;
    return { available: !!mediaCache, info: mediaCache?.info(selected.assetId) ?? null, rev: mediaRev, onRetry: onRetryMedia };
  }, [selected, mediaCache, mediaRev, onRetryMedia]);
  const mediaProblem = useCallback(
    (assetId: string): string | null => {
      if (!mediaCache) return "Sem sessão: a biblioteca não está disponível.";
      const info = mediaCache.info(assetId);
      return info && (info.state === "erro" || info.state === "ausente") ? (info.message ?? "Imagem indisponível.") : null;
    },
    // mediaRev: o estado do cache mudou (a função precisa ser nova para o painel memorizado redesenhar).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mediaCache, mediaRev],
  );

  const [dragPanel, setDragPanel] = useState<PanelId | null>(null);

  function panelBody(id: PanelId) {
    if (!history || !doc) return null;
    switch (id) {
      case "camadas":
        return <LayersPanel nodes={nodes as StudioNode[]} selectedId={selectedId} onSelect={setSelectedId} onToggleHidden={toggleHidden} onRename={onRename} onReorder={onReorder} onContextMenu={onLayerMenu} onHover={setHoverId} mediaProblem={mediaProblem} mediaRev={mediaRev} />;
      case "historico":
        return <HistoryPanel history={history} onJump={onJump} />;
      case "propriedades":
        return <PropertiesPanel doc={doc} node={selected} canEditBrand={canEditBrand} error={propError} onPatch={onPropPatch} workspace={workspaceInfo} onToggle={onToggleDisplay} onClearGuides={onClearGuides} media={selectedMedia} />;
      case "versoes":
        return <VersionsPanel versions={versions} busy={versionBusy} onSave={onSaveVersion} onRestore={onRestore} pending={pendingUids} cloudOn={Boolean(cloud)} />;
    }
  }

  function renderDock(side: DockSide) {
    const ids = sidePanels(dock, side);
    return (
      <aside
        className={`ws-dock ws-dock-${side}`}
        aria-label={side === "left" ? "Painéis da esquerda" : "Painéis da direita"}
        onDragOver={(event) => {
          if (dragPanel) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }
        }}
        onDrop={(event) => {
          if (!dragPanel) return;
          event.preventDefault();
          const target = (event.target as HTMLElement).closest<HTMLElement>("[data-panel]");
          let index = ids.length;
          if (target) {
            const rect = target.getBoundingClientRect();
            const at = ids.indexOf(target.dataset.panel as PanelId);
            index = event.clientY < rect.top + rect.height / 2 ? at : at + 1;
            const from = ids.indexOf(dragPanel);
            if (from >= 0 && from < index) index -= 1;
          }
          setDock((layout) => movePanel(layout, dragPanel, side, index));
          setDragPanel(null);
        }}
      >
        {ids.map((id) => {
          const collapsed = dock.collapsed.includes(id);
          return (
            <section key={id} className={`ws-panel${collapsed ? " collapsed" : ""}${dragPanel === id ? " dragging" : ""}`} data-panel={id} aria-labelledby={`ws-panel-${id}`}>
              <header
                className="ws-panel-head"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", id);
                  setDragPanel(id);
                }}
                onDragEnd={() => setDragPanel(null)}
              >
                <button type="button" id={`ws-panel-${id}`} className="ws-panel-title" aria-expanded={!collapsed} onClick={() => setDock((layout) => toggleCollapsed(layout, id))}>
                  <span className={`ws-twisty${collapsed ? "" : " open"}`}>
                    <WsIcon name="chevron" size={12} />
                  </span>
                  {PANEL_TITLE[id]}
                </button>
                <button
                  type="button"
                  className="ws-icon-btn"
                  onClick={() => setDock((layout) => movePanel(layout, id, side === "left" ? "right" : "left"))}
                  aria-label={`Mover ${PANEL_TITLE[id]} para a ${side === "left" ? "direita" : "esquerda"}`}
                  title={`Encaixar à ${side === "left" ? "direita" : "esquerda"} (ou arraste o título)`}
                >
                  <WsIcon name="swap" size={14} />
                </button>
              </header>
              {collapsed ? null : <div className="ws-panel-body">{panelBody(id)}</div>}
            </section>
          );
        })}
        {!ids.length ? <p className="ws-dock-empty">Arraste um painel para cá.</p> : null}
      </aside>
    );
  }

  // ---- interface ----------------------------------------------------------------------------

  const cursor = panning ? "grabbing" : spaceHeld || tool === "hand" ? "grab" : tool === "zoom" ? "zoom-in" : tool === "text" ? "text" : tool === "rect" ? "crosshair" : "default";
  const selectionBox = useCallback(() => (selectedId ? (engineRef.current?.layerBoxes().find((item) => item.id === selectedId)?.box ?? null) : null), [selectedId]);

  const saveLabel =
    save.state === "salvando"
      ? "Salvando…"
      : save.state === "salvo" && save.at
        ? `Salvo neste navegador · ${new Date(save.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
        : save.state === "erro"
          ? "Falha ao salvar"
          : "Ainda não salvo";

  return (
    <div ref={rootRef} className={`ws${compact ? " ws-compact" : ""}`} data-tool={tool}>
      <header className="ws-topbar">
        <div className="ws-topbar-group">
          <Link className="ws-back" href="/studio" aria-label="Voltar ao Content Studio">
            Studio
          </Link>
          <button type="button" className="ws-btn" onClick={() => setProjectsOpen(true)} disabled={!history}>
            <WsIcon name="folder" size={15} /> <span className="ws-btn-label">Projetos</span>
          </button>
          {project ? (
            <input
              className="ws-project-name"
              key={`${project.id}:${project.name}`}
              defaultValue={project.name}
              aria-label="Nome do projeto"
              maxLength={80}
              onBlur={(event) => {
                const name = event.target.value.trim() || "Sem título";
                if (name !== project.name) setProject({ ...project, name });
              }}
              onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
            />
          ) : null}
          <span className={`ws-save ws-save-${save.state}`} role="status" title={save.state === "erro" ? save.message : save.ms ? `Gravado em ${save.ms.toFixed(0)} ms · ${formatBytes(save.bytes ?? 0)}` : undefined}>
            {saveLabel}
          </span>
          {cloud && project ? (
            <CloudChip
              status={cloudStatus}
              onRetry={() => void syncRef.current?.retry(project.id)}
              onResolve={() => document.querySelector<HTMLElement>(".ws-conflict [role='radio']")?.focus()}
            />
          ) : null}
        </div>
        <div className="ws-topbar-group">
          <button type="button" className="ws-icon-btn" onClick={() => stepHistory("undo")} disabled={!history || !canUndo(history)} aria-label={`Desfazer (${hint("edit.undo") ?? ""})`} title={`Desfazer · ${hint("edit.undo") ?? ""}`}>
            <WsIcon name="undo" />
          </button>
          <button type="button" className="ws-icon-btn" onClick={() => stepHistory("redo")} disabled={!history || !canRedo(history)} aria-label={`Refazer (${hint("edit.redo") ?? ""})`} title={`Refazer · ${hint("edit.redo") ?? ""}`}>
            <WsIcon name="redo" />
          </button>
          <span className="ws-sep ws-hide-compact" />
          <button type="button" className="ws-icon-btn ws-hide-compact" onClick={() => runAction("view.zoomOut")} aria-label="Afastar" title={`Afastar · ${hint("view.zoomOut") ?? ""}`}>
            −
          </button>
          <input
            className="ws-zoom ws-hide-compact"
            aria-label="Zoom"
            value={zoomText ?? formatZoom(viewport.zoom)}
            onFocus={(event) => {
              setZoomText(formatZoom(viewport.zoom));
              requestAnimationFrame(() => event.target.select());
            }}
            onChange={(event) => setZoomText(event.target.value)}
            onBlur={() => setZoomText(null)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                const zoom = parseZoomInput(event.currentTarget.value);
                if (zoom) zoomTo(zoom);
                event.currentTarget.blur();
              }
              if (event.key === "Escape") event.currentTarget.blur();
            }}
            list="ws-zoom-steps"
          />
          <datalist id="ws-zoom-steps">
            {ZOOM_STEPS.filter((step) => step >= 0.0625).map((step) => (
              <option key={step} value={formatZoom(step)} />
            ))}
          </datalist>
          <button type="button" className="ws-icon-btn ws-hide-compact" onClick={() => runAction("view.zoomIn")} aria-label="Aproximar" title={`Aproximar · ${hint("view.zoomIn") ?? ""}`}>
            +
          </button>
          <button type="button" className="ws-btn ws-hide-compact" onClick={() => runAction("view.fit")} title={`Ajustar à tela · ${hint("view.fit") ?? ""}`}>
            Ajustar
          </button>
        </div>
        <div className="ws-topbar-group">
          <button type="button" className="ws-btn" onClick={() => setPaletteOpen(true)} title="Paleta de comandos">
            <WsIcon name="command" size={15} /> <span className="ws-btn-label">Comandos</span> <kbd>{hint("app.palette")}</kbd>
          </button>
          <button type="button" className="ws-icon-btn ws-hide-compact" onClick={() => setShortcutsOpen(true)} aria-label="Atalhos de teclado" title={`Atalhos · ${hint("app.shortcuts") ?? ""}`}>
            <WsIcon name="keyboard" />
          </button>
          <button
            type="button"
            className="ws-icon-btn ws-hide-compact"
            aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
            aria-pressed={fullscreen}
            title={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void rootRef.current?.requestFullscreen?.().catch(() => say("O navegador não permitiu a tela cheia.", "erro"));
            }}
          >
            <WsIcon name="expand" />
          </button>
          <button type="button" className="ws-btn ws-btn-primary" onClick={() => void exportPng(1)} disabled={!history || !!exporting} title={`Exportar PNG · ${hint("file.exportPng") ?? ""}`}>
            <WsIcon name="download" size={15} /> <span className="ws-btn-label">{exporting ?? "Exportar PNG"}</span>
          </button>
        </div>
      </header>

      <div className="ws-main">
        {!compact ? (
          <div className="ws-left">
            <nav className="ws-tools" aria-label="Ferramentas">
              {TOOLS.map((item) => (
                <button key={item.id} type="button" className={`ws-tool${tool === item.id ? " active" : ""}`} aria-pressed={tool === item.id} onClick={() => setTool(item.id)} title={`${item.label} · ${hint(item.action) ?? ""}`} aria-label={`${item.label} (${hint(item.action) ?? ""})`}>
                  <WsIcon name={item.icon} />
                </button>
              ))}
              <span className="ws-tools-sep" aria-hidden="true" />
              <button
                type="button"
                className="ws-tool"
                onClick={() => runAction("file.placeImage")}
                disabled={!actionEnabled("file.placeImage")}
                title={mediaCache ? `Inserir imagem da biblioteca · ${hint("file.placeImage") ?? ""}` : "Inserir imagem da biblioteca: entre na conta para usar a biblioteca"}
                aria-label={`Inserir imagem da biblioteca${hint("file.placeImage") ? ` (${hint("file.placeImage")})` : ""}`}
              >
                <WsIcon name="image" />
              </button>
            </nav>
            {renderDock("left")}
          </div>
        ) : null}

        <section className={`ws-stage${showRulers ? " with-rulers" : ""}`} aria-label="Área de trabalho">
          {showRulers ? <WorkspaceRulers ref={rulersRef} viewport={viewport} area={area} doc={docSize} selection={selectionBox} selectionKey={doc} onStartGuide={onStartGuide} /> : null}
          <div ref={areaRef} className="ws-area" style={{ cursor }}>
            <div ref={hostRef} className="ws-canvas-host" />
            <div
              className="ws-surface"
              role="application"
              aria-roledescription="área de trabalho"
              aria-label="Documento. Clique numa camada para selecionar e arraste para mover; setas movem 1 px (Shift: 10 px); Espaço segura a Mão; Ctrl + roda aproxima; Shift+F10 abre o menu da camada."
              tabIndex={0}
              onPointerDown={onSurfaceDown}
              onPointerMove={onSurfaceHover}
              onPointerLeave={() => {
                setHoverId(null);
                rulersRef.current?.setCursor(null);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                const engine = engineRef.current;
                const d = toDoc(localPoint(event.clientX, event.clientY));
                const id = engine?.hitTestDoc(d, true) ?? null;
                if (id) setSelectedId(id);
                openMenu(event.clientX, event.clientY, id);
              }}
            />
            {doc ? (
              <WorkspaceOverlay
                ref={overlayRef}
                viewport={viewport}
                area={area}
                doc={docSize}
                guides={guides}
                showGuides={display.guides}
                selectedId={selectedId}
                hoverId={hoverId}
                guidesInteractive={tool === "move" && !spaceHeld}
                outline={outline}
                onGuidePointerDown={onGuidePointerDown}
              />
            ) : null}
            {status === "iniciando" ? <p className="ws-stage-msg" role="status">Iniciando a GPU…</p> : null}
            {fatal ? (
              <p className="ws-stage-msg feedback feedback-error" role="alert">
                O motor não iniciou: {fatal} Use uma versão recente do Chrome, Edge, Firefox ou Safari com aceleração de hardware ligada.
              </p>
            ) : null}
          </div>
          {compact ? (
            <nav className="ws-tools ws-tools-compact" aria-label="Ferramentas">
              {TOOLS.map((item) => (
                <button key={item.id} type="button" className={`ws-tool${tool === item.id ? " active" : ""}`} aria-pressed={tool === item.id} onClick={() => setTool(item.id)} aria-label={item.label}>
                  <WsIcon name={item.icon} />
                </button>
              ))}
              <button type="button" className="ws-tool" onClick={() => runAction("file.placeImage")} disabled={!actionEnabled("file.placeImage")} aria-label="Inserir imagem da biblioteca">
                <WsIcon name="image" />
              </button>
            </nav>
          ) : null}
        </section>

        {!compact ? renderDock("right") : null}
      </div>

      {compact ? (
        <div className="ws-sheet-wrap">
          {mobilePanel ? (
            <section className="ws-sheet" aria-labelledby="ws-sheet-title">
              <header className="ws-panel-head">
                <h2 id="ws-sheet-title" className="ws-panel-title">{PANEL_TITLE[mobilePanel]}</h2>
                <button type="button" className="ws-btn ws-btn-ghost" onClick={() => setMobilePanel(null)}>
                  Fechar
                </button>
              </header>
              <div className="ws-panel-body">{panelBody(mobilePanel)}</div>
            </section>
          ) : null}
          <nav className="ws-sheet-tabs" aria-label="Painéis">
            {PANEL_IDS.map((id) => (
              <button key={id} type="button" aria-pressed={mobilePanel === id} onClick={() => setMobilePanel((current) => (current === id ? null : id))}>
                {PANEL_TITLE[id]}
              </button>
            ))}
          </nav>
        </div>
      ) : null}

      <footer className="ws-status">
        <span title="Posição do cursor no documento">
          <span ref={cursorRef}>—</span> px
        </span>
        <span>{doc ? `${doc.width} × ${doc.height}` : "—"}</span>
        {doc && doc.pages.length > 1 ? (
          <label className="ws-page">
            Página
            <select value={pageIndex} onChange={(event) => setPageIndex(Number(event.target.value))}>
              {doc.pages.map((page, index) => (
                <option key={page.id} value={index}>
                  {index + 1} de {doc.pages.length}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span>{selected ? `Selecionada: ${nodeLabel(selected)}` : "Nada selecionado"}</span>
        <span className="ws-status-right">
          {live ? `${live.fps} quadros/s · ${live.mode}` : "—"}
          {" · "}
          {isolated ? "isolado (COOP/COEP)" : "sem isolamento"}
          {" · "}
          histórico {history ? formatBytes(history.bytes) : "—"}
        </span>
      </footer>

      <div className="ws-toast-region" role="status" aria-live="polite">
        {notice ? <p className={`ws-toast ${notice.kind === "erro" ? "erro" : ""}`}>{notice.text}</p> : null}
      </div>

      {menu ? <ContextMenu x={menu.x} y={menu.y} label={menu.targetId ? "Menu da camada" : "Menu da área de trabalho"} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {libraryOpen && media ? <MediaLibraryDialog api={media} busyId={placing} onPick={(item) => void placeImage(item)} onClose={() => !placing && setLibraryOpen(false)} /> : null}
      {paletteOpen ? <CommandPalette items={paletteItems} onRun={runPaletteItem} onClose={() => setPaletteOpen(false)} /> : null}
      {shortcutsOpen ? <ShortcutsDialog overrides={overrides} isMac={isMac} onChange={setOverrides} onClose={() => setShortcutsOpen(false)} /> : null}
      {projectsOpen ? (
        <ProjectsDialog
          currentId={project?.id ?? null}
          loadList={storage.listProjects}
          onCreate={(sourceId) => void leaveProject().then((ok) => ok && createProject(sourceId))}
          onOpen={(id) => {
            void (async () => {
              try {
                if (!(await leaveProject())) return;
                const stored = await storage.loadProject(id);
                if (!stored) throw new Error("Projeto não encontrado.");
                openProject(stored, true);
                setProjectsOpen(false);
              } catch (error) {
                say(error instanceof Error ? error.message : String(error), "erro");
              }
            })();
          }}
          onDelete={storage.deleteProject}
          onImport={(file) => void importJson(file)}
          onClose={() => setProjectsOpen(false)}
          cloud={projectsCloud}
        />
      ) : null}
      {conflict && project ? (
        <ConflictPanel
          remote={conflict}
          mineName={project.name}
          showing={compare.showing}
          busy={compare.busy}
          error={compare.error || (remoteDoc ? "" : "A versão da nuvem não abre nesta versão do editor; só dá para manter a sua.")}
          onShow={(which) => setCompare((current) => ({ ...current, showing: which }))}
          onKeepMine={() => void resolveConflict("minha")}
          onUseCloud={() => void resolveConflict("nuvem")}
          onKeepBoth={() => void resolveConflict("duas")}
        />
      ) : null}
    </div>
  );
}

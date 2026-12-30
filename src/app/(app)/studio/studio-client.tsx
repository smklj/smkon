"use client";

import Link from "next/link";
import { LICENSE_STATUS_LABEL, type LicenseStatus } from "@/lib/media/types";
import { PageHeader } from "@/components/ui/PageHeader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CHANNELS,
  ContentItem,
  ContentItemRow,
  ContentStatusLabel,
  LABEL_TO_STATUS,
  LEGACY_STORAGE_KEY,
  LegacyDraft,
  STATUS_TO_LABEL,
  emptyItem,
  itemToPayload,
  migrationKey,
  rowToItem,
} from "@/lib/content/types";
import { ReelsPreviewPlayer } from "@/components/studio/ReelsPreviewPlayer";
import type { SavedScene, ScenePiece } from "@/components/studio/SceneSaveControl";
import type { SceneDocument } from "@/lib/scene/types";
import { CreativeInspector } from "@/components/studio/CreativeInspector";
import { BannerMockupInspector } from "@/components/studio/BannerMockupInspector";
import { type SubtitleStyle } from "@/lib/media/subtitles";
import {
  DEFAULT_WATERMARK_CONFIG,
  VIRAL_HOOKS,
  type ViralHook,
  type WatermarkConfig,
} from "@/lib/media/video-composition";
import { generateAutonomousDraft } from "@/lib/content/autonomous-generator";
import { generateAutonomousPost } from "@/lib/content/smart-post-generator";
import { draftHasWriting, findTemplate, templateSubject } from "@/lib/content/templates";
import { TemplatePicker } from "@/components/studio/TemplatePicker";
import { AiAssistPanel } from "@/components/studio/AiAssistPanel";

type Filter = "Todos" | ContentStatusLabel;

const FILTERS: Filter[] = ["Todos", "Rascunho", "Aprovado", "Arquivado"];

type MediaOption = { id: string; name: string; kind: "video" | "image"; licenseStatus: LicenseStatus };

/** Contagens do workspace inteiro (a lista é paginada, então não dá para contar só o que foi carregado). */
type StatusCounts = { total: number; draft: number; approved: number; archived: number };

function contentListUrl(filter: Filter, cursor?: string): string {
  const params = new URLSearchParams();
  if (filter !== "Todos") params.set("status", LABEL_TO_STATUS[filter]);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query ? `/api/content?${query}` : "/api/content";
}

function formatCount(value: number | undefined, loading: boolean): string {
  return loading || value === undefined ? "…" : value.toString().padStart(2, "0");
}

export default function StudioClient({ styleNonce }: { styleNonce?: string }) {
  const [items, setItems] = useState<ContentItem[]>([]);
  const [draft, setDraft] = useState<ContentItem>(emptyItem);
  const [activeId, setActiveId] = useState("");
  const [filter, setFilter] = useState<Filter>("Todos");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [media, setMedia] = useState<MediaOption[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // Papel no workspace (vem com a lista): só owner/admin escrevem; analyst ainda pode revisar.
  const [role, setRole] = useState<string | null>(null);
  const [counts, setCounts] = useState<StatusCounts | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  /** Design salvo na peça aberta (documento de cena), carregado ao abrir. */
  const [savedScene, setSavedScene] = useState<SceneDocument | null>(null);

  // Estados do Content Studio Pro (S20 & S22 · CapCut / Canva REA)
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>("hormozi");
  const [viralHook, setViralHook] = useState<ViralHook>(VIRAL_HOOKS[0]);
  const [watermark, setWatermark] = useState<WatermarkConfig>(DEFAULT_WATERMARK_CONFIG);
  const [promoCode, setPromoCode] = useState<string>("");

  const handleApplyHookToScript = useCallback((hookText: string) => {
    setDraft((prev) => {
      const existing = prev.script.trim();
      const newScript = existing
        ? `[HOOK]: ${hookText}\n\n${existing}`
        : `[HOOK]: ${hookText}\n\n[DESENVOLVIMENTO]\nConfira todos os detalhes deste produto exclusivo.\n\n[CTA]\nGaranta o seu com desconto no link da bio!`;
      return { ...prev, script: newScript };
    });
    setNotice("Gancho viral injetado no roteiro!");
  }, []);

  function applyTemplate(templateId: string) {
    const template = findTemplate(templateId);
    if (!template) return;
    if (template.group === "video") {
      const generated = generateAutonomousDraft(template.preset, templateSubject(draft, "video"));
      setDraft((prev) => ({
        ...prev,
        title: prev.title.trim() || generated.title,
        product: generated.product,
        assetUrl: prev.assetUrl || generated.assetUrl || "",
        script: generated.script,
        caption: generated.caption,
        cta: generated.cta,
        hashtags: generated.hashtags,
        channels: generated.channels,
      }));
      setViralHook(generated.hook);
      if (generated.promoCode) setPromoCode(generated.promoCode);
    } else {
      const post = generateAutonomousPost(template.kind, templateSubject(draft, "post"));
      const script = post.slides
        .map(
          (slide) =>
            `[SLIDE ${slide.slideNumber}/${slide.totalSlides}]: ${slide.headline}${slide.highlightText ? ` (${slide.highlightText})` : ""}\n${slide.bodyText}${
              slide.bulletPoints ? `\n• ${slide.bulletPoints.join("\n• ")}` : ""
            }`,
        )
        .join("\n\n");
      setDraft((prev) => ({
        ...prev,
        title: prev.title.trim() || post.title,
        product: prev.product.trim() || post.topic,
        script,
        caption: post.caption,
        cta: post.cta,
        hashtags: post.hashtags,
        channels: post.suggestedChannels,
      }));
    }
    setError("");
    setNotice(`Modelo "${template.label}" aplicado ao rascunho. Revise e troque o que estiver entre colchetes antes de aprovar.`);
  }

  // O filtro vale para todas as recargas (salvar, aprovar, excluir) sem recriar loadItems.
  const filterRef = useRef<Filter>("Todos");
  // Respostas de uma lista que já foi trocada (filtro mudou, recarga mais nova) são descartadas.
  const listVersion = useRef(0);

  /** Recarrega a primeira página do filtro atual e as contagens. */
  const loadItems = useCallback(async () => {
    setError("");
    const version = ++listVersion.current;
    try {
      const res = await fetch(contentListUrl(filterRef.current));
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Falha ao carregar conteúdos.");
      const mapped: ContentItem[] = (body.items ?? []).map(rowToItem);
      if (version !== listVersion.current) return mapped;
      setItems(mapped);
      setNextCursor(typeof body.nextCursor === "string" ? body.nextCursor : null);
      if (body.counts) setCounts(body.counts as StatusCounts);
      if (typeof body.role === "string") setRole(body.role);
      return mapped;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível carregar os conteúdos.";
      setError(message);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const migrateLegacy = useCallback(async (serverItems: ContentItem[]) => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return;
      const legacy = JSON.parse(raw) as LegacyDraft[];
      if (!Array.isArray(legacy) || legacy.length === 0) {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        return;
      }

      const existingKeys = new Set(serverItems.map((item) => migrationKey(item)));
      const toMigrate = legacy.filter((item) => {
        if (!item.title?.trim()) return false;
        return !existingKeys.has(migrationKey(item));
      });

      if (toMigrate.length === 0) {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        return;
      }

      let migrated = 0;
      for (const item of toMigrate) {
        const payload = {
          title: item.title,
          product: item.product ?? "",
          sourceUrl: item.sourceUrl ?? "",
          assetUrl: item.assetUrl ?? "",
          script: item.script ?? "",
          caption: item.caption ?? "",
          cta: item.cta ?? "",
          hashtags: item.hashtags ?? "",
          channels: item.channels ?? [...CHANNELS],
          rightsConfirmed: item.rightsConfirmed === true,
          // Rascunhos locais nunca entram como aprovados: aprovação exige revisão no workspace.
          status: "draft",
        };
        const res = await fetch("/api/content", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) migrated += 1;
      }

      localStorage.removeItem(LEGACY_STORAGE_KEY);
      if (migrated > 0) {
        setNotice(`${migrated} rascunho(s) migrado(s) do navegador para o workspace.`);
        await loadItems();
      }
    } catch {
      // Migration is optional; keep local data if it fails.
    }
  }, [loadItems]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/media", { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setMedia(body.items ?? []);
      } catch {
        // Sem biblioteca, o seletor fica só com "Sem mídia".
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const serverItems = await loadItems();
      if (cancelled) return;
      await migrateLegacy(serverItems);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadItems, migrateLegacy]);

  function changeFilter(next: Filter) {
    if (next === filterRef.current) return;
    filterRef.current = next;
    setFilter(next);
    setLoading(true);
    void loadItems();
  }

  /** Próxima página (cursor): acrescenta ao fim sem repetir peças já carregadas. */
  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError("");
    const version = listVersion.current;
    try {
      const res = await fetch(contentListUrl(filterRef.current, nextCursor));
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Falha ao carregar mais peças.");
      if (version !== listVersion.current) return;
      const more: ContentItem[] = (body.items ?? []).map(rowToItem);
      setItems((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...more.filter((item) => !known.has(item.id))];
      });
      setNextCursor(typeof body.nextCursor === "string" ? body.nextCursor : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar mais peças.");
    } finally {
      setLoadingMore(false);
    }
  }

  const visibleItems = useMemo(
    () =>
      items
        .filter((item) => filter === "Todos" || item.status === filter)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [items, filter],
  );

  function update<K extends keyof ContentItem>(key: K, value: ContentItem[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function toggleChannel(channel: (typeof CHANNELS)[number]) {
    setDraft((current) => ({
      ...current,
      channels: current.channels.includes(channel)
        ? current.channels.filter((item) => item !== channel)
        : [...current.channels, channel],
    }));
  }

  function validateDraft(): boolean {
    if (!draft.title.trim()) {
      setError("Informe um título para salvar o conteúdo.");
      return false;
    }
    if (draft.channels.length === 0) {
      setError("Selecione ao menos um canal de destino.");
      return false;
    }
    if (draft.sourceUrl.trim() && !draft.rightsConfirmed) {
      setError("Confirme que você tem autorização para usar o vídeo de referência.");
      return false;
    }
    return true;
  }

  /** Grava a versão atual. O banco calcula versão e hash e devolve o item persistido. */
  async function persist(status: "draft" | "archived"): Promise<ContentItem> {
    const isUpdate = Boolean(draft.id);
    const res = await fetch("/api/content", {
      method: isUpdate ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(itemToPayload(draft, status)),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Não foi possível salvar.");
    return rowToItem(body.item as ContentItemRow);
  }

  function applySaved(item: ContentItem) {
    setActiveId(item.id);
    setDraft(item);
  }

  async function save(status: "draft" | "archived" = "draft") {
    if (!validateDraft()) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const item = await persist(status);
      applySaved(item);
      setNotice(status === "archived" ? "Conteúdo arquivado." : `Rascunho salvo no workspace (versão ${item.version}).`);
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar o conteúdo.");
    } finally {
      setSaving(false);
    }
  }

  /**
   * Aprova exatamente o que está na tela: grava a versão atual e envia o hash
   * devolvido pelo banco. Se o conteúdo mudar no meio do caminho, o banco recusa.
   */
  async function approve() {
    if (!validateDraft()) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await persist("draft");
      const res = await fetch("/api/content/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: saved.id, contentHash: saved.contentHash }),
      });
      const body = await res.json();
      if (!res.ok) {
        applySaved(saved);
        throw new Error(body.error || "Não foi possível aprovar.");
      }
      const approved = rowToItem(body.item as ContentItemRow);
      applySaved(approved);
      setNotice(`Versão ${approved.approvedVersion} aprovada. Nenhuma publicação foi enviada.`);
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível aprovar o conteúdo.");
    } finally {
      setSaving(false);
    }
  }

  const activeIdRef = useRef(activeId);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const canEdit = role === null || role === "owner" || role === "admin";
  const formDisabled = saving || !canEdit;

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  function openItem(item: ContentItem) {
    setDraft(item);
    setActiveId(item.id);
    activeIdRef.current = item.id;
    setConfirmDeleteId(null);
    setError("");
    setNotice("");
    setSavedScene(null);
    void loadScene(item.id);
  }

  /** Busca o design salvo na peça; a lista da biblioteca não traz a cena. */
  async function loadScene(id: string) {
    try {
      const res = await fetch(`/api/content/scene?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as SavedScene;
      if (body.id === id && activeIdRef.current === id) setSavedScene(body.scene ?? null);
    } catch {
      // Sem design salvo na tela: a peça continua editável normalmente.
    }
  }

  /** Design gravado: o banco criou uma versão nova (e, se estava aprovada, voltou para rascunho). */
  function handleSceneSaved(saved: SavedScene) {
    const nextStatus = STATUS_TO_LABEL[saved.status as keyof typeof STATUS_TO_LABEL] ?? "Rascunho";
    const wasApproved = draft.id === saved.id && draft.status === "Aprovado";
    const patch = {
      version: saved.version,
      contentHash: saved.content_hash,
      status: nextStatus,
      approvedVersion: saved.status === "approved" ? draft.approvedVersion : null,
      approvedAt: saved.status === "approved" ? draft.approvedAt : null,
    } satisfies Partial<ContentItem>;
    setDraft((current) => (current.id === saved.id ? { ...current, ...patch } : current));
    setItems((current) => current.map((item) => (item.id === saved.id ? { ...item, ...patch } : item)));
    if (wasApproved && nextStatus === "Rascunho") {
      setCounts((prev) =>
        prev
          ? { ...prev, approved: Math.max(0, prev.approved - 1), draft: prev.draft + 1 }
          : prev,
      );
    }
    setNotice(`Design salvo na peça (versão ${saved.version}).`);
  }

  function newDraft() {
    setDraft(emptyItem());
    setActiveId("");
    activeIdRef.current = "";
    setConfirmDeleteId(null);
    setError("");
    setNotice("");
    setSavedScene(null);
  }

  async function removeDraft(id: string) {
    if (!id || !canEdit) return;
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/content?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Não foi possível excluir.");
      setConfirmDeleteId(null);
      setNotice("Peça removida do workspace.");
      if (activeId === id) newDraft();
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível excluir a peça.");
    } finally {
      setSaving(false);
    }
  }

  async function copyText(value: string) {
    if (!value.trim()) {
      setNotice("Não há texto para copiar.");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Texto copiado.");
    } catch {
      setNotice("O navegador bloqueou a cópia automática. Selecione o texto e copie manualmente.");
    }
  }

  const fullCaption = [draft.caption, draft.cta, draft.hashtags].filter(Boolean).join("\n\n");
  // Peça persistida onde o design é gravado, na versão que está aberta.
  const scenePiece: ScenePiece | null =
    activeId && draft.id === activeId && draft.contentHash
      ? { id: activeId, contentHash: draft.contentHash, approved: draft.status === "Aprovado" }
      : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="03 · Content Studio"
        title="Content Studio"
        description="Crie uma peça central, adapte para YouTube, Instagram e TikTok e aprove a versão exata. Aprovar não publica nada."
        actions={
          <>
            <Link className="link" href="/calendario">Calendário</Link>
            <Link className="link" href="/studio/referencias">Referências</Link>
            <Link className="link" href="/studio/motor">Motor de render</Link>
            <Link className="link" href="/studio/editor">Editor PRO</Link>
            <button className="button button-primary" onClick={newDraft} disabled={saving}>Novo conteúdo</button>
          </>
        }
      />

      {error && <p className="feedback feedback-error" role="alert">{error}</p>}
      {notice && <p className="feedback feedback-ok" role="status">{notice}</p>}

      <section className="metrics" aria-label="Indicadores do Studio">
        <div className="metric"><span>Peças</span><strong>{formatCount(counts?.total, loading && !counts)}</strong></div>
        <div className="metric"><span>Rascunhos</span><strong>{formatCount(counts?.draft, loading && !counts)}</strong></div>
        <div className="metric"><span>Aprovados</span><strong>{formatCount(counts?.approved, loading && !counts)}</strong></div>
        <div className="metric"><span>Arquivados</span><strong>{formatCount(counts?.archived, loading && !counts)}</strong></div>
      </section>

      <div className="studio-layout">
        <aside className="studio-library">
          <div className="studio-library-head"><div><p className="eyebrow">Biblioteca</p><h2>Suas peças</h2></div><span>{loading && !counts ? "…" : counts?.total ?? items.length}</span></div>
          <div className="studio-filters">
            {FILTERS.map((item) => (
              <button key={item} className={filter === item ? "selected" : ""} onClick={() => changeFilter(item)} aria-pressed={filter === item}>{item}</button>
            ))}
          </div>
          <div className="studio-draft-list">
            {loading && <div className="studio-empty"><span aria-hidden="true">✳</span><strong>Carregando…</strong><p>Buscando peças do workspace.</p></div>}
            {!loading && visibleItems.length === 0 && <div className="studio-empty"><span aria-hidden="true">✳</span><strong>Nenhuma peça por aqui</strong><p>Crie seu primeiro conteúdo para começar a organizar a produção.</p></div>}
            {!loading && visibleItems.map((item) => (
              <button key={item.id} className={activeId === item.id ? "studio-draft active" : "studio-draft"} onClick={() => openItem(item)}>
                <span className="draft-status">{item.status === "Aprovado" && item.approvedVersion ? `Aprovado · v${item.approvedVersion}` : `${item.status} · v${item.version}`}</span>
                <strong>{item.title}</strong>
                <small>{item.product || "Produto não informado"}</small>
                <span className="draft-channels">{item.channels.join(" · ")}</span>
              </button>
            ))}
            {!loading && nextCursor ? (
              <div className="studio-load-more">
                <button className="button button-secondary button-small" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? "Carregando…" : "Carregar mais"}
                </button>
              </div>
            ) : null}
          </div>
        </aside>

        <section className="studio-editor">
          <div className="studio-editor-head">
            <div><p className="eyebrow">Produção</p><h2>{activeId ? "Editar conteúdo" : "Nova peça de conteúdo"}</h2></div>
            <span className="studio-step">01 / 03 · Briefing</span>
          </div>
          {!canEdit ? (
            <p className="feedback feedback-info" role="status">
              Modo somente leitura: seu papel permite visualizar peças e aprovações, mas apenas owner ou admin podem criar, editar ou aprovar conteúdo.
            </p>
          ) : null}
          {activeId && draft.status === "Aprovado" && (
            <p className="feedback feedback-info" role="status">
              Versão {draft.approvedVersion} aprovada. Qualquer alteração cria uma nova versão e exige nova aprovação.
            </p>
          )}
          <TemplatePicker hasWriting={draftHasWriting(draft)} disabled={formDisabled} onApply={applyTemplate} />
          {role === null || role === "owner" || role === "admin" || role === "analyst" ? (
            <AiAssistPanel
              draft={draft}
              hasWriting={draftHasWriting(draft)}
              canWrite={canEdit}
              disabled={saving}
              onApply={(fields) => {
                setDraft((prev) => ({ ...prev, ...fields }));
                setError("");
              }}
            />
          ) : null}
          <div className="studio-form-grid">
            <label className="studio-field studio-wide"><span>Título interno *</span><input value={draft.title} onChange={(e) => update("title", e.target.value)} placeholder="Ex.: Review honesta — produto X" disabled={formDisabled} /></label>
            <label className="studio-field"><span>Produto / oferta</span><input value={draft.product} onChange={(e) => update("product", e.target.value)} placeholder="Nome do produto" disabled={formDisabled} /></label>
            <label className="studio-field"><span>Link do produto</span><input value={draft.assetUrl} onChange={(e) => update("assetUrl", e.target.value)} placeholder="https://..." disabled={formDisabled} /></label>
            <label className="studio-field studio-wide">
              <span>Mídia da peça</span>
              <select value={draft.mediaAssetId ?? ""} onChange={(e) => update("mediaAssetId", e.target.value || null)} disabled={formDisabled}>
                <option value="">Sem mídia</option>
                {media.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name} · {LICENSE_STATUS_LABEL[option.licenseStatus]}
                  </option>
                ))}
              </select>
              <small className="studio-muted">A mídia faz parte da versão aprovada. Envie arquivos e registre licenças em <Link className="link" href="/midia">Mídia e licenças</Link>.</small>
            </label>
            <label className="studio-field studio-wide"><span>Vídeo de referência / UGC</span><input value={draft.sourceUrl} onChange={(e) => update("sourceUrl", e.target.value)} placeholder="URL do vídeo original ou referência (opcional)" disabled={formDisabled} /></label>
            {draft.sourceUrl && (
              <label className="studio-rights studio-wide">
                <input type="checkbox" checked={draft.rightsConfirmed} onChange={(e) => update("rightsConfirmed", e.target.checked)} disabled={formDisabled} />
                <span>Confirmo que tenho autorização/licença para reutilizar ou adaptar este vídeo. Dar crédito, isoladamente, não substitui autorização.</span>
              </label>
            )}
            <div className="studio-field studio-wide">
              <span>Canais de destino</span>
              <div className="studio-channel-picks">
                {CHANNELS.map((channel) => (
                  <button type="button" key={channel} className={draft.channels.includes(channel) ? "picked" : ""} onClick={() => toggleChannel(channel)} disabled={formDisabled}>
                    <i />{channel}
                  </button>
                ))}
              </div>
            </div>
            <label className="studio-field studio-wide"><span>Roteiro / estrutura do vídeo</span><textarea rows={6} value={draft.script} onChange={(e) => update("script", e.target.value)} placeholder={"HOOK (0–3s)\nDESENVOLVIMENTO\nDEMONSTRAÇÃO / PROVA\nFECHAMENTO"} disabled={formDisabled} /></label>
            <label className="studio-field studio-wide"><span>Legenda</span><textarea rows={4} value={draft.caption} onChange={(e) => update("caption", e.target.value)} placeholder="Escreva a legenda adaptada aos canais selecionados..." disabled={formDisabled} /></label>
            <label className="studio-field"><span>CTA</span><input value={draft.cta} onChange={(e) => update("cta", e.target.value)} placeholder="Ex.: Confira no link..." disabled={formDisabled} /></label>
            <label className="studio-field"><span>Hashtags</span><input value={draft.hashtags} onChange={(e) => update("hashtags", e.target.value)} placeholder="#smkon #review" disabled={formDisabled} /></label>
          </div>
          <div className="studio-editor-actions">
            <button className="studio-secondary" onClick={() => save("draft")} disabled={formDisabled}>{saving ? "Salvando…" : "Salvar rascunho"}</button>
            <button className="studio-primary" onClick={approve} disabled={formDisabled}>{saving ? "Salvando…" : "Aprovar esta versão ↗"}</button>
            {activeId && <button className="studio-secondary" onClick={() => save("archived")} disabled={formDisabled}>Arquivar</button>}
          </div>
          {activeId && canEdit ? (
            confirmDeleteId === activeId ? (
              <div className="studio-editor-actions" role="alert">
                <span className="muted">Confirmar exclusão? Peças aprovadas só podem ser arquivadas.</span>
                <button type="button" className="studio-delete" onClick={() => removeDraft(activeId)} disabled={saving}>Confirmar exclusão</button>
                <button type="button" className="studio-secondary" onClick={() => setConfirmDeleteId(null)} disabled={saving}>Cancelar</button>
              </div>
            ) : (
              <button type="button" className="studio-delete" onClick={() => removeDraft(activeId)} disabled={saving}>Excluir esta peça</button>
            )
          ) : null}
        </section>
      </div>

      <section className="studio-creative-section" aria-label="Content Studio Pro Vídeo 9:16">
        <div className="studio-editor-head">
          <div>
            <p className="eyebrow">Engenharia Reversa (REA) · CapCut &amp; Canva</p>
            <h2>Player 9:16 &amp; Legendas Dinâmicas Karaokê</h2>
          </div>
          <span className="studio-step">02 / 03 · Estúdio Criativo</span>
        </div>
        <div className="studio-creative-suite">
          <ReelsPreviewPlayer
            script={draft.script || draft.title || "Confira este produto incrível que acabou de chegar. O link com desconto exclusivo está disponível agora na bio e nos comentários!"}
            subtitleStyle={subtitleStyle}
            hook={viralHook}
            watermark={watermark}
            promoCode={promoCode}
          />
          <CreativeInspector
            subtitleStyle={subtitleStyle}
            onSubtitleStyleChange={setSubtitleStyle}
            selectedHookId={viralHook.id}
            onHookSelect={setViralHook}
            watermark={watermark}
            onWatermarkChange={setWatermark}
            promoCode={promoCode}
            onPromoCodeChange={setPromoCode}
            onApplyHookToScript={handleApplyHookToScript}
            disabled={saving}
          />
        </div>
      </section>

      <BannerMockupInspector
        draftTitle={draft.title}
        draftProduct={draft.product}
        styleNonce={styleNonce}
        piece={scenePiece}
        savedScene={savedScene}
        onSceneSaved={handleSceneSaved}
        role={role}
        onBatchCreated={() => void loadItems()}
      />

      <section className="studio-preview">
        <div className="studio-editor-head">
          <div><p className="eyebrow">Adaptação por canal</p><h2>Prévia de publicação</h2></div>
          <span className="studio-step">03 / 03 · Revisão de Canais</span>
        </div>
        <div className="studio-preview-grid">
          {draft.channels.map((channel) => (
            <article key={channel}>
              <div className="preview-channel"><span>{channel}</span><small>{channel === "YouTube" ? "Shorts / vídeo" : channel === "Instagram" ? "Reels / feed" : "Vídeo curto"}</small></div>
              <h3>{draft.title || "Título do conteúdo"}</h3>
              <p>{fullCaption || "A legenda, o CTA e as hashtags aparecerão aqui conforme você preencher o briefing."}</p>
              <button onClick={() => copyText(fullCaption)} disabled={saving}>Copiar legenda</button>
            </article>
          ))}
          {draft.channels.length === 0 && <p className="studio-muted">Selecione um canal para visualizar a adaptação.</p>}
        </div>
      </section>

      <section className="studio-next">
        <div><p className="eyebrow">Próximas etapas</p><h2>Da pauta à publicação</h2></div>
        <div className="studio-pipeline">
          <div className="done"><span>01</span><strong>Briefing e roteiro</strong><small>Disponível neste workspace</small></div>
          <div className="done"><span>02</span><strong>Edição 9:16 &amp; Legendas</strong><small>CapCut REA: Karaokê, ganchos e marca d&apos;água</small></div>
          <div><span>03</span><strong>Distribuição conectada</strong><small>OAuth, upload e publicação via APIs oficiais</small></div>
        </div>
      </section>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { sceneAssetIds, sceneFormatOf, SCENE_FORMATS, isSceneFormat } from "@/lib/scene/geometry";
import { WHISPER_LANGUAGES, WHISPER_MODELS, isWhisperLanguage, isWhisperModel, type WhisperLanguage, type WhisperModel } from "@/lib/factory/whisper-models";
import { captionHasUnboundPrice } from "@/lib/scene/bindings";
import { canEditBrand } from "@/lib/scene/locks";
import { createDurationProbe, loadVideoDuration } from "@/lib/scene/media-probe";
import { reformatScene } from "@/lib/scene/templates";
import { rebuildReelsOverlay, reelsTexts } from "@/lib/scene/templates/smkon-reels";
import type { CaptionStyle, CaptionTrack, SceneDocument, VideoClip } from "@/lib/scene/types";
import { captionsFromScript, CAPTION_THEMES, clipAssetIds, clipAt, nextClipId, splitClipAt, timelineEnd } from "@/lib/scene/video";
import { withClips } from "@/lib/scene/video-edit";
import type { SavedScene, ScenePiece } from "../SceneSaveControl";
import { downloadBlob, fetchSignedUrls, inlineImageAssets } from "../scene-editor/export";
import { NumberField, SelectField, TextField } from "../scene-editor/fields";
import { MediaPicker, type PickedMedia } from "../scene-editor/MediaPicker";
import { useSceneEditor } from "../scene-editor/useSceneEditor";
import { runAutoCaptions, WhisperClient, type AutoCaptionsProgress } from "./auto-captions";
import { AutoCutsPanel } from "./AutoCutsPanel";
import { exportVideo, type VideoExportProgress } from "./export-video";
import { ServerRenderPanel } from "./ServerRenderPanel";
import { VideoPreview } from "./VideoPreview";

type Props = {
  initialScene: SceneDocument;
  /** O documento ainda não está salvo na peça (veio de um modelo): começa como alteração pendente. */
  unsaved?: boolean;
  piece: ScenePiece | null;
  role: string | null;
  onSaved: (saved: SavedScene) => void;
  onClose: () => void;
};

const STYLE_OPTIONS = (Object.keys(CAPTION_THEMES) as CaptionStyle[]).map((value) => ({ value, label: CAPTION_THEMES[value].label }));
const STAGE_LABEL: Record<VideoExportProgress["stage"], string> = {
  preparando: "Preparando",
  áudio: "Mixando o áudio",
  quadros: "Gerando os quadros",
  finalizando: "Finalizando",
};

export function formatTime(t: number): string {
  const minutes = Math.floor(t / 60);
  const seconds = t - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(1).padStart(4, "0").replace(".", ",")}`;
}

/** Duração de um vídeo pela URL (metadados), para limitar cortes ao tamanho do arquivo. */
const probeDuration = createDurationProbe(loadVideoDuration);

/**
 * Editor de vídeo próprio (F4): prévia desenhada do documento, linha do tempo com clipes
 * da biblioteca (cortar, aparar, reordenar, remover), legenda por palavra, textos do
 * template, formatos e exportação MP4 no navegador. Toda mudança é um passo do histórico.
 */
export function VideoEditor({ initialScene, unsaved = false, piece, role, onSaved, onClose }: Props) {
  const editor = useSceneEditor(initialScene);
  const { doc, run } = editor;
  const timeline = doc.video!;
  const canBrand = canEditBrand(role);
  const canWrite = role === null || canBrand;

  const [savedDoc, setSavedDoc] = useState<SceneDocument | null>(unsaved ? null : initialScene);
  const dirty = doc !== savedDoc;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedClip, setSelectedClip] = useState<string | null>(timeline.clips[0]?.id ?? null);
  const [selectedWord, setSelectedWord] = useState<number | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [images, setImages] = useState<Record<string, string>>({});
  const [sourceDurations, setSourceDurations] = useState<Record<string, number>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [script, setScript] = useState(() => (timeline.captions?.words ?? []).map((word) => word.text).join(" "));
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [abort, setAbort] = useState<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [asrModel, setAsrModel] = useState<WhisperModel>("base");
  const [asrLanguage, setAsrLanguage] = useState<WhisperLanguage>("portuguese");
  const [alignScript, setAlignScript] = useState(true);
  const [captioning, setCaptioning] = useState<AutoCaptionsProgress | null>(null);
  const [captionAbort, setCaptionAbort] = useState<AbortController | null>(null);
  const [captionNotes, setCaptionNotes] = useState<string[]>([]);
  const whisper = useRef<WhisperClient | null>(null);
  /** Documento mais recente, para a legenda automática (assíncrona) não aplicar sobre uma linha do tempo velha. */
  const latestDoc = useRef(doc);
  useEffect(() => {
    latestDoc.current = doc;
  }, [doc]);
  const captionRunning = useRef(false);

  // O worker do Whisper (e o modelo carregado nele) vive enquanto o editor está aberto.
  useEffect(() => () => whisper.current?.dispose(), []);

  const clipKey = clipAssetIds(doc).join(",");
  const imageKey = sceneAssetIds(doc).join(",");

  // URLs assinadas dos vídeos e duração de cada arquivo.
  useEffect(() => {
    const missing = clipKey ? clipKey.split(",").filter((id) => !urls[id]) : [];
    if (missing.length === 0) return;
    let active = true;
    fetchSignedUrls(missing)
      .then(async (signed) => {
        if (!active) return;
        setUrls((current) => ({ ...current, ...signed }));
        const durations: Record<string, number> = {};
        for (const [id, url] of Object.entries(signed)) durations[id] = await probeDuration(url).catch(() => 0);
        if (active) setSourceDurations((current) => ({ ...current, ...durations }));
      })
      .catch((err: unknown) => active && editor.setError(err instanceof Error ? err.message : "Não foi possível carregar os vídeos."));
    return () => {
      active = false;
    };
    // Busca só quando o conjunto de arquivos muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipKey]);

  useEffect(() => {
    if (!imageKey) return;
    let active = true;
    inlineImageAssets(imageKey.split(","))
      .then((inlined) => active && setImages(inlined))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [imageKey]);

  const clip = timeline.clips.find((item) => item.id === selectedClip) ?? null;
  const reels = useMemo(() => (doc.template?.id === "smkon-reels" && !doc.template.detached ? reelsTexts(doc) : null), [doc]);
  const captions = timeline.captions;
  const word = captions && selectedWord !== null ? captions.words[selectedWord] : undefined;

  /** Troca a trilha de clipes (com ou sem juntar) e ajusta duração, legenda e template. */
  function setClips(clips: VideoClip[], ripple = true, message?: string) {
    try {
      const next = withClips(doc, clips, { ripple });
      editor.replaceDoc(next);
      setTime((current) => Math.min(current, next.video!.duration - 0.01));
      if (message) setNotice(message);
    } catch (err) {
      editor.setError(err instanceof Error ? err.message : "Mudança recusada.");
    }
  }

  function updateClip(patch: Partial<VideoClip>) {
    if (!clip) return;
    const source = sourceDurations[clip.assetId];
    const next = { ...clip, ...patch };
    if (source && next.in + next.duration > source + 0.05) {
      editor.setError(`O arquivo tem ${source.toFixed(1).replace(".", ",")} s: início no arquivo + duração não podem passar disso.`);
      return;
    }
    setClips(timeline.clips.map((item) => (item.id === clip.id ? next : item)));
  }

  function split() {
    const active = clipAt(timeline, time);
    if (!active) return editor.setError("Coloque o cursor sobre um clipe para cortar.");
    const next = splitClipAt(doc, active.clip.id, time);
    if (!next) return editor.setError("Muito perto da borda do clipe para cortar.");
    editor.replaceDoc(next);
    setSelectedClip(active.clip.id);
    setNotice("Clipe cortado no cursor.");
  }

  function moveClip(direction: -1 | 1) {
    if (!clip) return;
    const index = timeline.clips.findIndex((item) => item.id === clip.id);
    const target = index + direction;
    if (target < 0 || target >= timeline.clips.length) return;
    const clips = [...timeline.clips];
    [clips[index], clips[target]] = [clips[target], clips[index]];
    setClips(clips.map((item, i) => ({ ...item, start: i })), true);
  }

  function removeClip() {
    if (!clip) return;
    if (timeline.clips.length === 1) return editor.setError("O vídeo precisa de ao menos um clipe.");
    setClips(timeline.clips.filter((item) => item.id !== clip.id), true, "Clipe removido; os seguintes foram juntados.");
    setSelectedClip(null);
  }

  async function addClip(media: PickedMedia) {
    setPickerOpen(false);
    const source = await probeDuration(media.url).catch(() => 0);
    if (!source) return editor.setError("Não foi possível ler a duração desse vídeo.");
    const start = timelineEnd(timeline);
    const room = 180 - start;
    if (room < 0.1) return editor.setError("O vídeo já tem 180 s, o limite.");
    const id = nextClipId(timeline);
    setUrls((current) => ({ ...current, [media.id]: media.url }));
    setSourceDurations((current) => ({ ...current, [media.id]: source }));
    setClips([...timeline.clips, { id, assetId: media.id, start, in: 0, duration: Math.round(Math.min(source, room) * 1000) / 1000 }], false);
    setSelectedClip(id);
    if (media.licenseStatus !== "valid") setNotice(`"${media.name}" não tem licença comercial válida: a publicação fica bloqueada até registrar.`);
  }

  function setCaptions(track: CaptionTrack | null) {
    run({ op: "video.update", patch: { captions: track } });
  }

  function captionsFromText() {
    const words = captionsFromScript(script, 0, timeline.duration);
    if (words.length === 0) return editor.setError("Escreva o roteiro para gerar a legenda.");
    setCaptions({
      style: captions?.style ?? "hormozi",
      y: captions?.y ?? Math.round(doc.height * 0.8),
      size: captions?.size ?? Math.round(doc.width * 0.067),
      words,
    });
    setSelectedWord(null);
    setNotice(`${words.length} palavras distribuídas pelo vídeo. Ajuste o tempo de cada uma na linha do tempo.`);
  }

  /**
   * Legenda automática grátis (Fábrica R3): Whisper no navegador sobre o áudio do vídeo
   * montado. Sem fala, fica a legenda atual ou a do roteiro. Vira um passo do histórico.
   */
  async function autoCaptions() {
    // Ref, não estado: um clique duplo antes do re-render não abre duas execuções.
    if (captionRunning.current) return;
    captionRunning.current = true;
    const startedWith = JSON.stringify({ clips: timeline.clips, duration: timeline.duration });
    const controller = new AbortController();
    setCaptionAbort(controller);
    setCaptioning({ stage: "áudio", ratio: 0 });
    setCaptionNotes([]);
    editor.setError(null);
    whisper.current ??= new WhisperClient();
    try {
      const result = await runAutoCaptions(doc, {
        model: asrModel,
        language: asrLanguage,
        script,
        alignScript,
        client: whisper.current,
        onProgress: setCaptioning,
        signal: controller.signal,
      });
      setCaptionNotes(result.notes);
      if (result.words.length === 0) return editor.setError(result.notes.at(-1) ?? "Sem legenda possível.");
      // Clipes mudaram durante a transcrição: as palavras estariam fora do tempo.
      const now = latestDoc.current;
      if (!now.video || JSON.stringify({ clips: now.video.clips, duration: now.video.duration }) !== startedWith) {
        return editor.setError("Os clipes mudaram durante a transcrição: a legenda não foi aplicada. Gere de novo.");
      }
      if (result.source !== "current") {
        const current = now.video.captions;
        const applied = run({
          op: "video.update",
          patch: {
            captions: {
              style: current?.style ?? "hormozi",
              y: current?.y ?? Math.round(now.height * 0.8),
              size: current?.size ?? Math.round(now.width * 0.067),
              words: result.words,
            },
          },
        });
        if (!applied) return;
        setSelectedWord(null);
      }
      setNotice(
        result.source === "transcription"
          ? `Legenda automática: ${result.words.length} palavras transcritas no seu navegador. Confira e ajuste palavra por palavra.`
          : result.source === "script"
            ? "Sem fala no vídeo: a legenda saiu do roteiro."
            : "Sem fala no vídeo: a legenda atual foi mantida.",
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") setNotice("Legenda automática cancelada.");
      else editor.setError(err instanceof Error ? `Legenda automática: ${err.message}` : "Não foi possível gerar a legenda automática.");
    } finally {
      captionRunning.current = false;
      setCaptioning(null);
      setCaptionAbort(null);
    }
  }

  function captioningLabel(progress: AutoCaptionsProgress): string {
    if (progress.stage === "áudio") return `Lendo o áudio… ${Math.round(progress.ratio * 100)}%`;
    if (progress.stage === "modelo") {
      const mb = (bytes: number) => Math.round(bytes / 1_000_000);
      return progress.total > 0 ? `Baixando o modelo (só na primeira vez)… ${mb(progress.loaded)} de ${mb(progress.total)} MB` : "Baixando o modelo…";
    }
    return "Transcrevendo no seu navegador…";
  }

  function updateWord(patch: { text?: string; start?: number; end?: number }) {
    if (!captions || selectedWord === null) return;
    const words = captions.words.map((item, index) => (index === selectedWord ? { ...item, ...patch } : item));
    if (patch.text !== undefined && (!patch.text.trim() || /\s/.test(patch.text.trim()))) {
      return editor.setError("Uma palavra por vez, sem espaços.");
    }
    setCaptions({ ...captions, words });
  }

  function changeTemplate(change: { hook?: string; cta?: string; captionStyle?: CaptionStyle }) {
    const next = rebuildReelsOverlay(doc, change);
    if (!next) return editor.setError("Texto inválido (gancho até 60 e chamada até 40 caracteres).");
    editor.replaceDoc(next);
  }

  function changeFormat(value: string) {
    if (!isSceneFormat(value)) return;
    const result = reformatScene(doc, value);
    editor.replaceDoc(result.doc);
    setNotice(result.via === "template" ? `Formato ${value} refeito pelo template.` : `Formato ${value}: textos adaptados; confira a prévia.`);
  }

  async function exportMp4() {
    setPlaying(false);
    setNotice(null);
    const controller = new AbortController();
    setAbort(controller);
    try {
      const result = await exportVideo(doc, setProgress, controller.signal);
      const format = (sceneFormatOf(doc) ?? `${doc.width}x${doc.height}`).replace(":", "x");
      downloadBlob(result.blob, `smkon-video-${format}.mp4`);
      const codecs = `${result.videoCodec === "avc" ? "H.264" : result.videoCodec.toUpperCase()}${result.audioCodec ? ` + ${result.audioCodec === "aac" ? "AAC" : result.audioCodec.toUpperCase()}` : ", sem áudio"}`;
      setNotice(
        result.compatible
          ? `MP4 gerado (${codecs}).`
          : `MP4 gerado (${codecs}). Este navegador não codifica ${result.videoCodec !== "avc" ? "H.264" : "áudio AAC"}, que Instagram e TikTok pedem: para publicar, exporte no Chrome ou Edge.`,
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        editor.setError(err instanceof Error ? err.message : "Não foi possível gerar o vídeo.");
      }
    } finally {
      setProgress(null);
      setAbort(null);
    }
  }

  async function save() {
    if (!piece) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/content/scene", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: piece.id, scene: doc, expectedHash: piece.contentHash }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível salvar o vídeo.");
      setSavedDoc(doc);
      onSaved(body as SavedScene);
      setNotice(`Vídeo salvo na peça (versão ${(body as SavedScene).version}).`);
    } catch (err) {
      editor.setError(err instanceof Error ? err.message : "Não foi possível salvar o vídeo.");
    } finally {
      setSaving(false);
    }
  }

  function seekFromTrack(event: ReactMouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setPlaying(false);
    setTime(Math.min(timeline.duration - 0.01, ratio * timeline.duration));
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === " ") {
      event.preventDefault();
      setPlaying((current) => !current);
    } else if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) editor.redo();
      else editor.undo();
    }
  }

  const pct = (t: number) => `${(t / timeline.duration) * 100}%`;
  const format = sceneFormatOf(doc);
  const exporting = progress !== null;

  return (
    <section className="video-editor" aria-label="Editor de vídeo" onKeyDown={onKeyDown}>
      <div className="scene-toolbar" role="toolbar" aria-label="Ferramentas do vídeo">
        <div className="scene-toolbar-group">
          <button type="button" className="btn-canvas-action primary" onClick={() => setPlaying((current) => !current)} disabled={exporting}>
            {playing ? "Pausar" : "Tocar"}
          </button>
          <span className="video-time" aria-live="off" data-testid="video-time">
            {formatTime(time)} / {formatTime(timeline.duration)}
          </span>
        </div>
        <div className="scene-toolbar-group">
          <button type="button" className="btn-canvas-action" onClick={editor.undo} disabled={!editor.canUndo}>Desfazer</button>
          <button type="button" className="btn-canvas-action" onClick={editor.redo} disabled={!editor.canRedo}>Refazer</button>
        </div>
        <label className="scene-field scene-format">
          <span>Formato</span>
          <select value={format ?? "custom"} onChange={(event) => changeFormat(event.target.value)} disabled={exporting}>
            {!format && <option value="custom">{`${doc.width}×${doc.height}`}</option>}
            {Object.keys(SCENE_FORMATS).map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>
        <div className="scene-toolbar-group scene-toolbar-end">
          {exporting ? (
            <button type="button" className="btn-canvas-action" onClick={() => abort?.abort()}>Cancelar exportação</button>
          ) : (
            <button type="button" className="btn-canvas-action" onClick={exportMp4}>Exportar MP4</button>
          )}
          <button
            type="button"
            className="btn-canvas-action primary"
            onClick={save}
            disabled={!piece || !canWrite || saving || !dirty || exporting}
            title={!piece ? "Salve a peça antes" : !canWrite ? "Só owner ou admin salva" : undefined}
          >
            {saving ? "Salvando…" : dirty ? "Salvar na peça" : "Salvo"}
          </button>
          <button type="button" className="btn-canvas-action" onClick={() => (dirty && !confirmClose ? setConfirmClose(true) : onClose())}>
            {confirmClose ? "Fechar sem salvar" : "Fechar editor"}
          </button>
        </div>
      </div>

      {confirmClose && <p className="scene-save-hint" role="status">Há alterações não salvas. Clique de novo para fechar mesmo assim.</p>}
      {!piece && <p className="scene-save-hint">Salve a peça (briefing acima) para guardar o vídeo nela. Exportar funciona sem salvar.</p>}
      {piece?.approved && dirty && <p className="scene-save-hint">A peça está aprovada: salvar cria uma versão nova, que precisa de nova aprovação.</p>}
      {editor.error && <p className="scene-save-error" role="alert">{editor.error}</p>}
      {notice && <p className="scene-save-ok" aria-live="polite">{notice}</p>}
      {progress && (
        <div className="video-progress" role="progressbar" aria-label="Exportando o vídeo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.ratio * 100)}>
          <span>{STAGE_LABEL[progress.stage]} · {Math.round(progress.ratio * 100)}%</span>
          <span className="video-progress-bar" style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
        </div>
      )}

      <div className="video-editor-grid">
        <div className="video-stage">
          <div className="video-frame" style={{ aspectRatio: `${doc.width} / ${doc.height}` }}>
            <VideoPreview
              doc={doc}
              urls={urls}
              images={images}
              time={time}
              playing={playing}
              onTime={setTime}
              onEnded={() => setPlaying(false)}
            />
          </div>
          <input
            type="range"
            className="video-scrubber"
            aria-label="Posição no vídeo"
            min={0}
            max={timeline.duration}
            step={0.01}
            value={time}
            onChange={(event) => {
              setPlaying(false);
              setTime(Number(event.target.value));
            }}
          />
        </div>

        <div className="video-side">
          {pickerOpen && <MediaPicker kind="video" onPick={addClip} onClose={() => setPickerOpen(false)} />}

          {reels && (
            <section className="scene-panel" aria-label="Textos do vídeo">
              <h3 className="scene-panel-title">Textos do vídeo</h3>
              <div className="scene-fields">
                <TextField label="Gancho (início)" value={reels.hook ?? ""} maxLength={60} onCommit={(hook) => changeTemplate({ hook })} />
                <TextField label="Chamada final" value={reels.cta ?? ""} maxLength={40} onCommit={(cta) => changeTemplate({ cta })} />
              </div>
            </section>
          )}

          <section className="scene-panel" aria-label="Clipe selecionado">
            <h3 className="scene-panel-title">{clip ? `Clipe ${timeline.clips.indexOf(clip) + 1} de ${timeline.clips.length}` : "Clipes"}</h3>
            <div className="offer-actions">
              <button type="button" className="btn-canvas-action" onClick={() => setPickerOpen((open) => !open)}>+ Vídeo</button>
              <button type="button" className="btn-canvas-action" onClick={split}>Cortar no cursor</button>
            </div>
            {clip && (
              <>
                <div className="scene-fields">
                  <NumberField label="Início no arquivo (s)" value={clip.in} min={0} max={86_400} step={0.1} onCommit={(value) => updateClip({ in: value })} />
                  <NumberField label="Duração (s)" value={clip.duration} min={0.1} max={180} step={0.1} onCommit={(value) => updateClip({ duration: value })} />
                  <NumberField label="Volume %" value={Math.round((clip.volume ?? 1) * 100)} min={0} max={100} onCommit={(value) => updateClip({ volume: value >= 100 ? undefined : value / 100 })} />
                  <SelectField
                    label="Encaixe"
                    value={clip.fit ?? "cover"}
                    options={[{ value: "cover", label: "Preencher" }, { value: "contain", label: "Caber inteiro" }]}
                    onCommit={(fit) => updateClip({ fit: fit === "cover" ? undefined : fit })}
                  />
                </div>
                <div className="offer-actions">
                  <button type="button" className="btn-canvas-action" onClick={() => moveClip(-1)} aria-label="Mover clipe para antes">←</button>
                  <button type="button" className="btn-canvas-action" onClick={() => moveClip(1)} aria-label="Mover clipe para depois">→</button>
                  <button type="button" className="btn-canvas-action" onClick={removeClip}>Remover clipe</button>
                </div>
              </>
            )}
          </section>

          <AutoCutsPanel
            doc={doc}
            canBrand={canBrand}
            onSeek={(t) => {
              setPlaying(false);
              setTime(Math.min(t, timeline.duration - 0.01));
            }}
            onApply={(next, summary) => {
              editor.replaceDoc(next);
              setPlaying(false);
              setTime((current) => Math.min(current, next.video!.duration - 0.01));
              setSelectedClip(next.video!.clips[0]?.id ?? null);
              setSelectedWord(null);
              setNotice(summary);
            }}
          />

          <section className="scene-panel" aria-label="Legenda">
            <h3 className="scene-panel-title">Legenda</h3>
            <label className="scene-field scene-field-wide">
              <span>Roteiro (uma legenda por palavra)</span>
              <textarea rows={3} value={script} maxLength={6000} onChange={(event) => setScript(event.target.value)} />
            </label>
            <div className="offer-actions">
              <button type="button" className="btn-canvas-action" onClick={captionsFromText}>Gerar legenda do roteiro</button>
              {captions && <button type="button" className="btn-canvas-action" onClick={() => setCaptions(null)}>Remover legenda</button>}
            </div>
            <div className="scene-subpanel" role="group" aria-label="Legenda automática">
              <p className="scene-save-hint">
                Legenda automática grátis: o Whisper roda no seu navegador sobre o áudio do vídeo montado (o áudio não sai do computador). O modelo
                é baixado uma vez. Sem fala no vídeo, fica a legenda do roteiro.
              </p>
              <div className="scene-fields">
                <SelectField
                  label="Idioma da fala"
                  value={asrLanguage}
                  options={WHISPER_LANGUAGES}
                  disabled={captioning !== null}
                  onCommit={(value) => isWhisperLanguage(value) && setAsrLanguage(value)}
                />
                <SelectField
                  label="Modelo"
                  value={asrModel}
                  options={(Object.keys(WHISPER_MODELS) as WhisperModel[]).map((key) => ({ value: key, label: WHISPER_MODELS[key].label }))}
                  disabled={captioning !== null}
                  onCommit={(value) => isWhisperModel(value) && setAsrModel(value)}
                />
              </div>
              <label className="scene-check">
                <input type="checkbox" checked={alignScript} disabled={captioning !== null} onChange={(event) => setAlignScript(event.target.checked)} />
                <span>Usar a grafia do roteiro nas palavras que baterem</span>
              </label>
              <div className="offer-actions">
                <button type="button" className="btn-canvas-action primary" onClick={autoCaptions} disabled={captioning !== null || timeline.clips.length === 0}>
                  {captioning ? "Gerando legenda…" : "Legenda automática"}
                </button>
                {captioning && captionAbort && (
                  <button type="button" className="btn-canvas-action" onClick={() => captionAbort.abort()}>
                    Cancelar
                  </button>
                )}
              </div>
              {captioning && (
                <p className="scene-save-hint" role="status" data-testid="auto-captions-progress">
                  {captioningLabel(captioning)}
                </p>
              )}
              {captions && captionHasUnboundPrice(captions.words) && (
                <p className="scene-save-error" role="note">
                  A legenda mostra um preço sem vínculo com a evidência (dito na fala ou digitado). Confira se bate com o preço verificado antes de
                  aprovar.
                </p>
              )}
              {captionNotes.length > 0 && (
                <ul className="factory-notes" aria-label="Observações da legenda automática">
                  {captionNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
            {captions && (
              <div className="scene-fields">
                <SelectField label="Estilo" value={captions.style} options={STYLE_OPTIONS} onCommit={(style) => (reels ? changeTemplate({ captionStyle: style }) : setCaptions({ ...captions, style }))} />
                <NumberField label="Tamanho" value={captions.size} min={12} max={200} onCommit={(size) => setCaptions({ ...captions, size })} />
                <NumberField label="Altura (px)" value={captions.y} min={0} max={doc.height} onCommit={(y) => setCaptions({ ...captions, y })} />
              </div>
            )}
            {word && (
              <div className="scene-fields" aria-label="Palavra selecionada">
                <TextField label="Palavra" value={word.text} maxLength={40} onCommit={(text) => updateWord({ text: text.trim() })} />
                <NumberField label="Início (s)" value={word.start} min={0} max={timeline.duration} step={0.05} onCommit={(start) => updateWord({ start })} />
                <NumberField label="Fim (s)" value={word.end} min={0} max={timeline.duration} step={0.05} onCommit={(end) => updateWord({ end })} />
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="video-timeline" aria-label="Linha do tempo">
        <div className="video-track-label">Vídeo</div>
        <div className="video-track" onClick={seekFromTrack} data-testid="video-track">
          {timeline.clips.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={item.id === selectedClip ? "video-clip selected" : "video-clip"}
              style={{ left: pct(item.start), width: pct(item.duration) }}
              aria-pressed={item.id === selectedClip}
              aria-label={`Clipe ${index + 1}: ${formatTime(item.start)} a ${formatTime(item.start + item.duration)}`}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedClip(item.id);
                setPlaying(false);
                setTime(item.start);
              }}
            >
              {index + 1}
            </button>
          ))}
          <span className="video-playhead" style={{ left: pct(time) }} aria-hidden="true" />
        </div>
        <div className="video-track-label">Legenda</div>
        <div className="video-track video-track-words" onClick={seekFromTrack}>
          {(captions?.words ?? []).map((item, index) => (
            <button
              type="button"
              key={`${index}-${item.start}`}
              className={index === selectedWord ? "video-word selected" : "video-word"}
              style={{ left: pct(item.start), width: pct(item.end - item.start) }}
              title={`${item.text} (${formatTime(item.start)})`}
              aria-label={`Palavra ${item.text}`}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedWord(index);
                setPlaying(false);
                setTime(item.start);
              }}
            />
          ))}
          <span className="video-playhead" style={{ left: pct(time) }} aria-hidden="true" />
        </div>
        <div className="video-track-label">Textos</div>
        <div className="video-track video-track-layers" onClick={seekFromTrack}>
          {doc.pages[0].layers
            .filter((layer) => layer.time && layer.type === "text")
            .map((layer) => (
              <span key={layer.id} className="video-layer-bar" style={{ left: pct(layer.time!.start), width: pct(layer.time!.end - layer.time!.start) }}>
                {layer.name ?? layer.id}
              </span>
            ))}
          <span className="video-playhead" style={{ left: pct(time) }} aria-hidden="true" />
        </div>
      </section>
      <p className="scene-save-hint">Espaço toca e pausa; clique na linha do tempo para ir a um ponto; Ctrl+Z desfaz.</p>
      <ServerRenderPanel piece={piece} dirty={dirty} canWrite={canWrite} />
    </section>
  );
}

"use client";

import { useState } from "react";
import { SCENE_FORMATS, type SceneFormat } from "@/lib/scene/geometry";
import { REELS_DEFAULTS, reelsToScene } from "@/lib/scene/templates/smkon-reels";
import type { CaptionStyle, SceneDocument } from "@/lib/scene/types";
import { CAPTION_THEMES } from "@/lib/scene/video";
import { MediaPicker, type PickedMedia } from "../scene-editor/MediaPicker";

type Chosen = PickedMedia & { duration: number };

function probe(url: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = () => resolve(0);
    video.src = url;
  });
}

/**
 * Novo vídeo da marca (F4): escolhe os vídeos da biblioteca na ordem, o gancho, a
 * chamada final, o estilo da legenda e o roteiro; o template "smkon-reels" monta a
 * linha do tempo e o editor abre para ajustar.
 */
export function VideoStudio({ onEdit }: { onEdit: (doc: SceneDocument) => void }) {
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [format, setFormat] = useState<SceneFormat>(REELS_DEFAULTS.aspectRatio);
  const [hook, setHook] = useState(REELS_DEFAULTS.hook);
  const [cta, setCta] = useState(REELS_DEFAULTS.cta);
  const [style, setStyle] = useState<CaptionStyle>(REELS_DEFAULTS.captionStyle);
  const [script, setScript] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function pick(media: PickedMedia) {
    setPickerOpen(false);
    const duration = await probe(media.url);
    if (!duration) return setError(`Não foi possível ler "${media.name}". Confira se o arquivo é um vídeo válido.`);
    setError(null);
    setChosen((current) => [...current, { ...media, duration }]);
  }

  function build() {
    try {
      onEdit(reelsToScene({ aspectRatio: format, hook: hook.trim(), cta: cta.trim(), captionStyle: style }, chosen.map((item) => ({ assetId: item.id, duration: item.duration })), script));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível montar o vídeo.");
    }
  }

  const total = chosen.reduce((sum, item) => sum + item.duration, 0);

  return (
    <div className="offer-studio video-studio">
      <div className="offer-pane">
        <h3 className="scene-panel-title">Vídeos da biblioteca</h3>
        <p className="scene-save-hint">Os clipes entram nesta ordem. Sem licença comercial válida, a publicação fica bloqueada até registrar.</p>
        <ol className="video-chosen" aria-label="Vídeos escolhidos">
          {chosen.map((item, index) => (
            <li key={`${item.id}-${index}`}>
              <span className="offer-product-name">{item.name}</span>
              <span className="offer-product-price">{item.duration.toFixed(1).replace(".", ",")} s · {item.licenseStatus === "valid" ? "licenciado" : "sem licença válida"}</span>
              <button type="button" className="btn-canvas-action" aria-label={`Tirar ${item.name}`} onClick={() => setChosen((current) => current.filter((_, i) => i !== index))}>
                ✕
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="btn-canvas-action" onClick={() => setPickerOpen((open) => !open)} aria-expanded={pickerOpen}>
          + Vídeo
        </button>
        {pickerOpen && <MediaPicker kind="video" onPick={pick} onClose={() => setPickerOpen(false)} />}
        {chosen.length > 0 && <p className="scene-save-hint">Total: {total.toFixed(1).replace(".", ",")} s{total > 180 ? " (o vídeo para em 180 s)" : ""}.</p>}
      </div>

      <div className="offer-pane">
        <h3 className="scene-panel-title">Vídeo</h3>
        <div className="scene-fields">
          <label className="scene-field">
            <span>Formato</span>
            <select value={format} onChange={(event) => setFormat(event.target.value as SceneFormat)}>
              {Object.keys(SCENE_FORMATS).map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="scene-field">
            <span>Estilo da legenda</span>
            <select value={style} onChange={(event) => setStyle(event.target.value as CaptionStyle)}>
              {(Object.keys(CAPTION_THEMES) as CaptionStyle[]).map((item) => (
                <option key={item} value={item}>{CAPTION_THEMES[item].label}</option>
              ))}
            </select>
          </label>
          <label className="scene-field scene-field-wide">
            <span>Gancho (primeiros 3 s)</span>
            <input value={hook} maxLength={60} onChange={(event) => setHook(event.target.value)} />
          </label>
          <label className="scene-field scene-field-wide">
            <span>Chamada final (últimos 3 s)</span>
            <input value={cta} maxLength={40} onChange={(event) => setCta(event.target.value)} />
          </label>
          <label className="scene-field scene-field-wide">
            <span>Roteiro para a legenda (opcional)</span>
            <textarea rows={4} value={script} maxLength={6000} onChange={(event) => setScript(event.target.value)} />
          </label>
        </div>
        {error && <p className="scene-save-error" role="alert">{error}</p>}
        <div className="offer-actions">
          <button type="button" className="btn-canvas-action primary" onClick={build} disabled={chosen.length === 0 || !hook.trim() || !cta.trim()}>
            Montar vídeo
          </button>
        </div>
        <p className="scene-save-hint">A legenda sai do roteiro com tempo estimado; ajuste palavra por palavra no editor.</p>
      </div>
    </div>
  );
}

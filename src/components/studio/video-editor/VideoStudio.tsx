"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { assertScriptScene, scriptToReelsScene, timeScript, USABLE_PATTERNS, type ReelsScript, type ScriptPattern, type TimedScript } from "@/lib/factory/script";
import { HOOK_TAG_LABEL } from "@/lib/references/types";
import { formatDateBr, type BindingData } from "@/lib/scene/bindings";
import { SCENE_FORMATS, type SceneFormat } from "@/lib/scene/geometry";
import { REELS_DEFAULTS, reelsDuration, reelsToScene } from "@/lib/scene/templates/smkon-reels";
import type { CaptionStyle, SceneDocument } from "@/lib/scene/types";
import { CAPTION_THEMES } from "@/lib/scene/video";
import { MediaPicker, type PickedMedia } from "../scene-editor/MediaPicker";

type Chosen = PickedMedia & { duration: number };
type ProductOption = { id: string; name: string; status: string };
type Generated = { script: ReelsScript; timed: TimedScript; bindingData: BindingData };

/** Hoje no fuso de Brasília (aaaa-mm-dd), para o campo de data. */
function todayBrt(): string {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function fetchJson(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Falha na requisição.");
  return body;
}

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
 *
 * Roteiro automático (Fábrica R2): a partir do produto, das evidências verificadas e
 * dos padrões das referências, preenche gancho, chamada e roteiro, e o vídeo ganha o
 * preço ligado à evidência (com fonte e data) no trecho do preço. Tudo continua
 * editável; publicar segue exigindo a aprovação da versão exata.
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
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productId, setProductId] = useState("");
  const [pattern, setPattern] = useState<ScriptPattern | "">("");
  const [publishOn, setPublishOn] = useState(todayBrt);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [builtNotes, setBuiltNotes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    fetchJson(`/api/products?limit=100${query ? `&q=${encodeURIComponent(query)}` : ""}`)
      .then((body) => {
        if (!active) return;
        const items = ((body.items ?? []) as ProductOption[]).filter((item) => item.status !== "archived");
        setProductsError(null);
        setProducts(items);
        // Busca com um único resultado: já fica escolhido.
        setProductId((current) => (items.some((item) => item.id === current) ? current : items.length === 1 ? items[0].id : ""));
      })
      .catch((err: unknown) => active && setProductsError(err instanceof Error ? err.message : "Não foi possível carregar os produtos."));
    return () => {
      active = false;
    };
  }, [query]);

  async function pick(media: PickedMedia) {
    setPickerOpen(false);
    const duration = await probe(media.url);
    if (!duration) return setError(`Não foi possível ler "${media.name}". Confira se o arquivo é um vídeo válido.`);
    setError(null);
    setChosen((current) => [...current, { ...media, duration }]);
  }

  const sources = useMemo(() => chosen.map((item) => ({ assetId: item.id, duration: item.duration })), [chosen]);
  const total = chosen.reduce((sum, item) => sum + item.duration, 0);

  /** Roteiro cronometrado na duração atual dos clipes (muda quando a lista de vídeos muda). */
  const live = useMemo(
    () => (generated ? timeScript(generated.script, chosen.length ? reelsDuration(sources) : generated.timed.duration) : null),
    [generated, sources, chosen.length],
  );
  /** Últimos textos preenchidos pelo roteiro: o que a pessoa não mexeu acompanha a duração nova. */
  const autoFilled = useRef<{ hook: string; cta: string; narration: string } | null>(null);
  useEffect(() => {
    if (!live) return;
    const previous = autoFilled.current;
    if (previous) {
      setHook((current) => (current === previous.hook ? live.hook : current));
      setCta((current) => (current === previous.cta ? live.cta : current));
      setScript((current) => (current === previous.narration ? live.narration : current));
    }
    autoFilled.current = { hook: live.hook, cta: live.cta, narration: live.narration };
  }, [live]);

  async function generate() {
    if (!productId) return;
    setGenerating(true);
    setError(null);
    setBuiltNotes(null);
    try {
      const body = (await fetchJson("/api/factory/script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, duration: chosen.length ? reelsDuration(sources) : 30, publishOn, ...(pattern ? { pattern } : {}) }),
      })) as Generated;
      autoFilled.current = null;
      setGenerated(body);
      setHook(body.timed.hook);
      setCta(body.timed.cta);
      setScript(body.timed.narration);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível montar o roteiro.");
    } finally {
      setGenerating(false);
    }
  }

  function discardScript() {
    setGenerated(null);
    autoFilled.current = null;
    setBuiltNotes(null);
    setHook(REELS_DEFAULTS.hook);
    setCta(REELS_DEFAULTS.cta);
    setScript("");
  }

  /** Produto, padrão ou data mudaram: o roteiro gerado não vale mais (gere de novo). */
  function discardIfGenerated() {
    if (generated) discardScript();
  }

  function build() {
    try {
      if (generated) {
        // Só o que a pessoa trocou sobrepõe o roteiro; o resto é recalculado na duração real.
        const { doc, timed } = scriptToReelsScene(generated.script, sources, {
          aspectRatio: format,
          captionStyle: style,
          ...(live && hook.trim() !== live.hook ? { hook: hook.trim() } : {}),
          ...(live && cta.trim() !== live.cta ? { cta: cta.trim() } : {}),
          ...(live && script.trim() !== live.narration ? { narration: script } : {}),
        });
        assertScriptScene(doc, generated.bindingData);
        setBuiltNotes(timed.notes);
        onEdit(doc);
        return;
      }
      onEdit(reelsToScene({ aspectRatio: format, hook: hook.trim(), cta: cta.trim(), captionStyle: style }, sources, script));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível montar o vídeo.");
    }
  }

  async function copyCaption() {
    if (!live) return;
    try {
      await navigator.clipboard.writeText(live.caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar: selecione o texto e copie.");
    }
  }

  const price = generated?.script.price ?? null;
  const notes = builtNotes ?? live?.notes ?? [];

  return (
    <div className="offer-studio video-studio">
      <section className="offer-pane" aria-labelledby="factory-script-title">
        <h3 className="scene-panel-title" id="factory-script-title">Roteiro automático</h3>
        <p className="scene-save-hint">
          Por regras, sem custo: gancho, benefícios e prova saem das evidências verificadas do produto; o padrão do gancho, das suas
          referências. O preço entra na tela ligado à evidência, com fonte e data, e nunca na fala.
        </p>
        <form
          className="offer-search"
          role="search"
          aria-label="Buscar produto para o roteiro"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(search.trim());
          }}
        >
          <label className="scene-field">
            <span>Buscar produto</span>
            <input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <button type="submit" className="btn-canvas-action">Buscar</button>
        </form>
        <div className="scene-fields">
          <label className="scene-field scene-field-wide">
            <span>Produto</span>
            <select value={productId} onChange={(event) => { discardIfGenerated(); setProductId(event.target.value); }}>
              <option value="">Escolha um produto</option>
              {products.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label className="scene-field">
            <span>Padrão do gancho</span>
            <select value={pattern} onChange={(event) => { discardIfGenerated(); setPattern(event.target.value as ScriptPattern | ""); }}>
              <option value="">Pelas referências</option>
              {USABLE_PATTERNS.map((item) => (
                <option key={item} value={item}>{HOOK_TAG_LABEL[item]}</option>
              ))}
            </select>
          </label>
          <label className="scene-field">
            <span>Dia da publicação</span>
            <input type="date" value={publishOn} min={todayBrt()} onChange={(event) => { discardIfGenerated(); setPublishOn(event.target.value); }} />
          </label>
        </div>
        {productsError && <p className="scene-save-error" role="alert">{productsError}</p>}
        <div className="offer-actions">
          <button type="button" className="btn-canvas-action primary" onClick={generate} disabled={!productId || generating}>
            {generating ? "Gerando…" : generated ? "Gerar de novo" : "Gerar roteiro"}
          </button>
          {generated && (
            <button type="button" className="btn-canvas-action" onClick={discardScript}>
              Descartar roteiro
            </button>
          )}
        </div>
        {!chosen.length && <p className="scene-save-hint">Sem vídeos escolhidos, o roteiro é feito para 30 s e se ajusta à duração real ao montar.</p>}
        {generated && live && (
          <div className="factory-script" data-testid="factory-script">
            <p className="scene-save-hint">{generated.script.patternReason}</p>
            <p className={price && live.priceWindow ? "factory-price" : "factory-price missing"}>
              {price && live.priceWindow
                ? `${price.price} · ${price.priceSource} · vale para publicar até ${formatDateBr(`${price.validUntil}T12:00:00Z`)}`
                : "Sem preço neste vídeo (veja o motivo abaixo)."}
            </p>
            <ol className="factory-beats" aria-label="Trechos do roteiro">
              {live.beats.map((beat, index) => (
                <li key={`${beat.role}-${index}`}>
                  <span className="factory-beat-time">{beat.start.toFixed(1).replace(".", ",")}–{beat.end.toFixed(1).replace(".", ",")} s</span> {beat.text}
                </li>
              ))}
            </ol>
            <label className="scene-field scene-field-wide">
              <span>Legenda sugerida do post</span>
              <textarea rows={5} readOnly value={live.caption} />
            </label>
            {price && live.priceWindow && (
              <p className="scene-save-hint">
                O preço desta legenda vale para publicar até {formatDateBr(`${price.validUntil}T12:00:00Z`)}. Depois disso, gere de novo com
                uma evidência nova.
              </p>
            )}
            <button type="button" className="btn-canvas-action" onClick={copyCaption}>
              {copied ? "Copiada" : "Copiar legenda"}
            </button>
          </div>
        )}
        {notes.length > 0 && (
          <ul className="factory-notes" aria-label="Observações do roteiro">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </section>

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
        <p className="scene-save-hint">
          {generated
            ? "Roteiro automático: cada trecho no seu tempo (gancho nos 3 primeiros segundos, chamada nos 3 últimos) e o preço ligado na tela. Ajuste palavra por palavra no editor."
            : "A legenda sai do roteiro com tempo estimado; ajuste palavra por palavra no editor."}
        </p>
      </div>
    </div>
  );
}

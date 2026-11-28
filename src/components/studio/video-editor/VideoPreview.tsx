"use client";

import { useEffect, useRef } from "react";
import type { SceneDocument } from "@/lib/scene/types";
import { clipAt, overlayKey, renderVideoOverlaySvg } from "@/lib/scene/video";
import { svgToImage } from "../scene-editor/export";

type Props = {
  doc: SceneDocument;
  /** URL assinada de cada vídeo da biblioteca usado nos clipes. */
  urls: Record<string, string>;
  /** Imagens da camada de cima já como data URL. */
  images: Record<string, string>;
  time: number;
  playing: boolean;
  onTime: (t: number) => void;
  onEnded: () => void;
};

/** Escala da prévia: metade do documento basta na tela e alivia o desenho a cada quadro. */
const PREVIEW_SCALE = 0.5;

function drawFit(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, width: number, height: number, fit: "cover" | "contain") {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const scale = fit === "cover" ? Math.max(width / vw, height / vh) : Math.min(width / vw, height / vh);
  const w = vw * scale;
  const h = vh * scale;
  ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
}

/**
 * Prévia do vídeo desenhada no canvas a partir do documento: o clipe ativo (elemento
 * <video> por arquivo, com o som do clipe) e a camada de cima por chave (só refaz a
 * imagem quando um texto entra/sai ou a palavra falada muda).
 */
export function VideoPreview({ doc, urls, images, time, playing, onTime, onEnded }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const overlays = useRef(new Map<string, HTMLImageElement | "loading">());
  const docRef = useRef(doc);
  const timeRef = useRef(time);
  docRef.current = doc;
  timeRef.current = time;

  // Um elemento <video> por arquivo (src assinado; crossOrigin para o canvas não ficar "sujo").
  useEffect(() => {
    for (const [id, url] of Object.entries(urls)) {
      if (videos.current.has(id)) continue;
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.preload = "auto";
      video.playsInline = true;
      video.src = url;
      videos.current.set(id, video);
    }
  }, [urls]);

  useEffect(() => {
    const pool = videos.current;
    return () => {
      for (const video of pool.values()) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      pool.clear();
    };
  }, []);

  // Documento mudou: a camada de cima precisa ser refeita.
  useEffect(() => {
    overlays.current.clear();
  }, [doc, images]);

  function overlayFor(current: SceneDocument, t: number): HTMLImageElement | null {
    const key = overlayKey(current, t);
    const cached = overlays.current.get(key);
    if (cached && cached !== "loading") return cached;
    if (!cached) {
      overlays.current.set(key, "loading");
      void svgToImage(renderVideoOverlaySvg(current, t, { idPrefix: "vp", resolveAsset: (id) => images[id] }))
        .then((image) => {
          overlays.current.set(key, image);
          if (!playing) draw(timeRef.current);
        })
        .catch(() => overlays.current.delete(key));
    }
    return null;
  }

  function draw(t: number) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const current = docRef.current;
    if (!canvas || !ctx || !current.video) return;
    const { width, height } = canvas;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);
    const active = clipAt(current.video, t);
    const video = active ? videos.current.get(active.clip.assetId) : undefined;
    if (active && video && video.readyState >= 2) drawFit(ctx, video, width, height, active.clip.fit ?? "cover");
    const overlay = overlayFor(current, t);
    if (overlay) ctx.drawImage(overlay, 0, 0, width, height);
  }

  /** Coloca o arquivo certo no ponto certo e cala os outros. */
  function sync(t: number, play: boolean) {
    const current = docRef.current;
    if (!current.video) return;
    const active = clipAt(current.video, t);
    for (const [id, video] of videos.current) {
      if (!active || id !== active.clip.assetId) {
        if (!video.paused) video.pause();
        continue;
      }
      video.volume = active.clip.volume ?? 1;
      if (Math.abs(video.currentTime - active.sourceTime) > (play ? 0.25 : 0.02)) video.currentTime = active.sourceTime;
      if (play && video.paused) void video.play().catch(() => undefined);
      if (!play && !video.paused) video.pause();
    }
  }

  // Parado: busca o quadro e desenha quando o vídeo terminar de buscar.
  useEffect(() => {
    if (playing) return;
    sync(time, false);
    draw(time);
    const active = doc.video ? clipAt(doc.video, time) : null;
    const video = active ? videos.current.get(active.clip.assetId) : undefined;
    if (!video) return;
    const redraw = () => draw(timeRef.current);
    video.addEventListener("seeked", redraw);
    video.addEventListener("loadeddata", redraw);
    return () => {
      video.removeEventListener("seeked", redraw);
      video.removeEventListener("loadeddata", redraw);
    };
    // sync/draw leem o documento e o tempo atuais pelas refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time, playing, doc, urls]);

  // Tocando: relógio próprio; o vídeo acompanha (corrige se escorregar mais de 0,25 s).
  useEffect(() => {
    if (!playing) return;
    const startedAt = performance.now();
    const from = timeRef.current;
    const pool = videos.current;
    let frameId = 0;
    const tick = () => {
      const duration = docRef.current.video?.duration ?? 0;
      const t = from + (performance.now() - startedAt) / 1000;
      if (t >= duration) {
        sync(duration, false);
        onTime(duration);
        onEnded();
        return;
      }
      sync(t, true);
      draw(t);
      onTime(t);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
      for (const video of pool.values()) video.pause();
    };
    // Relógio reinicia só ao dar play.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  return (
    <canvas
      ref={canvasRef}
      className="video-preview"
      data-testid="video-preview"
      width={Math.round(doc.width * PREVIEW_SCALE)}
      height={Math.round(doc.height * PREVIEW_SCALE)}
      aria-label="Prévia do vídeo"
      role="img"
    />
  );
}

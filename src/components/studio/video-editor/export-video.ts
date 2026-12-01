"use client";

import { sceneAssetIds } from "@/lib/scene/geometry";
import type { SceneDocument } from "@/lib/scene/types";
import { clipAssetIds, overlayKey, renderVideoOverlaySvg, VIDEO_FPS } from "@/lib/scene/video";
import { fetchSignedUrls, inlineImageAssets, svgToImage } from "../scene-editor/export";
import { mixTimelineAudio, openClipInputs } from "./audio-mix";

export type VideoExportProgress = { stage: "preparando" | "áudio" | "quadros" | "finalizando"; ratio: number };

export type VideoExportResult = { blob: Blob; videoCodec: string; audioCodec: string | null; compatible: boolean };

export type VideoExportOptions = {
  /** Bitrate do vídeo em bits/s; sem ele, a qualidade alta do Mediabunny (arquivo maior). */
  videoBitrate?: number;
  /** Bitrate do áudio em bits/s; sem ele, a qualidade alta do Mediabunny. */
  audioBitrate?: number;
  /**
   * Usa o codificador AAC em WASM (@mediabunny/aac-encoder, FFmpeg) quando o navegador não tem
   * AAC no WebCodecs (Chromium no Linux, Firefox). Ligado no render sem pessoa (R6); no app fica
   * desligado até a CSP liberar WASM em worker blob.
   */
  aacFallback?: boolean;
};

const AUDIO_RATE = 48_000;

/** A camada de cima (textos, logo, legenda) só muda em poucos instantes: guarda as imagens por chave. */
function overlayCache(doc: SceneDocument, images: Record<string, string>) {
  const cache = new Map<string, Promise<HTMLImageElement>>();
  return (t: number) => {
    const key = overlayKey(doc, t);
    let image = cache.get(key);
    if (!image) {
      image = svgToImage(renderVideoOverlaySvg(doc, t, { idPrefix: "vx", resolveAsset: (id) => images[id] }));
      cache.set(key, image);
    }
    return image;
  };
}

/**
 * MP4 1080×1920 (ou o tamanho do documento) gerado no navegador: decodifica os clipes
 * com Mediabunny, desenha cada quadro (clipe + camada de cima) num canvas e codifica
 * com WebCodecs. H.264/AAC quando o navegador tem (Chrome, Edge); senão VP9/Opus no
 * MP4, que nem toda rede social aceita (avisado em `compatible`).
 */
export async function exportVideo(
  doc: SceneDocument,
  onProgress: (progress: VideoExportProgress) => void,
  signal?: AbortSignal,
  options: VideoExportOptions = {},
): Promise<VideoExportResult> {
  const timeline = doc.video;
  if (!timeline) throw new Error("Esta peça não é um vídeo.");
  if (typeof VideoEncoder === "undefined") {
    throw new Error("Este navegador não gera vídeo (falta WebCodecs). Use Chrome ou Edge atualizados.");
  }
  const mb = await import("mediabunny");
  onProgress({ stage: "preparando", ratio: 0 });

  const { width, height } = doc;
  const videoCodec = (await mb.canEncodeVideo("avc", { width, height, frameRate: VIDEO_FPS }))
    ? "avc"
    : (await mb.canEncodeVideo("vp9", { width, height, frameRate: VIDEO_FPS }))
      ? "vp9"
      : null;
  if (!videoCodec) throw new Error("Este navegador não consegue codificar vídeo neste tamanho. Use Chrome ou Edge atualizados.");
  if (options.aacFallback && !(await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: AUDIO_RATE }))) {
    const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
    registerAacEncoder();
  }
  const audioCodec = (await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: AUDIO_RATE }))
    ? "aac"
    : (await mb.canEncodeAudio("opus", { numberOfChannels: 2, sampleRate: AUDIO_RATE }))
      ? "opus"
      : null;

  // Arquivos dos clipes e imagens da camada de cima.
  const videoIds = clipAssetIds(doc);
  const urls = await fetchSignedUrls(videoIds);
  const images = await inlineImageAssets(sceneAssetIds(doc));
  const inputs = await openClipInputs(mb, videoIds, urls, signal);

  try {
    // Áudio: mixado antes (as trilhas do MP4 precisam existir antes de começar).
    let mixed: AudioBuffer | null = null;
    if (audioCodec) {
      onProgress({ stage: "áudio", ratio: 0 });
      mixed = await mixTimelineAudio(mb, timeline, inputs, {
        sampleRate: AUDIO_RATE,
        channels: 2,
        signal,
        onClip: (done, total) => onProgress({ stage: "áudio", ratio: done / total }),
      });
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("O navegador não permitiu desenhar o vídeo.");

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const videoSource = new mb.CanvasSource(canvas, {
      codec: videoCodec,
      quality: options.videoBitrate ? new mb.Quality({ bitrate: options.videoBitrate }) : mb.QUALITY_HIGH,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(videoSource, { frameRate: VIDEO_FPS });
    const audioSource = mixed && audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, quality: options.audioBitrate ? new mb.Quality({ bitrate: options.audioBitrate }) : mb.QUALITY_HIGH }) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    const abort = () => void output.cancel();
    signal?.addEventListener("abort", abort, { once: true });

    const overlayAt = overlayCache(doc, images);
    const totalFrames = Math.max(1, Math.round(timeline.duration * VIDEO_FPS));
    let frame = 0;
    const emit = async (draw?: CanvasImageSource) => {
      if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
      const t = frame / VIDEO_FPS;
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
      if (draw) ctx.drawImage(draw, 0, 0, width, height);
      ctx.drawImage(await overlayAt(t), 0, 0, width, height);
      await videoSource.add(t, 1 / VIDEO_FPS);
      frame += 1;
      if (frame % 15 === 0) onProgress({ stage: "quadros", ratio: frame / totalFrames });
    };

    for (const clip of timeline.clips) {
      // Tela preta nos buracos entre clipes.
      while (frame < totalFrames && frame / VIDEO_FPS < clip.start - 1e-6) await emit();
      const track = await inputs.get(clip.assetId)!.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("O navegador não decodifica um dos vídeos do design.");
      const sink = new mb.CanvasSink(track, { width, height, fit: clip.fit ?? "cover", poolSize: 2 });
      const end = clip.start + clip.duration;
      const times: number[] = [];
      for (let f = frame; f < totalFrames && f / VIDEO_FPS < end - 1e-6; f += 1) times.push(clip.in + (f / VIDEO_FPS - clip.start));
      for await (const wrapped of sink.canvasesAtTimestamps(times)) await emit(wrapped?.canvas);
    }
    while (frame < totalFrames) await emit();

    if (audioSource && mixed) await audioSource.add(mixed);
    onProgress({ stage: "finalizando", ratio: 1 });
    await output.finalize();
    signal?.removeEventListener("abort", abort);
    const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buffer) throw new Error("O vídeo não foi gerado.");
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      videoCodec,
      audioCodec: audioSource ? audioCodec : null,
      compatible: videoCodec === "avc" && (!audioSource || audioCodec === "aac"),
    };
  } finally {
    for (const input of inputs.values()) input.dispose();
  }
}

"use client";

import type { VideoTimeline } from "@/lib/scene/types";

type Mediabunny = typeof import("mediabunny");
type MbInput = InstanceType<Mediabunny["Input"]>;

export type MixOptions = {
  sampleRate: number;
  channels: 1 | 2;
  /**
   * "volume": respeita o volume de cada clipe (exportação).
   * "speech": clipe audível entra com ganho 1 (transcrição: o que se ouve, sem atenuar).
   * Nos dois, clipe com volume 0 fica de fora.
   */
  gain: "volume" | "speech";
  signal?: AbortSignal;
  onClip?: (done: number, total: number) => void;
};

/**
 * Mixa o áudio da linha do tempo como ele toca no vídeo: cada clipe no seu lugar, do
 * trecho [in, in + duração) do arquivo, com silêncio nos buracos. Mesmo código para
 * exportar o MP4 (48 kHz, estéreo) e para transcrever (16 kHz, mono), para a legenda
 * ficar no tempo exato do vídeo montado. Devolve null quando nenhum clipe tem áudio.
 */
export async function mixTimelineAudio(
  mb: Mediabunny,
  timeline: VideoTimeline,
  inputs: ReadonlyMap<string, MbInput>,
  options: MixOptions,
): Promise<AudioBuffer | null> {
  const { sampleRate, channels, gain: gainMode, signal, onClip } = options;
  const context = new OfflineAudioContext(channels, Math.max(1, Math.ceil(timeline.duration * sampleRate)), sampleRate);
  let any = false;
  for (const [index, clip] of timeline.clips.entries()) {
    const input = inputs.get(clip.assetId);
    if (!input) throw new Error("Um vídeo do design não está mais disponível na biblioteca.");
    const volume = clip.volume ?? 1;
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode()) || volume === 0) {
      onClip?.(index + 1, timeline.clips.length);
      continue;
    }
    const gain = context.createGain();
    gain.gain.value = gainMode === "speech" ? 1 : volume;
    gain.connect(context.destination);
    const end = clip.start + clip.duration;
    for await (const wrapped of new mb.AudioBufferSink(track).buffers(clip.in, clip.in + clip.duration)) {
      if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
      const when = clip.start + (wrapped.timestamp - clip.in);
      const offset = Math.max(0, clip.start - when);
      const startAt = Math.max(clip.start, when);
      if (startAt >= end) break;
      const source = context.createBufferSource();
      source.buffer = wrapped.buffer;
      source.connect(gain);
      source.start(startAt, offset, Math.min(wrapped.buffer.duration - offset, end - startAt));
      any = true;
    }
    onClip?.(index + 1, timeline.clips.length);
  }
  return any ? context.startRendering() : null;
}

/** Abre os arquivos dos clipes (baixados inteiros, como na exportação). */
export async function openClipInputs(
  mb: Mediabunny,
  ids: readonly string[],
  urls: Readonly<Record<string, string>>,
  signal?: AbortSignal,
): Promise<Map<string, MbInput>> {
  const inputs = new Map<string, MbInput>();
  try {
    for (const id of ids) {
      if (!urls[id]) throw new Error("Um vídeo do design não está mais disponível na biblioteca.");
      const res = await fetch(urls[id], { signal });
      if (!res.ok) throw new Error("Não foi possível baixar um vídeo do design.");
      inputs.set(id, new mb.Input({ source: new mb.BlobSource(await res.blob()), formats: mb.ALL_FORMATS }));
    }
    return inputs;
  } catch (err) {
    for (const input of inputs.values()) input.dispose();
    throw err;
  }
}

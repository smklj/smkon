"use client";

import { buildAutoCaptions, hasSpeechEnergy, type AutoCaptionsResult } from "@/lib/factory/captions";
import type { WhisperChunk, WhisperModel, WhisperRequest, WhisperResponse } from "@/lib/factory/whisper-models";
import { frameEnergy } from "@/lib/scene/audio-energy";
import type { SceneDocument } from "@/lib/scene/types";
import { clipAssetIds } from "@/lib/scene/video";
import { fetchSignedUrls } from "../scene-editor/export";
import { mixTimelineAudio, openClipInputs } from "./audio-mix";

/** O Whisper trabalha com 16 kHz mono. */
export const ASR_SAMPLE_RATE = 16_000;

export type AutoCaptionsProgress =
  | { stage: "áudio"; ratio: number }
  | { stage: "modelo"; loaded: number; total: number }
  | { stage: "transcrevendo" };

/**
 * Cliente do worker do Whisper: cria o worker na primeira vez e o mantém (o modelo fica
 * carregado). Cancelar encerra o worker; o próximo pedido cria outro.
 */
export class WhisperClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (chunks: WhisperChunk[]) => void; reject: (err: Error) => void; onProgress?: (p: AutoCaptionsProgress) => void }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WhisperResponse>) => {
      const message = event.data;
      // Erro sem pedido (mensagem que o worker não conseguiu ler): encerra tudo.
      if (message.type === "error" && message.id === 0) return this.fail(new Error(message.message));
      const entry = this.pending.get(message.id);
      if (!entry) return;
      if (message.type === "progress") {
        entry.onProgress?.(message.stage === "download" ? { stage: "modelo", loaded: message.loaded, total: message.total } : { stage: "transcrevendo" });
        return;
      }
      this.pending.delete(message.id);
      if (message.type === "result") entry.resolve(message.chunks);
      else entry.reject(new Error(message.message));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.fail(new Error("O transcritor parou no navegador. Tente de novo ou use o modelo Tiny."));
    };
    this.worker = worker;
    return worker;
  }

  private fail(err: Error) {
    for (const entry of this.pending.values()) entry.reject(err);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }

  transcribe(audio: Float32Array, model: WhisperModel, language: string | null, onProgress?: (p: AutoCaptionsProgress) => void, signal?: AbortSignal): Promise<WhisperChunk[]> {
    if (signal?.aborted) return Promise.reject(new DOMException("Cancelado", "AbortError"));
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise<WhisperChunk[]>((resolve, reject) => {
      const onAbort = () => this.fail(new DOMException("Cancelado", "AbortError") as unknown as Error);
      const done = () => signal?.removeEventListener("abort", onAbort);
      this.pending.set(id, {
        resolve: (chunks) => (done(), resolve(chunks)),
        reject: (err) => (done(), reject(err)),
        onProgress,
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      const request: WhisperRequest = { type: "transcribe", id, audio, model, language };
      worker.postMessage(request, [audio.buffer]);
    });
  }

  dispose() {
    this.fail(new DOMException("Cancelado", "AbortError") as unknown as Error);
  }
}

export type AutoCaptionsOptions = {
  model: WhisperModel;
  /** Nome do idioma para o Whisper; vazio = detectar. */
  language: string;
  script: string;
  alignScript: boolean;
  client: WhisperClient;
  onProgress: (progress: AutoCaptionsProgress) => void;
  signal?: AbortSignal;
};

/**
 * Legenda automática do vídeo montado: mixa o áudio da linha do tempo a 16 kHz (mesmo
 * código da exportação), mede a energia, transcreve no worker quando há fala e entrega a
 * decisão de `buildAutoCaptions` (transcrição limpa ou legenda do roteiro).
 */
export async function runAutoCaptions(doc: SceneDocument, options: AutoCaptionsOptions): Promise<AutoCaptionsResult> {
  const timeline = doc.video;
  if (!timeline) throw new Error("Esta peça não é um vídeo.");
  const { signal, onProgress } = options;
  const current = timeline.captions?.words ?? null;
  const mb = await import("mediabunny");
  onProgress({ stage: "áudio", ratio: 0 });
  const ids = clipAssetIds(doc);
  const inputs = await openClipInputs(mb, ids, await fetchSignedUrls(ids), signal);
  let mixed: AudioBuffer | null;
  try {
    mixed = await mixTimelineAudio(mb, timeline, inputs, {
      sampleRate: ASR_SAMPLE_RATE,
      channels: 1,
      signal,
      onClip: (done, total) => onProgress({ stage: "áudio", ratio: done / total }),
    });
  } finally {
    for (const input of inputs.values()) input.dispose();
  }
  const base = { duration: timeline.duration, script: options.script, alignScript: options.alignScript, current };
  if (!mixed) return buildAutoCaptions({ ...base, chunks: null, energy: null });

  const samples = new Float32Array(mixed.getChannelData(0));
  const energy = frameEnergy(samples, ASR_SAMPLE_RATE);
  // Sem fala: nem baixa o modelo.
  if (!hasSpeechEnergy(energy)) return buildAutoCaptions({ ...base, chunks: [], energy });

  const chunks = await options.client.transcribe(samples, options.model, options.language || null, onProgress, signal);
  return buildAutoCaptions({ ...base, chunks, energy });
}

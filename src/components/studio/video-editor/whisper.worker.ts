/// <reference lib="webworker" />
/**
 * Worker da legenda automática (Fábrica R3): Whisper com tempo por palavra, no navegador,
 * via transformers.js (WASM). Recebe o áudio já mixado a 16 kHz mono e devolve as palavras.
 * Fica vivo enquanto o editor está aberto, para não recarregar o modelo a cada uso.
 */
import { env, pipeline } from "@huggingface/transformers";
import { selfHostedWasmPaths, WHISPER_MODELS, type WhisperChunk, type WhisperModel, type WhisperRequest, type WhisperResponse } from "@/lib/factory/whisper-models";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = true;
// Runtime ONNX servido pelo próprio app (mesma versão do pacote), não pelo CDN.
const wasm = env.backends.onnx.wasm;
const defaultWasmPaths = wasm?.wasmPaths;
const selfHostedPaths = wasm ? selfHostedWasmPaths(defaultWasmPaths, process.env.NEXT_PUBLIC_ORT_CDN_URL || self.location.origin) : null;
if (wasm && selfHostedPaths) {
  wasm.wasmPaths = selfHostedPaths;
}

let wasmVerified = false;
async function ensureWasmAvailable() {
  if (wasmVerified || !wasm || !selfHostedPaths) return;
  wasmVerified = true;
  try {
    const check = await fetch(selfHostedPaths.wasm, { method: "HEAD" });
    if (!check.ok) {
      wasm.wasmPaths = defaultWasmPaths;
    }
  } catch {
    wasm.wasmPaths = defaultWasmPaths;
  }
}

type Transcriber = (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text: string; chunks?: WhisperChunk[] }>;
const loaded = new Map<WhisperModel, Promise<Transcriber>>();

async function load(model: WhisperModel, id: number): Promise<Transcriber> {
  await ensureWasmAvailable();
  // Um modelo por vez na memória: trocar de modelo libera o anterior.
  for (const [other, previous] of loaded) {
    if (other === model) continue;
    loaded.delete(other);
    previous.then((pipe) => (pipe as unknown as { dispose?: () => Promise<void> }).dispose?.()).catch(() => undefined);
  }
  let pending = loaded.get(model);
  if (!pending) {
    const files = new Map<string, { loaded: number; total: number }>();
    pending = pipeline("automatic-speech-recognition", WHISPER_MODELS[model].id, {
      device: "wasm",
      dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
      progress_callback: (info) => {
        if (info.status !== "progress") return;
        files.set(info.file, { loaded: info.loaded, total: info.total });
        let sumLoaded = 0;
        let sumTotal = 0;
        for (const item of files.values()) {
          sumLoaded += item.loaded;
          sumTotal += item.total;
        }
        post({ type: "progress", id, stage: "download", loaded: sumLoaded, total: sumTotal });
      },
    }) as unknown as Promise<Transcriber>;
    pending.catch(() => loaded.delete(model));
    loaded.set(model, pending);
  }
  return pending;
}

function post(message: WhisperResponse) {
  self.postMessage(message);
}

self.onmessageerror = () => post({ type: "error", id: 0, message: "Mensagem inválida para o transcritor." });

self.onmessage = async (event: MessageEvent<WhisperRequest>) => {
  const request = event.data;
  if (request?.type !== "transcribe") return;
  try {
    const transcriber = await load(request.model, request.id);
    post({ type: "progress", id: request.id, stage: "transcribing" });
    const output = await transcriber(request.audio, {
      return_timestamps: "word",
      chunk_length_s: 30,
      stride_length_s: 5,
      task: "transcribe",
      ...(request.language ? { language: request.language } : {}),
    });
    post({ type: "result", id: request.id, chunks: output.chunks ?? [], text: output.text ?? "" });
  } catch (err) {
    post({ type: "error", id: request.id, message: err instanceof Error ? err.message : String(err) });
  }
};

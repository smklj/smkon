/**
 * Modelos Whisper da R3 (Fábrica de Reels). Licença MIT (OpenAI), versões ONNX com tempo
 * por palavra publicadas no Hugging Face pela comunidade do transformers.js. O navegador
 * baixa uma vez (fica no cache do navegador) e roda localmente: o áudio não sai do
 * computador e não há custo.
 */
export const WHISPER_MODELS = {
  base: {
    id: "onnx-community/whisper-base_timestamped",
    label: "Base: melhor para português (cerca de 77 MB na primeira vez)",
  },
  tiny: {
    id: "onnx-community/whisper-tiny_timestamped",
    label: "Tiny: mais rápido (cerca de 41 MB na primeira vez)",
  },
} as const;

export type WhisperModel = keyof typeof WHISPER_MODELS;

/** Idiomas oferecidos (nome que o Whisper espera; null = detectar). */
export const WHISPER_LANGUAGES = [
  { value: "portuguese", label: "Português" },
  { value: "english", label: "Inglês" },
  { value: "spanish", label: "Espanhol" },
  { value: "", label: "Detectar" },
] as const;

export type WhisperLanguage = (typeof WHISPER_LANGUAGES)[number]["value"];

export function isWhisperModel(value: unknown): value is WhisperModel {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(WHISPER_MODELS, value);
}

export function isWhisperLanguage(value: unknown): value is WhisperLanguage {
  return WHISPER_LANGUAGES.some((item) => item.value === value);
}

/** Pasta pública com o runtime ONNX (copiado de node_modules no build: scripts/copy-ort-wasm.mjs). */
export const ORT_PUBLIC_PATH = "/vendor/ort/";

/** Troca o CDN padrão do transformers.js pelo runtime servido pelo próprio app (mesmo arquivo, mesma versão). */
export function selfHostedWasmPaths(current: unknown, origin: string): { mjs: string; wasm: string } | null {
  if (!current || typeof current !== "object") return null;
  const paths = current as { mjs?: unknown; wasm?: unknown };
  if (typeof paths.mjs !== "string" || typeof paths.wasm !== "string") return null;
  const file = (url: string) => url.split("/").pop() ?? "";
  const mjs = file(paths.mjs);
  const wasm = file(paths.wasm);
  if (!/^ort-wasm-simd-threaded(\.[a-z]+)?\.mjs$/.test(mjs) || !/^ort-wasm-simd-threaded(\.[a-z]+)?\.wasm$/.test(wasm)) return null;
  return { mjs: new URL(ORT_PUBLIC_PATH + mjs, origin).href, wasm: new URL(ORT_PUBLIC_PATH + wasm, origin).href };
}

/** Mensagens entre o editor e o worker do Whisper. */
export type WhisperRequest = { type: "transcribe"; id: number; audio: Float32Array; model: WhisperModel; language: string | null };
export type WhisperChunk = { text: string; timestamp: [number, number | null] };
export type WhisperResponse =
  | { type: "progress"; id: number; stage: "download"; loaded: number; total: number }
  | { type: "progress"; id: number; stage: "transcribing" }
  | { type: "result"; id: number; chunks: WhisperChunk[]; text: string }
  | { type: "error"; id: number; message: string };

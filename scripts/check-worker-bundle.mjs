#!/usr/bin/env node
// Guarda do bundle do Cloudflare Worker (Fase 0, ADR-002). Roda depois de `npm run build:vinext`.
// Falha (exit 1) se:
//   1. algum .wasm entrar no bundle do servidor (Worker) — WASM do Studio só no navegador;
//   2. o runtime ONNX (onnxruntime-web) ou FFmpeg.wasm aparecer no código do servidor;
//   3. o Worker (sem source maps) passar do orçamento gzip (padrão 3 MB = limite do plano Free).
// Avisa (sem falhar) sobre bibliotecas de navegador do Studio que estão no SSR e deveriam sair
// por `dynamic(..., { ssr: false })` — dívida registrada em docs/STATUS_AGENDAMENTOS.md.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const root = process.cwd();
const bundleDir = join(root, ".cloudflare", "output", "v1", "workers", "default", "bundle");
const budgetBytes = Number(process.env.WORKER_GZIP_BUDGET_BYTES || 3 * 1024 * 1024);

if (!existsSync(bundleDir)) {
  console.error(`Bundle do Worker não encontrado em ${relative(root, bundleDir)}. Rode npm run build:vinext antes.`);
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = walk(bundleDir).filter((file) => !file.endsWith(".map"));
const errors = [];
const warnings = [];

// Assinaturas de código executável (não nomes soltos em strings de UI).
const FORBIDDEN = [
  { name: "onnxruntime-web (runtime)", pattern: /InferenceSession\.create|ort-wasm-simd-threaded\.wasm"/ },
  { name: "FFmpeg.wasm", pattern: /@ffmpeg\/core|ffmpeg-core\.wasm/ },
  { name: "@imgly/background-removal", pattern: /@imgly\/background-removal/ },
];
const BROWSER_ONLY = [
  { name: "mediabunny", pattern: /mediabunny/i },
  { name: "@huggingface/transformers (worker do Whisper)", pattern: /cdn\.jsdelivr\.net\/npm\/onnxruntime-web/ },
];

let concatenated = [];
for (const file of files) {
  const rel = relative(bundleDir, file);
  if (file.endsWith(".wasm")) {
    errors.push(`WASM no bundle do servidor: ${rel} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
    continue;
  }
  const buffer = readFileSync(file);
  concatenated.push(buffer);
  if (!/\.(m?js|cjs)$/.test(file)) continue;
  const text = buffer.toString("utf8");
  for (const rule of FORBIDDEN) if (rule.pattern.test(text)) errors.push(`${rule.name} no código do servidor: ${rel}`);
  // vinext-client-assets.js é só o manifesto de nomes de assets do cliente, não código executável.
  if (!rel.endsWith("vinext-client-assets.js")) for (const rule of BROWSER_ONLY) if (rule.pattern.test(text)) warnings.push(`${rule.name} no SSR: ${rel} (${(buffer.length / 1024).toFixed(0)} KB)`);
}

const gzipBytes = gzipSync(Buffer.concat(concatenated), { level: 9 }).length;
const mb = (n) => (n / 1024 / 1024).toFixed(2);
console.log(`Worker: ${files.length} arquivos, ${mb(gzipBytes)} MB gzip (orçamento ${mb(budgetBytes)} MB).`);
if (gzipBytes > budgetBytes) errors.push(`Worker acima do orçamento gzip: ${mb(gzipBytes)} MB > ${mb(budgetBytes)} MB`);

for (const warning of [...new Set(warnings)]) console.warn(`AVISO  ${warning}`);
if (errors.length) {
  for (const error of [...new Set(errors)]) console.error(`ERRO   ${error}`);
  process.exit(1);
}
console.log("Guarda do bundle do Worker: OK.");

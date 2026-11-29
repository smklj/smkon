#!/usr/bin/env node
// Copia o runtime ONNX (WASM) usado pelo transformers.js para public/vendor/ort/, servido
// pelo próprio app (Fábrica R3: legenda automática). Mesma versão do lockfile, sem CDN.
// Roda antes do build e do dev; a pasta de destino não vai para o git.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// O onnxruntime-web que o transformers.js usa (aninhado, se o npm não puder içar).
const candidates = [
  join(root, "node_modules/@huggingface/transformers/node_modules/onnxruntime-web/package.json"),
  join(root, "node_modules/onnxruntime-web/package.json"),
];
const pkgPath = candidates.find((path) => existsSync(path));
if (!pkgPath) throw new Error("onnxruntime-web não encontrado: rode npm ci.");
const version = JSON.parse(readFileSync(pkgPath, "utf8")).version;
const dist = join(dirname(pkgPath), "dist");
const target = join(root, "public", "vendor", "ort");
// asyncify: padrão do transformers.js; sem sufixo: Safari < 26 sem WebGPU.
const files = ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];

mkdirSync(target, { recursive: true });
let bytes = 0;
for (const file of files) {
  copyFileSync(join(dist, file), join(target, file));
  bytes += statSync(join(target, file)).size;
}
writeFileSync(join(target, "VERSION"), `onnxruntime-web ${version}\nLicença MIT. Copyright (c) Microsoft Corporation (github.com/microsoft/onnxruntime).\n`);
console.log(`ORT ${version}: ${files.length} arquivos (${(bytes / 1e6).toFixed(1)} MB) em public/vendor/ort/`);

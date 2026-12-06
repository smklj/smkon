import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { workersCacheCdnAdapter } from "@vinext/cloudflare/cache/workers-cache-cdn-adapter";

const CF_MAX_ASSET_BYTES = 24 * 1024 * 1024;

function pruneOversizedWasm(dir: string) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      pruneOversizedWasm(full);
      continue;
    }
    if (entry.name.endsWith(".wasm") && statSync(full).size > CF_MAX_ASSET_BYTES) {
      rmSync(full, { force: true });
    }
  }
}

/**
 * Cloudflare Workers Assets limita arquivos estáticos a 25 MiB e Workers Free a 3 MB gzip.
 * Remove o runtime WASM > 24 MiB do bundle SSR/assets gerados para deploy Cloudflare.
 */
function stripOversizedCloudflareWasm(): Plugin {
  return {
    name: "smkon:strip-oversized-cloudflare-wasm",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (!fileName.endsWith(".wasm") || output.type !== "asset") continue;
        const size = typeof output.source === "string" ? Buffer.byteLength(output.source) : output.source.byteLength;
        if (size > CF_MAX_ASSET_BYTES) {
          delete bundle[fileName];
        }
      }
    },
    closeBundle() {
      pruneOversizedWasm(join(process.cwd(), ".cloudflare", "output", "v1", "workers", "default"));
    },
  };
}

/**
 * Módulos do Content Studio que só existem no navegador (Mediabunny, WebCodecs, worker do
 * Whisper/ONNX). Já são carregados com `dynamic(..., { ssr: false })`, mas o Vite ainda os compila
 * nos ambientes de servidor; aqui viram stubs vazios em rsc/ssr, então nada disso entra no Worker.
 * ADR-002 em docs/ARCHITECTURE_DECISIONS.md. Guarda: `npm run check:worker`.
 */
const CLIENT_ONLY_STUDIO_MODULES: Record<string, string[]> = {
  "/src/components/studio/video-editor/VideoEditor.tsx": ["VideoEditor"],
  "/src/components/studio/video-editor/VideoStudio.tsx": ["VideoStudio"],
  // Motor de render WebGL2 do Studio PRO (M1): WebGL2, OffscreenCanvas, Worker.
  "/src/components/studio/compositor-lab/CompositorLab.tsx": ["CompositorLab"],
  // Editor PRO (M2): motor WebGL2 + IndexedDB + eventos de ponteiro.
  "/src/components/studio/workspace/StudioWorkspace.tsx": ["StudioWorkspace"],
};

function stubClientOnlyStudioOnServer(): Plugin {
  return {
    name: "smkon:stub-client-only-studio-on-server",
    enforce: "pre",
    load(id) {
      if (this.environment?.name === "client") return null;
      const clean = id.split("?")[0].replace(/\\/g, "/");
      const entry = Object.entries(CLIENT_ONLY_STUDIO_MODULES).find(([suffix]) => clean.endsWith(suffix));
      if (!entry) return null;
      const exports = entry[1].map((name) => `export function ${name}() { return null; }`).join("\n");
      return `"use client";\n${exports}\n`;
    },
  };
}

export default defineConfig({
  plugins: [
    stubClientOnlyStudioOnServer(),
    vinext({
      cache: { cdn: workersCacheCdnAdapter() },
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
    stripOversizedCloudflareWasm(),
  ],
});

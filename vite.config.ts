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

export default defineConfig({
  plugins: [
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

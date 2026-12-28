import { bindings, defineConfig, defineWorker } from "cf/config";
import { createWorkersCacheConfig } from "@vinext/cloudflare/cache/config";

const cache = await createWorkersCacheConfig();

export default defineConfig({
  worker: defineWorker({
    ...cache,
    name: "smkon",
    entrypoint: "./cloudflare/worker.ts",
    compatibilityDate: "2026-12-02",
    triggers: [
      { type: "scheduled", schedule: "17 11 * * *" },
      { type: "scheduled", schedule: "*/30 * * * *" },
    ],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ...cache.env,
      ASSETS: bindings.assets(),
    },
  }),
});

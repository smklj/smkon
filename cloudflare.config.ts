import { bindings, defineConfig, defineWorker } from "cf/config";
import { createWorkersCacheConfig } from "@vinext/cloudflare/cache/config";

const cache = await createWorkersCacheConfig();

// vinext executes server code inside the Worker. Values supplied only to the
// GitHub Actions build process are not copied into the deployed Worker.
// Declare the public Supabase configuration as Worker bindings as well as
// build-time NEXT_PUBLIC values, so process.env is populated at runtime.
function requiredBuildEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required deployment variable: ${name}`);
  return value;
}

const supabaseUrl = requiredBuildEnv("NEXT_PUBLIC_SUPABASE_URL");
const supabasePublishableKey = requiredBuildEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

export default defineConfig({
  worker: defineWorker({
    ...cache,
    name: "smkon",
    entrypoint: "./cloudflare/worker.ts",
    compatibilityDate: "2026-12-02",
    triggers: [
      { type: "scheduled", schedule: "17 11 * * *" },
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
      NEXT_PUBLIC_SUPABASE_URL: bindings.text(supabaseUrl),
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(supabasePublishableKey),
    },
  }),
});

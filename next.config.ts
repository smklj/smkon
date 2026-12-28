import type { NextConfig } from "next";
import {
  STUDIO_ISOLATED_SOURCES,
  STUDIO_WORKER_SCRIPT_SOURCES,
  securityHeaders,
  studioIsolationHeaders,
  workerScriptHeaders,
} from "./src/lib/http/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Cloudflare Workers (vinext) não roda o servidor nativo de otimização /_next/image;
  // unoptimized: true permite fotos do Supabase Storage, Shopee CDN e URLs HTTPS sem erro 500.
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        // A CSP (com nonce por requisição) é definida no Proxy: src/lib/supabase/proxy.ts.
        headers: securityHeaders(),
      },
      // Isolamento de origem (COOP/COEP) só no Content Studio. Ver ADR-003.
      ...STUDIO_ISOLATED_SOURCES.map((source) => ({ source, headers: studioIsolationHeaders() })),
      ...STUDIO_WORKER_SCRIPT_SOURCES.map((source) => ({ source, headers: workerScriptHeaders() })),
    ];
  },
};

export default nextConfig;

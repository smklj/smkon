"use client";

import dynamic from "next/dynamic";

/**
 * O motor usa WebGL2, OffscreenCanvas e Worker: só existe no navegador. Fica fora do
 * bundle do servidor (ADR-002; listado em CLIENT_ONLY_STUDIO_MODULES no vite.config.ts).
 */
const CompositorLab = dynamic(() => import("./CompositorLab").then((m) => m.CompositorLab), {
  ssr: false,
  loading: () => (
    <p className="motor-loading" role="status" aria-live="polite">
      Carregando o motor de render…
    </p>
  ),
});

export function CompositorLabLoader() {
  return <CompositorLab />;
}

"use client";

import dynamic from "next/dynamic";

/**
 * O editor usa WebGL2, OffscreenCanvas, Worker e IndexedDB: só existe no navegador. Fica fora
 * do bundle do servidor (ADR-002; listado em CLIENT_ONLY_STUDIO_MODULES no vite.config.ts).
 */
const StudioWorkspace = dynamic(() => import("./StudioWorkspace").then((m) => m.StudioWorkspace), {
  ssr: false,
  loading: () => (
    <p className="ws-loading" role="status" aria-live="polite">
      Carregando o editor…
    </p>
  ),
});

export function StudioWorkspaceLoader({ canEditBrand }: { canEditBrand: boolean }) {
  return <StudioWorkspace canEditBrand={canEditBrand} />;
}

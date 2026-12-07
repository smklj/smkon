"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import {
  archiveStudioProjectAction,
  getStudioProjectAction,
  getStudioVersionAction,
  listStudioProjectsAction,
  listStudioMediaAction,
  listStudioVersionsAction,
  saveStudioProjectAction,
  saveStudioVersionAction,
  signStudioMediaAction,
} from "@/app/(app)/studio/editor/actions";
import type { CloudApi, CloudSession } from "@/lib/studio/cloud/types";
import type { MediaApi } from "@/lib/studio/media/types";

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

/**
 * `cloudSession`: workspace e papel lidos no servidor ao abrir a página (null = sem sessão:
 * o editor fica só no navegador). A nuvem são as Server Actions da rota; cada uma confere a
 * sessão de novo.
 */
export function StudioWorkspaceLoader({ canEditBrand, cloudSession }: { canEditBrand: boolean; cloudSession: CloudSession | null }) {
  const cloud = useMemo<CloudApi | null>(
    () =>
      cloudSession
        ? {
            session: cloudSession,
            list: () => listStudioProjectsAction(),
            get: (id, ifNewerThan) => getStudioProjectAction(id, ifNewerThan),
            save: (input) => saveStudioProjectAction(input),
            saveVersion: (input) => saveStudioVersionAction(input),
            listVersions: (projectId) => listStudioVersionsAction(projectId),
            getVersion: (id) => getStudioVersionAction(id),
            archive: (id) => archiveStudioProjectAction(id),
          }
        : null,
    [cloudSession],
  );
  // Biblioteca de mídia do workspace (M2.3): mesma sessão; sem ela o editor não insere imagens.
  const media = useMemo<MediaApi | null>(
    () => (cloudSession ? { list: (cursor) => listStudioMediaAction(cursor), sign: (ids) => signStudioMediaAction(ids) } : null),
    [cloudSession],
  );
  return <StudioWorkspace canEditBrand={canEditBrand} cloud={cloud} media={media} />;
}

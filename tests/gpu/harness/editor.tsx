/**
 * Harness do /studio/editor (M2): o mesmo componente e o CSS global do app, sem login e sem
 * o shell, para o teste de interação, as medições e as capturas em 1440 px e 390 px.
 */
import { createRoot } from "react-dom/client";
import "../../../src/app/globals.css";
import { StudioWorkspace } from "../../../src/components/studio/workspace/StudioWorkspace";
import { createMemoryCloud } from "../../support/memory-cloud";
import { createMemoryMedia } from "../../support/memory-media";

const params = new URLSearchParams(location.search);
// ?marca=0 simula um membro sem owner/admin (travas de marca ativas).
const canEditBrand = params.get("marca") !== "0";
// ?nuvem=analyst|viewer|owner liga a nuvem EM MEMÓRIA de teste (M2.2), com as mesmas regras do banco.
// Sem o parâmetro, o editor roda só no navegador, como sem sessão.
const role = params.get("nuvem");
const cloud =
  role === "analyst" || role === "viewer" || role === "owner" || role === "admin"
    ? createMemoryCloud({ organizationId: "0d000000-0000-4000-8000-0000000000aa", userId: "0d000000-0000-4000-8000-000000000001", role })
    : null;
(window as unknown as { __nuvem?: unknown }).__nuvem = cloud;
// ?midia=<porta> liga a biblioteca de mídia EM MEMÓRIA (M2.3); as imagens vêm de um "Storage" de
// teste em outra origem (CORS, sem CORP), como o Supabase Storage.
const storagePort = params.get("midia");
const media = storagePort
  ? createMemoryMedia(`http://127.0.0.1:${storagePort}`, [
      { id: "2d000000-0000-4000-8000-000000000001", name: "produto-rosa.png", file: "produto-rosa.png", licenseStatus: "valid" },
      { id: "2d000000-0000-4000-8000-000000000002", name: "fundo-azul.png", file: "fundo-azul.png", licenseStatus: "none" },
      { id: "2d000000-0000-4000-8000-000000000003", name: "selo-transparente.png", file: "selo-transparente.png", licenseStatus: "expired" },
      { id: "2d000000-0000-4000-8000-000000000004", name: "foto-retrato.png", file: "foto-retrato.png", licenseStatus: "valid" },
      { id: "2d000000-0000-4000-8000-000000000005", name: "foto-8k.png", file: "foto-8k.png", licenseStatus: "valid" },
    ])
  : null;
// ?arquivadas=id,id simula mídia arquivada depois de entrar no documento; ?vencidas=N, URLs que o Storage recusa.
for (const id of params.get("arquivadas")?.split(",") ?? []) media?.archived.add(id);
if (media) media.expireNext = Number(params.get("vencidas") ?? 0);
(window as unknown as { __midia?: unknown }).__midia = media;
createRoot(document.getElementById("root")!).render(<StudioWorkspace canEditBrand={canEditBrand} cloud={cloud} media={media} />);
document.body.dataset.ready = "1";

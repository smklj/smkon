/**
 * Harness do /studio/editor (M2): o mesmo componente e o CSS global do app, sem login e sem
 * o shell, para o teste de interação, as medições e as capturas em 1440 px e 390 px.
 */
import { createRoot } from "react-dom/client";
import "../../../src/app/globals.css";
import { StudioWorkspace } from "../../../src/components/studio/workspace/StudioWorkspace";
import { createMemoryCloud } from "../../support/memory-cloud";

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
createRoot(document.getElementById("root")!).render(<StudioWorkspace canEditBrand={canEditBrand} cloud={cloud} />);
document.body.dataset.ready = "1";

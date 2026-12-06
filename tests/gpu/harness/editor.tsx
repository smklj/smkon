/**
 * Harness do /studio/editor (M2): o mesmo componente e o CSS global do app, sem login e sem
 * o shell, para o teste de interação, as medições e as capturas em 1440 px e 390 px.
 */
import { createRoot } from "react-dom/client";
import "../../../src/app/globals.css";
import { StudioWorkspace } from "../../../src/components/studio/workspace/StudioWorkspace";

createRoot(document.getElementById("root")!).render(<StudioWorkspace />);
document.body.dataset.ready = "1";

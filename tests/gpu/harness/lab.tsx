/**
 * Harness visual do /studio/motor: a mesma tela (CompositorLab + CSS global do app), sem
 * login e sem o shell, para captura em 1440 px e 390 px no teste de GPU.
 */
import { createRoot } from "react-dom/client";
import "../../../src/app/globals.css";
import { CompositorLab } from "../../../src/components/studio/compositor-lab/CompositorLab";

createRoot(document.getElementById("root")!).render(<CompositorLab />);
document.body.dataset.ready = "1";

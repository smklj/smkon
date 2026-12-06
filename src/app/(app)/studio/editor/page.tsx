import type { Metadata } from "next";
import { StudioWorkspaceLoader } from "@/components/studio/workspace/StudioWorkspaceLoader";

export const metadata: Metadata = {
  title: "Editor · Content Studio",
  description: "Editor profissional do Content Studio: zoom e pan, réguas, guias, encaixe inteligente, histórico ilimitado, paleta de comandos e versões do projeto.",
};

export default function StudioEditorPage() {
  return <StudioWorkspaceLoader />;
}

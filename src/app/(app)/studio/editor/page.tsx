import type { Metadata } from "next";
import { StudioWorkspaceLoader } from "@/components/studio/workspace/StudioWorkspaceLoader";
import { errorFields, log } from "@/lib/observability/log";
import { canEditBrand } from "@/lib/scene/locks";
import type { CloudSession } from "@/lib/studio/cloud/types";
import { createClient } from "@/lib/supabase/server";
import { loadWorkspaceContext } from "@/lib/tenancy/service";

export const metadata: Metadata = {
  title: "Editor · Content Studio",
  description: "Editor profissional do Content Studio: zoom e pan, réguas, guias, encaixe inteligente, histórico ilimitado, paleta de comandos, versões e projetos na nuvem do workspace.",
};

export default async function StudioEditorPage() {
  // Papel no workspace ativo: só owner/admin mexe em camadas de marca (mesma regra do editor v1).
  let brand = false;
  let cloudSession: CloudSession | null = null;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const active = (await loadWorkspaceContext(supabase, data.user.id)).active;
      brand = canEditBrand(active?.role);
      // Nuvem do workspace ativo (M2.2). As Server Actions conferem sessão e papel de novo.
      if (active) cloudSession = { organizationId: active.organizationId, userId: data.user.id, role: active.role };
    }
  } catch (error) {
    // Sem o papel, o editor abre com as travas de marca ativas e só no navegador (lado seguro).
    log("error", "studio.editor.role", errorFields(error));
  }
  return <StudioWorkspaceLoader canEditBrand={brand} cloudSession={cloudSession} />;
}

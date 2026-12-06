import type { Metadata } from "next";
import { StudioWorkspaceLoader } from "@/components/studio/workspace/StudioWorkspaceLoader";
import { errorFields, log } from "@/lib/observability/log";
import { canEditBrand } from "@/lib/scene/locks";
import { createClient } from "@/lib/supabase/server";
import { loadWorkspaceContext } from "@/lib/tenancy/service";

export const metadata: Metadata = {
  title: "Editor · Content Studio",
  description: "Editor profissional do Content Studio: zoom e pan, réguas, guias, encaixe inteligente, histórico ilimitado, paleta de comandos e versões do projeto.",
};

export default async function StudioEditorPage() {
  // Papel no workspace ativo: só owner/admin mexe em camadas de marca (mesma regra do editor v1).
  let brand = false;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) brand = canEditBrand((await loadWorkspaceContext(supabase, data.user.id)).active?.role);
  } catch (error) {
    // Sem o papel, o editor abre com as travas de marca ativas (lado seguro).
    log("error", "studio.editor.role", errorFields(error));
  }
  return <StudioWorkspaceLoader canEditBrand={brand} />;
}

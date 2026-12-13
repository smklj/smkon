import { createClient } from "@/lib/supabase/server";
import { jsonError } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { can, canAny, PERMISSION_LABEL, type Permission } from "@/lib/admin/permissions";

/**
 * Porta das rotas `/api/admin/*` (Marco A2): sessão → workspace ativo → permissão da ação.
 * O banco confere de novo (RLS e funções com `public.member_can`); isto só evita chamar o
 * banco para quem não pode e devolve uma mensagem que diz o que falta.
 */
export async function requirePanelPermission(required: Permission | readonly Permission[]) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;

  const list: readonly Permission[] = typeof required === "string" ? [required] : required;
  if (!canAny(workspace.role, list)) {
    const what = list.map((permission) => PERMISSION_LABEL[permission].toLowerCase()).join(" ou ");
    return { response: jsonError(403, "forbidden", `Seu papel não permite: ${what}.`) } as const;
  }

  return {
    supabase,
    user,
    workspace,
    can: (permission: Permission) => can(workspace.role, permission),
  } as const;
}

/**
 * Cliente service role que diz ao banco QUEM é a pessoa por trás da escrita (Marco A2).
 *
 * Com service role, `auth.uid()` é nulo e a trilha ficava sem autor. O cabeçalho
 * `x-smkon-actor` chega ao Postgres em `request.headers` e `public.audit_server_actor()` só o
 * aceita quando a chamada é service_role — sessão comum e anon não escolhem o autor.
 * SÓ no servidor, e só com o id da sessão já autenticada e autorizada.
 */
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getServiceEnv } from "@/lib/supabase/service";

export const AUDIT_ACTOR_HEADER = "x-smkon-actor";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function actorHeaders(actorId: string): Record<string, string> {
  if (!UUID_RE.test(actorId)) throw new Error("actor id must be a uuid");
  return { [AUDIT_ACTOR_HEADER]: actorId };
}

export function createServiceClientAs(actorId: string) {
  if (typeof window !== "undefined") throw new Error("service client is server-only");
  const env = getServiceEnv();
  if (!env) return null;
  return createClient<Database>(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: actorHeaders(actorId) },
  });
}

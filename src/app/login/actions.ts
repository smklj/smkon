"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/http/safe-redirect";
import { clientIp, consumeLoginRateLimit, rateLimitSubject } from "@/lib/http/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { ensureWorkspace } from "@/lib/tenancy/service";

// Acesso somente por convite (decisão do Owner): não existe cadastro público.

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNextPath(formData.get("next"), "/painel");
  const back = next !== "/painel" ? `&next=${encodeURIComponent(next)}` : "";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) {
    redirect(`/login?error=invalid-input${back}`);
  }

  const supabase = await createClient();

  // Limite por IP e por e-mail (o servidor chama o Supabase sempre do mesmo IP,
  // então o limite por IP do Supabase Auth não protege contra força bruta aqui).
  // Só a chave de servidor consome esses escopos: ninguém de fora bloqueia o login de um e-mail.
  const ip = clientIp(await headers());
  const service = createServiceClient();
  const [byIp, byEmail] = await Promise.all([
    consumeLoginRateLimit(service, "login_ip", rateLimitSubject(ip)),
    consumeLoginRateLimit(service, "login_email", rateLimitSubject(email)),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    log("warn", "auth.signIn.rate_limited", { byIp: !byIp.allowed, byEmail: !byEmail.allowed });
    redirect(`/login?error=rate-limited${back}`);
  }

  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });

  if (signInError) redirect(`/login?error=invalid-credentials${back}`);

  // Bootstrap idempotente: o primeiro usuário sem membership vira owner;
  // usuários que já pertencem a um workspace mantêm o papel existente.
  try {
    await ensureWorkspace(supabase);
  } catch (error) {
    log("error", "auth.signIn.workspace_setup", { message: error instanceof Error ? error.message : String(error) });
    // Não deixa uma sessão autenticada sem o contexto de tenant obrigatório.
    await supabase.auth.signOut();
    redirect(`/login?error=workspace-setup${back}`);
  }

  redirect(next);
}

/** Envia e-mail de redefinição de senha (resposta sempre neutra para não vazar se o e-mail existe). */
export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    redirect("/login?error=invalid-email");
  }

  const hdrs = await headers();
  const ip = clientIp(hdrs);
  const service = createServiceClient();
  const [byIp, byEmail] = await Promise.all([
    consumeLoginRateLimit(service, "login_ip", rateLimitSubject(ip)),
    consumeLoginRateLimit(service, "login_email", rateLimitSubject(email)),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    redirect("/login?error=rate-limited");
  }

  const origin = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://smkon.smkonlj.workers.dev"
  ).replace(/\/+$/, "");

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?type=recovery`,
  });
  if (error) {
    log("warn", "auth.resetPassword.error", { message: error.message });
  }
  redirect("/login?reset=sent");
}

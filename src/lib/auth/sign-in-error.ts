/**
 * Classifica o erro do `signInWithPassword` do Supabase Auth em um código da tela de login.
 *
 * Antes, todo erro virava "E-mail ou senha inválidos.". Com o projeto do Supabase pausado ou fora
 * do ar, o login mostrava credencial inválida e escondia a causa real (foi o que deixou o E2E da
 * `main` vermelho desde 04/12/2026 com o staging pausado). Credencial errada continua genérica
 * (não revela se o e-mail existe); só a indisponibilidade do serviço ganha mensagem própria.
 */
export type SignInErrorCode = "invalid-credentials" | "rate-limited" | "auth-unavailable";

export type SignInErrorLike = {
  status?: number | null;
  name?: string | null;
  code?: string | null;
};

export function classifySignInError(error: SignInErrorLike): SignInErrorCode {
  const status = typeof error.status === "number" ? error.status : 0;
  if (error.name === "AuthRetryableFetchError") return "auth-unavailable";
  if (status === 429 || error.code === "over_request_rate_limit") return "rate-limited";
  // 4xx (exceto 429) = o Auth respondeu e recusou: credencial inválida, e-mail não confirmado etc.
  if (status >= 400 && status < 500) return "invalid-credentials";
  // 0 (falha de rede), 5xx e códigos fora do padrão (ex.: 540 de projeto pausado) = serviço indisponível.
  return "auth-unavailable";
}

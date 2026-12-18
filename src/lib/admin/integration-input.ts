/**
 * Validação da credencial do Metricool digitada na Central de Integrações (A1).
 * Pura: o servidor ainda confere o token no próprio Metricool antes de salvar.
 */

export type MetricoolCredentialInput = { blogId: string; userToken: string };

export type FieldErrors = Partial<Record<keyof MetricoolCredentialInput, string>>;

export type MetricoolCredentialResult =
  | { ok: true; value: MetricoolCredentialInput }
  | { ok: false; fieldErrors: FieldErrors };

const BLOG_ID = /^[0-9]{1,20}$/;
const TOKEN = /^[A-Za-z0-9._~+/=-]{20,512}$/;

export function validateMetricoolCredentials(input: unknown): MetricoolCredentialResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, fieldErrors: { blogId: "Informe o ID do blog.", userToken: "Informe o token." } };
  }
  const raw = input as Record<string, unknown>;
  const extra = Object.keys(raw).filter((key) => key !== "blogId" && key !== "userToken");
  const blogId = typeof raw.blogId === "string" ? raw.blogId.trim() : "";
  const userToken = typeof raw.userToken === "string" ? raw.userToken.trim() : "";
  const fieldErrors: FieldErrors = {};

  if (!blogId) fieldErrors.blogId = "Informe o ID do blog (marca) do Metricool.";
  else if (!BLOG_ID.test(blogId)) fieldErrors.blogId = "O ID do blog tem só números (aparece na URL do Metricool como blogId=…).";

  if (!userToken) fieldErrors.userToken = "Cole o token de API do Metricool.";
  else if (/\s/.test(userToken)) fieldErrors.userToken = "O token não pode ter espaços.";
  else if (!TOKEN.test(userToken)) fieldErrors.userToken = "Token com formato inesperado. Copie de novo em Metricool → Configurações → API.";

  if (extra.length) fieldErrors.blogId = fieldErrors.blogId ?? "Campos não reconhecidos no envio.";

  return Object.keys(fieldErrors).length ? { ok: false, fieldErrors } : { ok: true, value: { blogId, userToken } };
}

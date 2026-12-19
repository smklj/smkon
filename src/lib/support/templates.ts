/**
 * Interpolação segura de variáveis em Respostas Prontas (OS-01 §4/§7).
 * Substitui apenas placeholders explícitos da allowlist, sem eval nem HTML.
 */

export type CannedTemplateContext = {
  cliente_nome?: string | null;
  protocolo?: string | null;
  pedido_codigo?: string | null;
  atendente_nome?: string | null;
  prazo_estimado?: string | null;
};

const ALLOWED_VARS: ReadonlyArray<keyof CannedTemplateContext> = [
  "cliente_nome",
  "protocolo",
  "pedido_codigo",
  "atendente_nome",
  "prazo_estimado",
];

export function renderCannedTemplate(body: string, context: CannedTemplateContext): string {
  let rendered = body;
  for (const key of ALLOWED_VARS) {
    const rawVal = context[key];
    const replacement = typeof rawVal === "string" && rawVal.trim() ? rawVal.trim() : "";
    rendered = rendered.replaceAll(`{{${key}}}`, replacement);
  }
  return rendered.trim();
}

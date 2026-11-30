import { log } from "../observability/log.ts";

/** Erro de validação com mensagem segura para exibir ao usuário. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

type DbError = { code?: string; message?: string; details?: string; hint?: string } | null | undefined;

/** Erros de negócio levantados pelas funções do banco (raise exception '<code>'). */
const DB_BUSINESS_ERRORS: Record<string, { status: number; message: string }> = {
  not_authenticated: { status: 401, message: "Não autenticado." },
  forbidden: { status: 403, message: "Seu papel não permite esta ação." },
  content_not_found: { status: 404, message: "Conteúdo não encontrado." },
  content_archived: { status: 409, message: "Conteúdo arquivado não pode ser aprovado." },
  hash_mismatch: {
    status: 409,
    message: "O conteúdo mudou desde a revisão. Revise a versão atual antes de aprovar.",
  },
  rights_required: { status: 422, message: "Confirme os direitos de uso do vídeo de referência antes de aprovar." },
  approval_required: { status: 409, message: "A aprovação só pode ser feita pelo fluxo de aprovação." },
  invalid_role: { status: 400, message: "Papel inválido para convite." },
  invalid_email: { status: 400, message: "E-mail inválido." },
  invalid_token: { status: 400, message: "Convite inválido." },
  already_member: { status: 409, message: "Este e-mail já faz parte do workspace." },
  email_not_verified: { status: 403, message: "Confirme seu e-mail antes de aceitar o convite." },
  invitation_invalid: { status: 410, message: "Convite inválido, expirado ou já utilizado." },
  invitation_email_mismatch: { status: 403, message: "Este convite foi enviado para outro e-mail." },
  invitation_not_found: { status: 404, message: "Convite não encontrado." },
  invitation_not_pending: { status: 409, message: "Este convite não está mais pendente." },
  invalid_member_role: { status: 400, message: "Papel inválido." },
  member_not_found: { status: 404, message: "Esta pessoa não é mais membro do workspace." },
  last_owner: { status: 409, message: "O workspace precisa de pelo menos um owner. Promova outra pessoa antes." },
  workspace_not_found: { status: 404, message: "Workspace não encontrado ou você não é mais membro dele." },
  invalid_channel: { status: 400, message: "Este canal não está entre os canais da peça." },
  invalid_schedule: { status: 400, message: "Escolha um horário no futuro, com até 1 ano de antecedência." },
  already_scheduled: { status: 409, message: "Esta peça já está agendada neste canal e horário." },
  publication_not_found: { status: 404, message: "Agendamento não encontrado." },
  publication_cancelled: { status: 409, message: "Este agendamento foi cancelado." },
  cancel_reason_required: { status: 400, message: "Informe o motivo do cancelamento (3 a 500 caracteres)." },
  invalid_media: { status: 400, message: "Mídia inválida: ela precisa ser deste workspace e não estar arquivada." },
  invalid_media_path: { status: 400, message: "Caminho de arquivo inválido." },
  media_upload_not_found: { status: 404, message: "O arquivo não chegou ao Storage. Envie de novo." },
  invalid_media_type: { status: 400, message: "Formato não aceito. Use MP4, MOV, JPG, PNG ou WebP." },
  invalid_media_size: { status: 400, message: "Arquivo vazio ou maior que 50 MB." },
  media_not_found: { status: 404, message: "Mídia não encontrada." },
  license_not_found: { status: 404, message: "Licença não encontrada." },
  license_already_revoked: { status: 409, message: "Esta licença já foi revogada." },
  license_immutable: { status: 409, message: "Licenças não são editadas. Revogue e registre outra." },
  revoke_reason_required: { status: 400, message: "Informe o motivo da revogação (3 a 500 caracteres)." },
  evidence_not_found: { status: 404, message: "Evidência não encontrada." },
  evidence_already_reviewed: { status: 409, message: "Esta evidência já foi revisada." },
  evidence_immutable: { status: 409, message: "Evidências não podem ser editadas nem apagadas. Registre uma nova." },
  evidence_in_future: { status: 400, message: "A data de observação não pode estar no futuro." },
  invalid_decision: { status: 400, message: "Decisão inválida." },
  review_note_required: { status: 400, message: "Informe o motivo da rejeição." },
  review_note_too_long: { status: 400, message: "O motivo deve ter até 500 caracteres." },
  invalid_agent: { status: 400, message: "Agente inválido." },
  invalid_goal: { status: 400, message: "Descreva o objetivo em 3 a 2000 caracteres." },
  invalid_max_steps: { status: 400, message: "Número de passos fora do limite do workspace." },
  agents_killed: { status: 423, message: "O kill switch está ligado: nenhuma execução de agente pode começar." },
  run_limit_reached: { status: 429, message: "Limite de execuções nas últimas 24 horas atingido." },
  agent_run_not_found: { status: 404, message: "Execução não encontrada." },
  run_not_active: { status: 409, message: "Esta execução já foi encerrada." },
  kill_reason_required: { status: 400, message: "Informe o motivo para ligar o kill switch (3 a 500 caracteres)." },
  invalid_limits: { status: 400, message: "Limites fora da faixa permitida." },
  unknown_tool: { status: 400, message: "Ferramenta fora da allowlist." },
  invalid_mission_name: { status: 400, message: "Dê um nome de 3 a 120 caracteres à missão." },
  invalid_mission_schedule: { status: 400, message: "Agenda inválida: confira a frequência, o horário e o dia." },
  invalid_timezone: { status: 400, message: "Fuso horário inválido." },
  mission_limit_reached: { status: 429, message: "Limite de 20 missões ativas atingido. Arquive uma para criar outra." },
  mission_not_found: { status: 404, message: "Missão não encontrada." },
  mission_archived: { status: 409, message: "Esta missão foi arquivada." },
  invalid_mission_state: { status: 400, message: "Estado da missão inválido." },
  contact_not_found: { status: 404, message: "Contato não encontrado." },
  contact_anonymized: { status: 409, message: "Este contato foi anonimizado: não guarda mais dados pessoais nem recebe registros novos." },
  contact_already_exists: { status: 409, message: "Já existe um contato com este e-mail ou telefone no workspace." },
  contact_identifier_required: { status: 400, message: "Informe e-mail ou telefone." },
  contact_immutable: { status: 409, message: "Este dado do contato não pode ser alterado." },
  invalid_phone: { status: 400, message: "Telefone inválido. Use o formato +55 11 99999-0000." },
  consent_evidence_required: { status: 400, message: "Consentimento exige canal e evidência (onde e como foi dado)." },
  invalid_consent_action: { status: 400, message: "Ação de consentimento inválida." },
  invalid_purpose: { status: 400, message: "Finalidade inválida." },
  invalid_channel_consent: { status: 400, message: "Canal de contato inválido." },
  invalid_evidence_type: { status: 400, message: "Este tipo de evidência não serve para este registro." },
  invalid_occurred_at: { status: 400, message: "A data do fato não pode estar no futuro nem ter mais de 5 anos." },
  invalid_request_kind: { status: 400, message: "Tipo de pedido inválido." },
  invalid_request_channel: { status: 400, message: "Canal de recebimento inválido." },
  invalid_received_at: { status: 400, message: "A data de recebimento não pode estar no futuro nem ter mais de 1 ano." },
  request_details_too_long: { status: 400, message: "O texto do pedido deve ter até 1000 caracteres." },
  request_not_found: { status: 404, message: "Pedido do titular não encontrado." },
  request_already_resolved: { status: 409, message: "Este pedido já foi resolvido." },
  request_immutable: { status: 409, message: "Pedidos do titular não são editados." },
  invalid_request_status: { status: 400, message: "Decisão inválida para o pedido." },
  resolution_note_required: { status: 400, message: "Informe o motivo (3 a 1000 caracteres, sem dados pessoais)." },
  product_unavailable: { status: 404, message: "Produto indisponível ou fora de estoque." },
  external_product_cannot_checkout: { status: 400, message: "Produtos externos da Shopee são finalizados no site oficial da Shopee." },
  product_price_unavailable: { status: 400, message: "Produto sem preço configurado." },
  insufficient_stock: { status: 409, message: "Estoque insuficiente para a quantidade solicitada." },
  coupon_invalid: { status: 400, message: "Cupom inválido, inativo ou expirado." },
  coupon_limit_reached: { status: 409, message: "Este cupom atingiu o limite máximo de usos." },
  coupon_min_order_not_met: { status: 400, message: "O subtotal do pedido não atinge o valor mínimo deste cupom." },
  shipping_address_required: { status: 400, message: "Informe o endereço completo para entrega dos itens físicos." },
  order_not_found: { status: 404, message: "Pedido não encontrado." },
  reference_not_found: { status: 404, message: "Referência não encontrada." },
  reference_archived: { status: 409, message: "Esta referência foi arquivada e não muda mais." },
  reference_immutable: { status: 409, message: "O link e os dados lidos da plataforma não mudam. Arquive e salve de novo." },
  stale_version: { status: 409, message: "O vídeo mudou desde que foi aberto. Salve ou recarregue a versão atual antes de renderizar." },
  invalid_hash: { status: 400, message: "Versão inválida." },
  not_a_video: { status: 400, message: "Só peças de vídeo têm render no servidor." },
  version_snapshot_missing: { status: 409, message: "A versão salva não foi encontrada no histórico. Salve o vídeo de novo." },
  render_quota: { status: 429, message: "Limite de 30 renders por workspace em 24 horas atingido." },
  render_not_queued: { status: 409, message: "Este render já começou ou terminou e não pode ser cancelado." },
  reference_limit_reached: { status: 429, message: "Limite de referências atingido (60 por hora ou 2000 ativas). Tente mais tarde ou arquive as antigas." },
};

/** Mensagem segura para um código de negócio conhecido (para Server Actions). */
export function businessErrorMessage(error: unknown, fallback: string): string {
  const code = (error as DbError)?.message?.trim();
  return code && code in DB_BUSINESS_ERRORS ? DB_BUSINESS_ERRORS[code].message : fallback;
}

/** Mensagem segura para qualquer erro do banco (Server Actions), sem vazar detalhes. */
export function dbErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ValidationError) return error.message;
  const dbError = error as DbError;
  const code = dbError?.message?.trim();
  if (code && code in DB_BUSINESS_ERRORS) return DB_BUSINESS_ERRORS[code].message;
  if (dbError?.code === "23505") return "Já existe um registro com estes dados.";
  if (dbError?.code === "23514") return "Os dados não atendem às regras de validação.";
  if (dbError?.code === "23503") return "Este registro possui histórico vinculado. Arquive em vez de excluir.";
  if (dbError?.code === "42501") return "Seu papel não permite esta ação.";
  return fallback;
}

export function jsonError(status: number, code: string, message: string) {
  // Response padrão da web: funciona em Route Handlers e em testes fora do runtime do Next.
  return Response.json({ error: message, code }, { status });
}

/**
 * Converte qualquer erro em resposta HTTP sem vazar detalhes internos.
 * Detalhes ficam só no log do servidor.
 */
export function toErrorResponse(scope: string, error: unknown, fallbackMessage: string) {
  if (error instanceof ValidationError) {
    return jsonError(400, "invalid_input", error.message);
  }

  const dbError = error as DbError;
  const businessCode = dbError?.message?.trim();
  if (businessCode && businessCode in DB_BUSINESS_ERRORS) {
    const mapped = DB_BUSINESS_ERRORS[businessCode];
    return jsonError(mapped.status, businessCode, mapped.message);
  }
  if (dbError?.code === "23505") {
    return jsonError(409, "duplicate", "Já existe um registro com estes dados.");
  }
  if (dbError?.code === "23514") {
    return jsonError(400, "invalid_input", "Os dados não atendem às regras de validação.");
  }
  if (dbError?.code === "23503") {
    return jsonError(409, "has_dependencies", "Este registro possui histórico vinculado. Arquive em vez de excluir.");
  }
  if (dbError?.code === "42501") {
    return jsonError(403, "forbidden", "Seu papel não permite esta ação.");
  }

  log("error", scope, {
    code: dbError?.code ?? "unknown",
    message: error instanceof Error ? error.message : dbError?.message ?? String(error),
  });
  return jsonError(500, "internal_error", fallbackMessage);
}

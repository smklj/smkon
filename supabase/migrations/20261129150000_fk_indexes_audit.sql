-- Auditoria semanal 2026-11-29: cobre FKs simples apontadas pelo advisor de performance
-- (unindexed_foreign_keys) em staging e produção. Sem índice, apagar/atualizar um usuário
-- em auth.users faz varredura sequencial nessas tabelas para resolver "on delete".
-- Índices aditivos: não mudam linhas, políticas, grants nem comportamento.
--
-- Fora daqui de propósito: as FKs compostas (contact_id, organization_id) etc. já têm
-- índice começando pela coluna seletiva (ou pela PK), então o ganho não paga o custo de escrita.

create index if not exists external_action_requests_requested_by_fk_idx
  on public.external_action_requests (requested_by);

create index if not exists external_action_requests_decided_by_fk_idx
  on public.external_action_requests (decided_by);

create index if not exists store_coupons_created_by_fk_idx
  on public.store_coupons (created_by);

create index if not exists store_settings_updated_by_fk_idx
  on public.store_settings (updated_by);

create index if not exists store_integration_secrets_updated_by_fk_idx
  on public.store_integration_secrets (updated_by);

create index if not exists store_shipment_events_created_by_fk_idx
  on public.store_shipment_events (created_by);

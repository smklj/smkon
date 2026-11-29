begin;

do $fk_audit$
declare
  idx text;
begin
  foreach idx in array array[
    'external_action_requests_requested_by_fk_idx',
    'external_action_requests_decided_by_fk_idx',
    'store_coupons_created_by_fk_idx',
    'store_settings_updated_by_fk_idx',
    'store_integration_secrets_updated_by_fk_idx',
    'store_shipment_events_created_by_fk_idx'
  ] loop
    if to_regclass('public.' || idx) is null then
      raise exception 'índice de FK ausente: %', idx;
    end if;
  end loop;

  -- Índices não podem ter mexido em RLS das tabelas cobertas.
  if exists (
    select 1 from pg_class
    where oid in (
      'public.external_action_requests'::regclass,
      'public.store_coupons'::regclass,
      'public.store_settings'::regclass,
      'public.store_integration_secrets'::regclass,
      'public.store_shipment_events'::regclass
    ) and not relrowsecurity
  ) then
    raise exception 'tabela coberta perdeu RLS';
  end if;
end;
$fk_audit$;

rollback;

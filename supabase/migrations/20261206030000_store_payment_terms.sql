-- Loja L1 — condições de pagamento que a vitrine pode anunciar (P0-3 da auditoria L0).
--
-- A vitrine só anuncia "Nx sem juros" quando a loja informa aqui o mesmo número configurado
-- na conta do meio de pagamento. Sem valor (null), nada de "sem juros" é exibido.
-- Desconto Pix fica de fora de propósito: só entra junto com a regra no checkout (L4),
-- para o preço anunciado bater com o cobrado (Lei 13.455/2017).
--
-- Aditiva e idempotente: funciona tanto no schema do arquivo 20261125120000 quanto no schema
-- remoto atual de store_settings (que tem colunas diferentes). Não altera dado existente.

alter table public.store_settings
  add column if not exists max_interest_free_installments smallint,
  add column if not exists min_installment_cents integer not null default 500;

do $store_payment_terms$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_max_interest_free_installments_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_max_interest_free_installments_check
      check (max_interest_free_installments is null or max_interest_free_installments between 2 and 24);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_min_installment_cents_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_min_installment_cents_check
      check (min_installment_cents >= 100);
  end if;
end;
$store_payment_terms$;

comment on column public.store_settings.max_interest_free_installments is
  'Maior número de parcelas sem juros configurado no meio de pagamento. Null = a loja não anuncia parcelamento sem juros.';
comment on column public.store_settings.min_installment_cents is
  'Valor mínimo de cada parcela anunciada, em centavos.';

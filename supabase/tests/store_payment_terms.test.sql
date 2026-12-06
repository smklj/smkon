begin;

do $store_payment_terms_test$
declare
  v_org uuid := gen_random_uuid();
  v_user uuid := gen_random_uuid();
  v_max smallint;
  v_min integer;
  v_failed boolean;
begin
  -- Colunas existem com os tipos esperados
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'store_settings'
      and column_name = 'max_interest_free_installments' and data_type = 'smallint' and is_nullable = 'YES'
  ) then
    raise exception 'store_settings.max_interest_free_installments must exist as nullable smallint';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'store_settings'
      and column_name = 'min_installment_cents' and data_type = 'integer' and is_nullable = 'NO'
  ) then
    raise exception 'store_settings.min_installment_cents must exist as not null integer';
  end if;

  -- RLS continua ligada
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'store_settings' and c.relrowsecurity
  ) then
    raise exception 'store_settings must keep RLS enabled';
  end if;

  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values (v_user, 'authenticated', 'authenticated', 'loja-l1@example.invalid', '', now(), now(), now());

  insert into public.organizations (id, name, slug, created_by)
  values (v_org, 'Loja L1 teste', 'loja-l1-teste', v_user);

  -- Padrão: nada anunciado, mínimo de R$ 5,00
  insert into public.store_settings (organization_id) values (v_org);
  select max_interest_free_installments, min_installment_cents into v_max, v_min
  from public.store_settings where organization_id = v_org;
  if v_max is not null or v_min <> 500 then
    raise exception 'defaults must be (null, 500), got (%, %)', v_max, v_min;
  end if;

  -- Valor válido
  update public.store_settings set max_interest_free_installments = 6, min_installment_cents = 1000
  where organization_id = v_org;

  -- Fora da faixa: 1 parcela, 25 parcelas, mínimo abaixo de R$ 1,00
  v_failed := false;
  begin
    update public.store_settings set max_interest_free_installments = 1 where organization_id = v_org;
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception '1 installment must be rejected'; end if;

  v_failed := false;
  begin
    update public.store_settings set max_interest_free_installments = 25 where organization_id = v_org;
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception '25 installments must be rejected'; end if;

  v_failed := false;
  begin
    update public.store_settings set min_installment_cents = 99 where organization_id = v_org;
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'min installment below 100 cents must be rejected'; end if;
end;
$store_payment_terms_test$;

rollback;

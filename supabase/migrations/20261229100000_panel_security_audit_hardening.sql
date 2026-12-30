-- ==========================================================================
-- Hardening da Auditoria Completa do Painel de Controles (29/12/2026)
--
-- ATENÇÃO: esta migration foi gerada localmente e NÃO foi aplicada em
-- produção automaticamente (regra de governança: requer autorização explícita
-- do owner antes de executar no Supabase produção).
--
-- Escopo:
--   1. P0-SEC-1: Travar public.ensure_workspace() para fazer bootstrap apenas
--      quando ainda não existe nenhuma organização (evita que ex-membro
--      removido crie nova org como owner).
--   2. P0-SEC-2: Atualizar public.audit_redact(jsonb) para recursão em arrays
--      JSONB (redigindo PII e shareToken dentro de proposals[]).
--   3. P1-SEC-1 / P1-SEC-2: Fechar policies RLS abertas de leitura em tabelas
--      financeiras (store.revenue.read), store_coupons (store.coupons.write),
--      audiência (owner/admin) e tabelas OS-01 de suporte (support.tickets.read).
--   4. P2-5: Adicionar triggers de auditoria em product_reviews e tabelas de
--      recursos de suporte.
-- ==========================================================================

-- 1) Travar ensure_workspace(): só cria org automática se não existir nenhuma
create or replace function public.ensure_workspace()
returns table (workspace_id uuid, member_role text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_any_org_exists boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- Serializa chamadas concorrentes do mesmo usuário (evita workspaces duplicados).
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  return query
    select m.organization_id, m.role
    from public.organization_members m
    where m.user_id = v_uid
    order by m.created_at
    limit 1;
  if found then
    return;
  end if;

  -- Bootstrap inicial permitido somente no primeiro setup (banco sem organizações).
  select exists(select 1 from public.organizations limit 1) into v_any_org_exists;
  if v_any_org_exists then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.organizations (name, slug, created_by)
  values ('SMKON Workspace', 'smkon-' || substr(replace(v_uid::text, '-', ''), 1, 12), v_uid)
  returning id into v_org;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, v_uid, 'owner');

  return query select v_org, 'owner'::text;
end;
$$;

-- 2) Redação recursiva em objetos E arrays JSONB (cobre proposals[] em store_settings)
create or replace function public.audit_redact(p_data jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when p_data is null then null
    when jsonb_typeof(p_data) = 'array' then (
      select coalesce(jsonb_agg(public.audit_redact(elem)), '[]'::jsonb)
      from jsonb_array_elements(p_data) as elem
    )
    when jsonb_typeof(p_data) = 'object' then (
      select coalesce(
        jsonb_object_agg(
          e.key,
          case
            when e.key <> 'content_hash'
             and e.key ~* '(email|phone|cpf|cnpj|document|address|token|secret|password|hash|encrypt|cipher|_key$|^key$|postal|^ip$|ip_address|customer_name|full_name|birth|whatsapp|client_ip|shareToken|customer_email|customer_phone)'
              then to_jsonb('[oculto]'::text)
            when jsonb_typeof(e.value) in ('object', 'array')
              then public.audit_redact(e.value)
            else e.value
          end
        ),
        '{}'::jsonb
      )
      from jsonb_each(p_data) as e
    )
    else p_data
  end;
$$;

-- 3) RLS: Tabelas financeiras restritas a store.revenue.read
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array[
    'financial_ledger_entries',
    'sales_orders',
    'sales_order_adjustments',
    'affiliate_conversions',
    'ad_campaign_daily_metrics',
    'commission_status_history'
  ]
  loop
    if to_regclass('public.' || tbl) is not null then
      for pol in
        select policyname from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'SELECT'
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
      end loop;
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.member_can(organization_id, ''store.revenue.read''))',
        'rbac_read_' || tbl,
        tbl
      );
    end if;
  end loop;
end $$;

-- 4) RLS: store_coupons restrito a store.coupons.write
do $$
declare pol record;
begin
  if to_regclass('public.store_coupons') is not null then
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'store_coupons' and cmd = 'SELECT'
    loop
      execute format('drop policy if exists %I on public.store_coupons', pol.policyname);
    end loop;
    create policy rbac_read_store_coupons on public.store_coupons
      for select to authenticated
      using (public.member_can(organization_id, 'store.coupons.write'));
  end if;
end $$;

-- 5) RLS: Audiência / LGPD restrita a owner/admin
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array['contacts', 'consent_events', 'data_subject_requests']
  loop
    if to_regclass('public.' || tbl) is not null then
      for pol in
        select policyname from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'SELECT'
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
      end loop;
      execute format(
        'create policy %I on public.%I for select to authenticated using (exists (select 1 from public.organization_members m where m.organization_id = %I.organization_id and m.user_id = auth.uid() and m.role in (''owner'', ''admin'')))',
        'rbac_read_' || tbl,
        tbl,
        tbl
      );
    end if;
  end loop;
end $$;

-- 6) RLS: Tabelas OS-01 de suporte restritas a support.tickets.read
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array[
    'support_departments',
    'support_sla_config',
    'support_messages',
    'support_attachments',
    'support_ticket_presence',
    'support_canned_responses',
    'support_kb_articles',
    'support_csat_ratings',
    'support_qa_reviews'
  ]
  loop
    if to_regclass('public.' || tbl) is not null then
      for pol in
        select policyname from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'SELECT'
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
      end loop;
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.member_can(organization_id, ''support.tickets.read''))',
        'rbac_read_' || tbl,
        tbl
      );
    end if;
  end loop;
end $$;

-- 7) Triggers de auditoria em product_reviews e tabelas administrativas de suporte
do $$
declare
  tbl text;
begin
  if to_regprocedure('public.audit_row_change()') is not null then
    foreach tbl in array array[
      'product_reviews',
      'support_queues',
      'support_categories',
      'support_templates',
      'support_articles'
    ]
    loop
      if to_regclass('public.' || tbl) is not null then
        execute format('drop trigger if exists %I on public.%I', 'audit_' || tbl, tbl);
        execute format(
          'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row_change()',
          'audit_' || tbl,
          tbl
        );
      end if;
    end loop;
  end if;
end $$;

-- Loja L7 — recuperação de carrinho abandonado.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- store_cart_recoveries: uma sacola por (organização, e-mail), guardada só quando a pessoa marcou
--   no checkout que quer um lembrete (consentimento). Itens = ids + quantidade (preço e estoque são
--   lidos do catálogo na hora de mandar). Máximo de 2 lembretes. O aparelho conversa com a linha
--   por um token aleatório (só o hash fica aqui); os links do e-mail são HMAC do id (nada a guardar).
-- store_cart_recovery_optouts: quem pediu para não receber lembretes daquela loja. Fica mesmo depois
--   que a sacola é apagada (é o que impede um novo envio); só o e-mail e a data.
--
-- Escrita só por service_role (rotas da loja e rodada agendada). Leitura por owner/admin da
-- organização (há e-mail: dado pessoal, mesmo nível dos pedidos). Retenção: 30 dias
-- (store_cart_recovery_purge, chamada pela rodada agendada).

begin;

create table if not exists public.store_cart_recoveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' and char_length(email) between 5 and 200),
  customer_name text check (customer_name is null or char_length(customer_name) between 1 and 120),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 30),
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  client_token_hash text not null check (client_token_hash ~ '^[a-f0-9]{64}$'),
  consent_at timestamptz not null default now(),
  status text not null default 'active'
    check (status in ('active', 'recovered', 'converted', 'opted_out', 'expired', 'empty')),
  last_activity_at timestamptz not null default now(),
  reminders_sent smallint not null default 0 check (reminders_sent between 0 and 2),
  next_reminder_at timestamptz,
  last_reminder_at timestamptz,
  last_send_result text check (last_send_result is null or last_send_result in ('sent', 'provider_error', 'invalid_recipient')),
  recovered_at timestamptz,
  converted_order_id uuid references public.store_orders(id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_cart_recoveries_org_email_key unique (organization_id, email),
  constraint store_cart_recoveries_client_token_key unique (client_token_hash),
  -- Ativa sem 2 lembretes enviados tem sempre o próximo horário; encerrada não tem.
  constraint store_cart_recoveries_schedule check (
    (status = 'active' and (reminders_sent = 2 or next_reminder_at is not null))
    or (status <> 'active' and next_reminder_at is null)
  ),
  constraint store_cart_recoveries_closed check ((status = 'active') = (closed_at is null))
);

create index if not exists store_cart_recoveries_due_idx
  on public.store_cart_recoveries (next_reminder_at) where status = 'active';
create index if not exists store_cart_recoveries_org_time_idx
  on public.store_cart_recoveries (organization_id, updated_at desc);
create index if not exists store_cart_recoveries_order_fk_idx
  on public.store_cart_recoveries (converted_order_id) where converted_order_id is not null;

create table if not exists public.store_cart_recovery_optouts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and char_length(email) between 5 and 200),
  created_at timestamptz not null default now(),
  primary key (organization_id, email)
);

-- Pedido convertido tem de ser da mesma organização.
create or replace function public.store_cart_recovery_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.converted_order_id is not null and not exists (
    select 1 from public.store_orders o
    where o.id = new.converted_order_id and o.organization_id = new.organization_id
  ) then
    raise exception 'store_cart_recovery_org_mismatch' using errcode = '23514';
  end if;
  -- E-mail que pediu para sair não volta a ficar ativo.
  if new.status = 'active' and exists (
    select 1 from public.store_cart_recovery_optouts x
    where x.organization_id = new.organization_id and x.email = new.email
  ) then
    raise exception 'store_cart_recovery_opted_out' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.store_cart_recovery_guard() from public, anon, authenticated;

drop trigger if exists store_cart_recoveries_guard on public.store_cart_recoveries;
create trigger store_cart_recoveries_guard
  before insert or update on public.store_cart_recoveries
  for each row execute function public.store_cart_recovery_guard();

alter table public.store_cart_recoveries enable row level security;
alter table public.store_cart_recovery_optouts enable row level security;

revoke all on public.store_cart_recoveries from public, anon, authenticated;
revoke all on public.store_cart_recovery_optouts from public, anon, authenticated;
grant select on public.store_cart_recoveries to authenticated;
grant select on public.store_cart_recovery_optouts to authenticated;
revoke all on public.store_cart_recoveries from service_role;
revoke all on public.store_cart_recovery_optouts from service_role;
grant select, insert, update, delete on public.store_cart_recoveries to service_role;
-- Saída é permanente pelo site: o service_role só acrescenta e lê.
grant select, insert on public.store_cart_recovery_optouts to service_role;

drop policy if exists "admins read cart recoveries" on public.store_cart_recoveries;
create policy "admins read cart recoveries"
  on public.store_cart_recoveries for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_cart_recoveries.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

drop policy if exists "admins read cart recovery optouts" on public.store_cart_recovery_optouts;
create policy "admins read cart recovery optouts"
  on public.store_cart_recovery_optouts for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_cart_recovery_optouts.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- Retenção de 30 dias: apaga encerradas e ativas sem mudança há 30 dias. Só service_role.
create or replace function public.store_cart_recovery_purge(p_before timestamptz default now() - interval '30 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_before > now() - interval '7 days' then
    raise exception 'store_cart_recovery_purge_too_recent' using errcode = '22023';
  end if;
  delete from public.store_cart_recoveries
  where (status <> 'active' and updated_at < p_before)
     or (status = 'active' and last_activity_at < p_before);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.store_cart_recovery_purge(timestamptz) from public, anon, authenticated;
grant execute on function public.store_cart_recovery_purge(timestamptz) to service_role;

comment on table public.store_cart_recoveries is
  'Sacolas com lembrete por e-mail pedido no checkout (L7). Máx. 2 lembretes, 30 dias de retenção.';
comment on table public.store_cart_recovery_optouts is
  'E-mails que pediram para não receber lembretes de sacola daquela organização (L7).';

commit;

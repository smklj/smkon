-- Loja L5 — eventos de funil e atribuição do pedido (contrato ADR-008).
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- store_funnel_events: view_item, add_to_cart, begin_checkout (navegador, via API com service_role)
--   e purchase (webhook, na aprovação do pagamento). Pseudônimo: sessão gerada no navegador, sem IP,
--   nome, e-mail ou documento. Retenção de 13 meses (store_funnel_events_purge).
-- store_order_attributions: UTMs da visita (primeiro e último toque) gravadas no pedido, sem a
--   sessão (o pedido identifica a pessoa; a sessão ligaria a navegação a ela). Vive com o pedido.
--
-- Escrita só por service_role (as rotas leem organização, preço e canal do banco). Leitura por
-- owner/admin/analyst da organização (sem dado pessoal; o pedido em si continua owner/admin).
-- Canal de receita (own/affiliate/media) e origem do tráfego (traffic_type) são colunas separadas.

begin;

create table if not exists public.store_funnel_events (
  id bigint generated always as identity primary key,
  event_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_name text not null check (event_name in ('view_item', 'add_to_cart', 'begin_checkout', 'purchase')),
  occurred_at timestamptz not null default now(),
  session_id text check (session_id is null or session_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  order_id uuid references public.store_orders(id) on delete set null,
  quantity integer check (quantity is null or quantity between 1 and 3000),
  item_count integer check (item_count is null or item_count between 1 and 100),
  value_cents integer check (value_cents is null or value_cents >= 0),
  currency char(3) not null default 'BRL' check (currency = 'BRL'),
  revenue_channel text not null check (revenue_channel in ('own', 'affiliate', 'media')),
  traffic_type text not null default 'unknown' check (traffic_type in (
    'paid_media', 'social', 'email', 'affiliate', 'organic_search', 'referral', 'direct', 'unknown'
  )),
  utm_source text check (utm_source is null or char_length(utm_source) between 1 and 150),
  utm_medium text check (utm_medium is null or char_length(utm_medium) between 1 and 150),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) between 1 and 150),
  utm_content text check (utm_content is null or char_length(utm_content) between 1 and 150),
  landing_path text check (landing_path is null or (char_length(landing_path) <= 300 and landing_path like '/%')),
  referrer_host text check (referrer_host is null or referrer_host ~ '^[a-z0-9.-]{1,255}$'),
  created_at timestamptz not null default now(),
  constraint store_funnel_events_event_id_key unique (event_id),
  -- purchase é venda aprovada: sempre tem valor; o pedido pode sumir depois (set null), o valor fica.
  constraint store_funnel_events_purchase_value check (event_name <> 'purchase' or value_cents is not null),
  -- purchase aponta para um pedido (pessoa identificada): nunca leva a sessão, senão a navegação
  -- pseudônima viraria histórico de um comprador conhecido.
  constraint store_funnel_events_purchase_no_session check (event_name <> 'purchase' or session_id is null)
);

create index if not exists store_funnel_events_org_time_idx
  on public.store_funnel_events (organization_id, occurred_at desc);
create index if not exists store_funnel_events_org_name_time_idx
  on public.store_funnel_events (organization_id, event_name, occurred_at desc);
create index if not exists store_funnel_events_product_fk_idx
  on public.store_funnel_events (product_id) where product_id is not null;
create index if not exists store_funnel_events_variant_fk_idx
  on public.store_funnel_events (variant_id) where variant_id is not null;
create index if not exists store_funnel_events_order_fk_idx
  on public.store_funnel_events (order_id) where order_id is not null;
-- Uma venda conta uma vez, mesmo se o webhook repetir com outro event_id.
create unique index if not exists store_funnel_events_purchase_order_uidx
  on public.store_funnel_events (order_id) where event_name = 'purchase' and order_id is not null;

create table if not exists public.store_order_attributions (
  order_id uuid primary key references public.store_orders(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Sem session_id de propósito: o pedido identifica a pessoa; aqui fica só de qual campanha veio.
  revenue_channel text not null default 'own' check (revenue_channel in ('own', 'affiliate', 'media')),
  traffic_type text not null default 'unknown' check (traffic_type in (
    'paid_media', 'social', 'email', 'affiliate', 'organic_search', 'referral', 'direct', 'unknown'
  )),
  utm_source text check (utm_source is null or char_length(utm_source) between 1 and 150),
  utm_medium text check (utm_medium is null or char_length(utm_medium) between 1 and 150),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) between 1 and 150),
  utm_content text check (utm_content is null or char_length(utm_content) between 1 and 150),
  landing_path text check (landing_path is null or (char_length(landing_path) <= 300 and landing_path like '/%')),
  referrer_host text check (referrer_host is null or referrer_host ~ '^[a-z0-9.-]{1,255}$'),
  touched_at timestamptz,
  first_traffic_type text not null default 'unknown' check (first_traffic_type in (
    'paid_media', 'social', 'email', 'affiliate', 'organic_search', 'referral', 'direct', 'unknown'
  )),
  first_utm_source text check (first_utm_source is null or char_length(first_utm_source) between 1 and 150),
  first_utm_medium text check (first_utm_medium is null or char_length(first_utm_medium) between 1 and 150),
  first_utm_campaign text check (first_utm_campaign is null or char_length(first_utm_campaign) between 1 and 150),
  first_utm_content text check (first_utm_content is null or char_length(first_utm_content) between 1 and 150),
  first_touched_at timestamptz,
  measurement_consent boolean not null,
  created_at timestamptz not null default now(),
  -- Sem consentimento de medição não se guarda origem nenhuma.
  constraint store_order_attributions_consent check (
    measurement_consent
    or (traffic_type = 'unknown' and first_traffic_type = 'unknown'
        and utm_source is null and utm_medium is null and utm_campaign is null and utm_content is null
        and first_utm_source is null and first_utm_medium is null and first_utm_campaign is null
        and first_utm_content is null and landing_path is null and referrer_host is null)
  )
);

create index if not exists store_order_attributions_org_idx
  on public.store_order_attributions (organization_id, created_at desc);

-- Organização do evento/atribuição tem de ser a do pedido, do produto e da variação citados.
create or replace function public.store_funnel_org_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'store_order_attributions' then
    if not exists (select 1 from public.store_orders o where o.id = new.order_id and o.organization_id = new.organization_id) then
      raise exception 'store_funnel_org_mismatch' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.order_id is not null and not exists (
    select 1 from public.store_orders o where o.id = new.order_id and o.organization_id = new.organization_id
  ) then
    raise exception 'store_funnel_org_mismatch' using errcode = '23514';
  end if;
  if new.product_id is not null and not exists (
    select 1 from public.products p where p.id = new.product_id and p.organization_id = new.organization_id
  ) then
    raise exception 'store_funnel_org_mismatch' using errcode = '23514';
  end if;
  if new.variant_id is not null and not exists (
    select 1 from public.product_variants v
    where v.id = new.variant_id and v.organization_id = new.organization_id
      and (new.product_id is null or v.product_id = new.product_id)
  ) then
    raise exception 'store_funnel_org_mismatch' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.store_funnel_org_guard() from public, anon, authenticated;

drop trigger if exists store_funnel_events_org_guard on public.store_funnel_events;
create trigger store_funnel_events_org_guard
  before insert on public.store_funnel_events
  for each row execute function public.store_funnel_org_guard();

drop trigger if exists store_order_attributions_org_guard on public.store_order_attributions;
create trigger store_order_attributions_org_guard
  before insert on public.store_order_attributions
  for each row execute function public.store_funnel_org_guard();

-- Registro de funil é só de acréscimo: ninguém altera evento ou atribuição depois de gravado.
-- Única exceção: o banco anulando product_id/variant_id/order_id quando o produto, a variação ou o
-- pedido é apagado (on delete set null), para não travar a exclusão no catálogo.
create or replace function public.store_funnel_reject_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fk text[] := array['product_id', 'variant_id', 'order_id'];
begin
  -- IFs aninhados: a atribuição não tem product_id e o PL/pgSQL resolveria o campo mesmo com o
  -- primeiro teste falso.
  if tg_table_name = 'store_funnel_events' then
    if (to_jsonb(new) - v_fk) = (to_jsonb(old) - v_fk)
      and (new.product_id is not distinct from old.product_id or new.product_id is null)
      and (new.variant_id is not distinct from old.variant_id or new.variant_id is null)
      and (new.order_id is not distinct from old.order_id or new.order_id is null)
    then
      return new;
    end if;
  end if;
  raise exception 'store_funnel_append_only' using errcode = '42501';
end;
$$;

drop trigger if exists store_funnel_events_no_update on public.store_funnel_events;
create trigger store_funnel_events_no_update
  before update on public.store_funnel_events
  for each row execute function public.store_funnel_reject_update();

drop trigger if exists store_order_attributions_no_update on public.store_order_attributions;
create trigger store_order_attributions_no_update
  before update on public.store_order_attributions
  for each row execute function public.store_funnel_reject_update();

alter table public.store_funnel_events enable row level security;
alter table public.store_order_attributions enable row level security;

revoke all on public.store_funnel_events from public, anon, authenticated;
revoke all on public.store_order_attributions from public, anon, authenticated;
grant select on public.store_funnel_events to authenticated;
grant select on public.store_order_attributions to authenticated;
-- O Supabase costuma dar ALL ao service_role em tabelas novas: aqui só leitura e acréscimo.
-- A purga (security definer, dona = quem roda a migration) continua apagando o que venceu.
revoke all on public.store_funnel_events from service_role;
revoke all on public.store_order_attributions from service_role;
grant select, insert on public.store_funnel_events to service_role;
grant select, insert on public.store_order_attributions to service_role;

drop policy if exists "members read store funnel events" on public.store_funnel_events;
create policy "members read store funnel events"
  on public.store_funnel_events for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_funnel_events.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'analyst')
  ));

drop policy if exists "members read store order attributions" on public.store_order_attributions;
create policy "members read store order attributions"
  on public.store_order_attributions for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_order_attributions.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'analyst')
  ));

-- Retenção de 13 meses (base legal do L5). Chamada só pelo service_role (worker agendado).
create or replace function public.store_funnel_events_purge(p_before timestamptz default now() - interval '13 months')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_before > now() - interval '30 days' then
    raise exception 'store_funnel_purge_too_recent' using errcode = '22023';
  end if;
  delete from public.store_funnel_events where occurred_at < p_before;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.store_funnel_events_purge(timestamptz) from public, anon, authenticated;
grant execute on function public.store_funnel_events_purge(timestamptz) to service_role;

comment on table public.store_funnel_events is
  'Funil da loja (ADR-008): view_item, add_to_cart, begin_checkout, purchase. Pseudônimo, só acréscimo, 13 meses.';
comment on table public.store_order_attributions is
  'UTMs da visita gravadas no pedido (primeiro e último toque não direto, 30 dias), sem sessão. Sem medição: unknown.';

commit;

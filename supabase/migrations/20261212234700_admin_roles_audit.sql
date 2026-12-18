-- SMKON Painel · Marco A2 — papéis com permissão por ação e trilha de auditoria consultável.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- Antes: o painel só conhecia owner/admin (escrita) e analyst/viewer (leitura); toda checagem
-- era `role in ('owner','admin')` espalhada. Não havia atendente nem financeiro, a troca de
-- credencial do Metricool só ia para o log do servidor e a trilha (audit_log) não tinha tela.
--
-- Agora:
--   1. Papéis novos `support` (Atendente) e `finance` (Financeiro) em membros e convites.
--      `analyst` aparece como "Editor" na tela (o valor do banco não muda: Studio, IA e
--      inteligência de produto já liberam edição para ele).
--   2. Matriz papel → permissão em public.role_permissions (espelho exato de
--      src/lib/admin/permissions.ts, conferido por tests/unit/admin-permissions.test.ts) e
--      public.member_can(organização, permissão), usada pela RLS e pelas funções do painel.
--   3. RLS e funções da Loja passam a perguntar a permissão, não o papel: atendente lê e muda
--      pedidos; financeiro lê pedidos e receita (store_payments, resumo); receita some do resumo
--      para quem não tem `store.revenue.read`.
--   4. Auditoria: ação CREDENTIAL (só metadados: provedor, operação e nomes dos campos, nunca
--      valor, hash ou cifra) para Metricool, credenciais da loja e Mercado Livre; trilha nas
--      tabelas da loja que faltavam (cupons, configurações, variações); função de consulta com
--      filtros, paginação por id e redação de campos sensíveis (admin_list_audit).
--   5. admin_set_metricool_credentials: grava a credencial do Metricool com o autor (servidor
--      com service role não tem auth.uid()) e confere a permissão dele no banco.
--   6. Escrita do servidor com service role (produtos, cupons) informa o autor pelo cabeçalho
--      x-smkon-actor; audit_row_change passa a registrá-lo (antes: autor nulo).

begin;

-- ---------------------------------------------------------------------------
-- 1. Papéis novos em membros e convites
-- ---------------------------------------------------------------------------
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select c.conname, c.conrelid::regclass::text as rel
    from pg_constraint c
    where c.contype = 'c'
      and c.conrelid in ('public.organization_members'::regclass, 'public.organization_invitations'::regclass)
      and pg_get_constraintdef(c.oid) ilike '%role%'
  loop
    execute format('alter table %s drop constraint %I', v_constraint.rel, v_constraint.conname);
  end loop;
end;
$$;

alter table public.organization_members
  add constraint organization_members_role_check
  check (role in ('owner', 'admin', 'analyst', 'support', 'finance', 'viewer'));

alter table public.organization_invitations
  add constraint organization_invitations_role_check
  check (role in ('admin', 'analyst', 'support', 'finance', 'viewer'));

-- ---------------------------------------------------------------------------
-- 2. Matriz de permissões (espelho de src/lib/admin/permissions.ts)
-- ---------------------------------------------------------------------------
create table public.role_permissions (
  role text not null check (role in ('owner', 'admin', 'analyst', 'support', 'finance', 'viewer')),
  permission text not null check (permission ~ '^[a-z_]+(\.[a-z_]+)+$'),
  primary key (role, permission)
);

comment on table public.role_permissions is
  'Matriz papel → permissão do Painel (A2). Espelho de src/lib/admin/permissions.ts; mudar os dois juntos.';

alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from public, anon, authenticated;
grant select on public.role_permissions to authenticated;

create policy "members read role permissions"
on public.role_permissions for select to authenticated
using (true);

-- A matriz só muda por migration revisada.
create trigger role_permissions_read_only
before insert or update or delete on public.role_permissions
for each row when (current_setting('smkon.role_permissions_seed', true) is distinct from 'on')
execute function public.reject_mutation();

select set_config('smkon.role_permissions_seed', 'on', true);
-- seed:role_permissions:start
insert into public.role_permissions (role, permission) values
  ('owner', 'members.manage'),
  ('owner', 'invitations.manage'),
  ('owner', 'integrations.manage'),
  ('owner', 'audit.read'),
  ('owner', 'audit.read_finance'),
  ('owner', 'store.products.write'),
  ('owner', 'store.orders.read'),
  ('owner', 'store.orders.update'),
  ('owner', 'store.customers.read'),
  ('owner', 'store.revenue.read'),
  ('owner', 'store.coupons.write'),
  ('owner', 'store.settings.write'),
  ('admin', 'invitations.manage'),
  ('admin', 'integrations.manage'),
  ('admin', 'audit.read'),
  ('admin', 'audit.read_finance'),
  ('admin', 'store.products.write'),
  ('admin', 'store.orders.read'),
  ('admin', 'store.orders.update'),
  ('admin', 'store.customers.read'),
  ('admin', 'store.revenue.read'),
  ('admin', 'store.coupons.write'),
  ('admin', 'store.settings.write'),
  ('support', 'store.orders.read'),
  ('support', 'store.orders.update'),
  ('support', 'store.customers.read'),
  ('finance', 'store.orders.read'),
  ('finance', 'store.revenue.read'),
  ('finance', 'audit.read_finance');
-- seed:role_permissions:end
select set_config('smkon.role_permissions_seed', 'off', true);

-- Permissão do usuário da sessão na organização. security definer: lê membership sem passar
-- pela RLS de organization_members (evita recursão nas policies que a usam).
create or replace function public.member_can(p_organization_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.role_permissions rp on rp.role = m.role
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
      and rp.permission = p_permission
  );
$$;

revoke all on function public.member_can(uuid, text) from public, anon;
grant execute on function public.member_can(uuid, text) to authenticated, service_role;

-- Mesma pergunta para um usuário informado pelo servidor (service role não tem auth.uid()).
create or replace function public.user_can(p_organization_id uuid, p_user_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.role_permissions rp on rp.role = m.role
    where m.organization_id = p_organization_id
      and m.user_id = p_user_id
      and rp.permission = p_permission
  );
$$;

revoke all on function public.user_can(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.user_can(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Membros e convites aceitam os papéis novos
-- ---------------------------------------------------------------------------
-- Só a lista de papéis aceitos muda (corpo igual ao de 20261119070000_workspace_members.sql).
create or replace function public.change_member_role(
  p_organization_id uuid,
  p_user_id uuid,
  p_role text
)
returns table (user_id uuid, member_role text, changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_target_role text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('owner', 'admin', 'analyst', 'support', 'finance', 'viewer') then
    raise exception 'invalid_member_role' using errcode = 'P0001';
  end if;

  -- Serializa mudanças de membership do workspace. A permissão é conferida depois
  -- do lock, para que dois owners não se rebaixem ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtextextended('organization_members:' || coalesce(p_organization_id::text, ''), 0));

  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id and m.user_id = v_uid and m.role = 'owner'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select m.role into v_target_role
  from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = p_user_id
  for update;

  if v_target_role is null then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  if v_target_role = p_role then
    return query select p_user_id, v_target_role, false;
    return;
  end if;

  if v_target_role = 'owner' and (
    select count(*) from public.organization_members m
    where m.organization_id = p_organization_id and m.role = 'owner'
  ) <= 1 then
    raise exception 'last_owner' using errcode = 'P0001';
  end if;

  update public.organization_members m
  set role = p_role
  where m.organization_id = p_organization_id and m.user_id = p_user_id;

  return query select p_user_id, p_role, true;
end;
$$;

-- Lista de papéis convidáveis + permissão invitations.manage (corpo igual ao de 20261118190000).
create or replace function public.create_invitation(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_token_hash text
)
returns table (invitation_id uuid, created boolean, invitation_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_caller_role text;
  v_existing public.organization_invitations%rowtype;
  v_new_id uuid;
  v_new_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select m.role into v_caller_role
  from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = v_uid;

  if v_caller_role is null or not public.member_can(p_organization_id, 'invitations.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'analyst', 'support', 'finance', 'viewer') then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_token' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.organization_members m
    join auth.users u on u.id = m.user_id
    where m.organization_id = p_organization_id and lower(u.email) = v_email
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  -- Serializa convites para o mesmo workspace/e-mail.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || v_email, 0));

  select * into v_existing
  from public.organization_invitations i
  where i.organization_id = p_organization_id
    and i.email = v_email
    and i.accepted_at is null
    and i.revoked_at is null
  for update;

  if v_existing.id is not null then
    if v_existing.expires_at > now() then
      -- Idempotente: devolve o convite existente sem gerar novo token.
      return query select v_existing.id, false, v_existing.expires_at;
      return;
    end if;
    -- Expirado: encerra antes de criar outro.
    update public.organization_invitations
    set revoked_at = now(), revoked_by = v_uid
    where id = v_existing.id;
  end if;

  insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by)
  values (p_organization_id, v_email, p_role, p_token_hash, v_uid)
  returning id, expires_at into v_new_id, v_new_expires;

  return query select v_new_id, true, v_new_expires;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Loja: RLS e funções por permissão
-- ---------------------------------------------------------------------------
-- Leitura DIRETA da linha do pedido (com nome, e-mail, telefone e endereço do cliente) só para
-- quem tem store.customers.read (dono, administrador, atendente). A RLS é por linha: o Financeiro
-- lê pedidos pela função store_admin_list_orders, que devolve a lista sem os dados do cliente.
drop policy if exists "owners admins read store orders" on public.store_orders;
create policy "panel reads store orders"
on public.store_orders for select to authenticated
using ((select public.member_can(organization_id, 'store.customers.read')));

drop policy if exists "owners admins read store order items" on public.store_order_items;
create policy "panel reads store order items"
on public.store_order_items for select to authenticated
using ((select public.member_can(organization_id, 'store.orders.read')));

drop policy if exists "owners admins read store payments" on public.store_payments;
create policy "panel reads store payments"
on public.store_payments for select to authenticated
using ((select public.member_can(organization_id, 'store.revenue.read')));

drop policy if exists "owners admins read shipment events" on public.store_shipment_events;
create policy "panel reads shipment events"
on public.store_shipment_events for select to authenticated
using ((select public.member_can(organization_id, 'store.orders.read')));

-- Inserção direta de evento de envio continua como antes (owner/admin): o Atendente muda
-- status e rastreio só por store_admin_update_order, que valida a transição.

drop policy if exists "owners admins read digital deliveries" on public.store_digital_deliveries;
create policy "panel reads digital deliveries"
on public.store_digital_deliveries for select to authenticated
using ((select public.member_can(organization_id, 'store.orders.read')));

drop policy if exists "owners admins insert store coupons" on public.store_coupons;
drop policy if exists "owners admins update store coupons" on public.store_coupons;
drop policy if exists "owners admins delete store coupons" on public.store_coupons;
create policy "panel inserts store coupons"
on public.store_coupons for insert to authenticated
with check ((select public.member_can(organization_id, 'store.coupons.write')));
create policy "panel updates store coupons"
on public.store_coupons for update to authenticated
using ((select public.member_can(organization_id, 'store.coupons.write')))
with check ((select public.member_can(organization_id, 'store.coupons.write')));
create policy "panel deletes store coupons"
on public.store_coupons for delete to authenticated
using ((select public.member_can(organization_id, 'store.coupons.write')));

drop policy if exists "owners admins insert store settings" on public.store_settings;
drop policy if exists "owners admins update store settings" on public.store_settings;
create policy "panel inserts store settings"
on public.store_settings for insert to authenticated
with check ((select public.member_can(organization_id, 'store.settings.write')));
create policy "panel updates store settings"
on public.store_settings for update to authenticated
using ((select public.member_can(organization_id, 'store.settings.write')))
with check ((select public.member_can(organization_id, 'store.settings.write')));

-- Mudança de status/rastreio: permissão store.orders.update (dono, administrador, atendente).
-- Só a checagem de papel muda (corpo igual ao de 20261206234700_store_admin_order_transitions.sql).
create or replace function public.store_admin_update_order(
  p_order_id uuid,
  p_to_status text default null,
  p_reason text default null,
  p_tracking_code text default null,
  p_tracking_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order record;
  v_item record;
  v_to text := nullif(trim(coalesce(p_to_status, '')), '');
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_code text := nullif(upper(regexp_replace(coalesce(p_tracking_code, ''), '\s+', '', 'g')), '');
  v_url text := nullif(trim(coalesce(p_tracking_url, '')), '');
  v_allowed text[];
  v_tracking_ok boolean;
  v_description text;
  v_event_status text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_order from public.store_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  -- Papel lido do banco, nunca do cliente. Pedido de outra organização = não encontrado.
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_order.organization_id
      and m.user_id = v_uid
  ) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if not public.member_can(v_order.organization_id, 'store.orders.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_to is not null and v_to = v_order.status then
    v_to := null;
  end if;

  if v_to is null and v_code is null and v_url is null then
    raise exception 'order_nothing_to_update' using errcode = '22023';
  end if;

  if v_reason is not null and char_length(v_reason) not between 5 and 500 then
    raise exception 'order_reason_required' using errcode = '22023';
  end if;
  if v_code is not null and v_code !~ '^[A-Z0-9-]{4,40}$' then
    raise exception 'order_tracking_invalid' using errcode = '22023';
  end if;
  if v_url is not null and (v_url !~ '^https://\S+$' or char_length(v_url) > 500) then
    raise exception 'order_tracking_invalid' using errcode = '22023';
  end if;

  if v_to is not null then
    if v_to not in ('pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded') then
      raise exception 'order_status_unknown' using errcode = '22023';
    end if;
    if v_to in ('pending_payment', 'paid', 'refunded') then
      raise exception 'order_payment_managed_by_provider' using errcode = '22023';
    end if;
    if v_to = 'cancelled' and v_order.payment_status = 'approved' then
      raise exception 'order_cancel_after_payment' using errcode = '22023';
    end if;

    v_allowed := case
      when v_order.status = 'pending_payment' and v_order.payment_status <> 'approved' then array['cancelled']
      when v_order.status = 'paid' and v_order.has_physical_items then array['preparing', 'shipped']
      when v_order.status = 'paid' then array['delivered']
      when v_order.status = 'preparing' and v_order.has_physical_items then array['shipped']
      when v_order.status = 'shipped' and v_order.has_physical_items then array['delivered']
      else array[]::text[]
    end;
    if not (v_to = any(v_allowed)) then
      raise exception 'order_transition_invalid' using errcode = '22023';
    end if;
    if v_to = 'cancelled' and v_reason is null then
      raise exception 'order_reason_required' using errcode = '22023';
    end if;
  end if;

  if v_code is not null or v_url is not null then
    -- coalesce: com v_to nulo, "v_to = 'shipped'" seria null e o "not" deixaria passar.
    v_tracking_ok := coalesce(v_order.has_physical_items, false)
      and (v_order.status in ('paid', 'preparing', 'shipped') or coalesce(v_to = 'shipped', false));
    if not v_tracking_ok then
      raise exception 'order_tracking_not_allowed' using errcode = '22023';
    end if;
  end if;

  if v_to = 'shipped' and coalesce(v_code, v_order.tracking_code) is null and v_reason is null then
    raise exception 'order_shipping_proof_required' using errcode = '22023';
  end if;

  -- Cancelamento antes do pagamento: devolve o estoque reservado por store_create_order
  -- (mesma regra de store_confirm_payment no L1b: variação primeiro, senão produto).
  if v_to = 'cancelled' and v_order.payment_status not in ('cancelled', 'rejected', 'refunded') then
    for v_item in
      select oi.product_id, oi.variant_id, oi.quantity
      from public.store_order_items oi
      join public.products p on p.id = oi.product_id
      where oi.order_id = v_order.id
        and oi.fulfillment_mode = 'internal_physical'
        and p.track_inventory = true
      order by oi.product_id, oi.variant_id
    loop
      if v_item.variant_id is not null then
        update public.product_variants
        set stock_quantity = stock_quantity + v_item.quantity, updated_at = now()
        where id = v_item.variant_id;
      else
        update public.products
        set stock_quantity = stock_quantity + v_item.quantity, updated_at = now()
        where id = v_item.product_id;
      end if;
    end loop;
  end if;

  update public.store_orders
  set status = coalesce(v_to, status),
      payment_status = case when v_to = 'cancelled' and payment_status = 'pending' then 'cancelled' else payment_status end,
      shipping_status = case
        when v_to = 'cancelled' and has_physical_items then 'cancelled'
        when v_to = 'shipped' then 'posted'
        when v_to = 'delivered' and has_physical_items then 'delivered'
        else shipping_status
      end,
      tracking_code = coalesce(v_code, tracking_code),
      tracking_url = coalesce(v_url, tracking_url),
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  v_event_status := v_order.status;
  v_description := case v_to
    when 'preparing' then 'Pedido em separação.'
    when 'shipped' then 'Pedido enviado' || coalesce(' via ' || v_order.shipping_carrier, '')
      || coalesce('. Rastreio: ' || v_order.tracking_code, '') || '.'
    when 'delivered' then case when v_order.has_physical_items
      then 'Pedido entregue no endereço cadastrado.' else 'Acesso digital entregue.' end
    when 'cancelled' then 'Pedido cancelado pelo painel.'
    else 'Rastreio atualizado' || coalesce(': ' || v_order.tracking_code, '') || '.'
  end;
  if v_reason is not null then
    v_description := v_description || ' Motivo: ' || v_reason;
  end if;

  insert into public.store_shipment_events (
    organization_id, order_id, status, description, location, tracking_code, created_by
  ) values (
    v_order.organization_id, v_order.id, v_event_status, left(v_description, 1000),
    'Painel SMKON', v_order.tracking_code, v_uid
  );

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'status', v_order.status,
    'payment_status', v_order.payment_status,
    'shipping_status', v_order.shipping_status,
    'tracking_code', v_order.tracking_code,
    'tracking_url', v_order.tracking_url
  );
end;
$$;

revoke all on function public.store_admin_update_order(uuid, text, text, text, text) from public, anon;
grant execute on function public.store_admin_update_order(uuid, text, text, text, text) to authenticated;

-- Lista de pedidos do painel: quem tem store.orders.read (inclui Financeiro). Nome e e-mail do
-- cliente só com store.customers.read; telefone, endereço, tokens e Pix nunca saem por aqui.
create or replace function public.store_admin_list_orders(p_organization_id uuid, p_limit integer default 100)
returns table (
  id uuid,
  order_code text,
  status text,
  payment_status text,
  payment_method text,
  has_physical_items boolean,
  has_digital_items boolean,
  customer_name text,
  customer_email text,
  total_cents integer,
  currency text,
  tracking_code text,
  tracking_url text,
  shipping_carrier text,
  shipping_service_name text,
  shipping_status text,
  refund_due_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customers boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.member_can(p_organization_id, 'store.orders.read') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_customers := public.member_can(p_organization_id, 'store.customers.read');

  return query
    select
      o.id, o.order_code::text, o.status::text, o.payment_status::text, o.payment_method::text,
      o.has_physical_items, o.has_digital_items,
      case when v_customers then o.customer_name::text end,
      case when v_customers then o.customer_email::text end,
      o.total_cents::integer, o.currency::text, o.tracking_code::text, o.tracking_url::text,
      o.shipping_carrier::text, o.shipping_service_name::text, o.shipping_status::text,
      o.refund_due_at, o.created_at, o.updated_at
    from public.store_orders o
    where o.organization_id = p_organization_id
    order by o.created_at desc, o.id desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

revoke all on function public.store_admin_list_orders(uuid, integer) from public, anon;
grant execute on function public.store_admin_list_orders(uuid, integer) to authenticated;

-- Resumo: contagens para quem lê pedidos; receita só para quem tem store.revenue.read.
-- security definer (antes invoker): a leitura direta de store_orders agora exige
-- store.customers.read, e o Financeiro precisa das contagens e da receita.
create or replace function public.store_admin_order_summary(p_organization_id uuid)
returns table (
  total_orders bigint,
  pending_payment_orders bigint,
  approved_orders bigint,
  approved_revenue_cents bigint,
  cancelled_orders bigint,
  refunded_orders bigint,
  awaiting_dispatch_orders bigint,
  refund_due_orders bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.member_can(p_organization_id, 'store.orders.read') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
    select
      count(*),
      count(*) filter (where o.status = 'pending_payment'),
      count(*) filter (where o.payment_status = 'approved'),
      case when public.member_can(p_organization_id, 'store.revenue.read')
        then coalesce(sum(o.total_cents) filter (where o.payment_status = 'approved'), 0)::bigint
      end,
      count(*) filter (where o.status = 'cancelled'),
      count(*) filter (where o.status = 'refunded'),
      count(*) filter (where o.status in ('paid', 'preparing') and o.has_physical_items),
      count(*) filter (where o.refund_due_at is not null and o.payment_status <> 'refunded')
    from public.store_orders o
    where o.organization_id = p_organization_id;
end;
$$;

revoke all on function public.store_admin_order_summary(uuid) from public, anon;
grant execute on function public.store_admin_order_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Auditoria: credenciais (só metadados) e tabelas da loja que faltavam
-- ---------------------------------------------------------------------------
alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log
  add constraint audit_log_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'APPROVE', 'CREDENTIAL'));

create index if not exists audit_log_org_id_idx on public.audit_log (organization_id, id desc);
create index if not exists audit_log_org_table_id_idx on public.audit_log (organization_id, table_name, id desc);

-- Autor de escrita feita pelo servidor com service role (auth.uid() é nulo): o servidor diz
-- quem é a pessoa da sessão pelo cabeçalho x-smkon-actor (PostgREST expõe em request.headers)
-- ou, dentro de uma função, por smkon.audit_actor. Só vale quando quem chama é service_role:
-- sessão comum já tem auth.uid() e anon nunca escolhe o autor.
create or replace function public.audit_server_actor()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text;
  v_value text;
begin
  begin
    v_role := coalesce(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      nullif(current_setting('request.jwt.claim.role', true), '')
    );
  exception when others then
    v_role := null;
  end;
  if v_role is distinct from 'service_role' then
    return null;
  end if;

  v_value := nullif(current_setting('smkon.audit_actor', true), '');
  if v_value is null then
    begin
      v_value := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-smkon-actor';
    exception when others then
      v_value := null;
    end;
  end if;
  if v_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return v_value::uuid;
  end if;
  return null;
end;
$$;

revoke all on function public.audit_server_actor() from public, anon, authenticated;

-- Mesmo corpo de 20261118150000_p0_security_integrity.sql; só o autor ganha o fallback acima.
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_org text;
  v_record text;
begin
  v_org := coalesce(
    v_row ->> 'organization_id',
    case when tg_table_name = 'organizations' then v_row ->> 'id' end
  );
  v_record := coalesce(
    v_row ->> 'id',
    case when tg_table_name = 'organization_members'
      then (v_row ->> 'organization_id') || ':' || (v_row ->> 'user_id') end
  );

  insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (v_org::uuid, coalesce(auth.uid(), public.audit_server_actor()), tg_op, tg_table_name, v_record, v_old, v_new);

  return null;
end;
$$;

revoke all on function public.audit_row_change() from public, anon, authenticated;

-- Troca de credencial: registra quem, qual provedor, a operação e os NOMES dos campos que
-- mudaram. Nunca grava valor, hash nem cifra. Argumentos: provedor, depois os campos de
-- credencial (mudança só em outros campos — status, última sincronização — não é troca).
create or replace function public.audit_credential_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_fields text[] := array[]::text[];
  v_field text;
  v_actor uuid;
  v_record text;
  i integer;
begin
  for i in 1 .. coalesce(tg_nargs, 0) - 1 loop
    v_field := tg_argv[i];
    if tg_op <> 'UPDATE' or (v_old -> v_field) is distinct from (v_new -> v_field) then
      v_fields := v_fields || v_field;
    end if;
  end loop;

  if tg_op = 'UPDATE' and cardinality(v_fields) = 0 then
    return null;
  end if;

  v_actor := coalesce(auth.uid(), public.audit_server_actor(), nullif(v_row ->> 'updated_by', '')::uuid);
  v_record := coalesce(v_row ->> 'id', v_row ->> 'connection_id', v_row ->> 'organization_id');

  insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (
    (v_row ->> 'organization_id')::uuid,
    v_actor,
    'CREDENTIAL',
    tg_table_name,
    v_record,
    null,
    jsonb_build_object(
      'provider', tg_argv[0],
      'operation', case tg_op when 'INSERT' then 'connected' when 'DELETE' then 'removed' else 'rotated' end,
      'fields', to_jsonb(v_fields)
    )
  );
  return null;
end;
$$;

revoke all on function public.audit_credential_change() from public, anon, authenticated;

drop trigger if exists audit_metricool_credentials on public.metricool_credentials;
create trigger audit_metricool_credentials
after insert or update or delete on public.metricool_credentials
for each row execute function public.audit_credential_change('metricool', 'blog_id', 'user_token_hash', 'encrypted_token');

drop trigger if exists audit_store_integration_secrets on public.store_integration_secrets;
create trigger audit_store_integration_secrets
after insert or update or delete on public.store_integration_secrets
for each row execute function public.audit_credential_change('store_provider', 'provider', 'sandbox', 'encrypted_config');

-- Mercado Livre: só conectar/desconectar. A renovação automática do token (a cada poucas
-- horas, sem pessoa) não é troca de credencial e encheria a trilha.
drop trigger if exists audit_mercado_livre_credentials on public.mercado_livre_credentials;
create trigger audit_mercado_livre_credentials
after insert or delete on public.mercado_livre_credentials
for each row execute function public.audit_credential_change('mercado_livre');

drop trigger if exists audit_store_coupons on public.store_coupons;
create trigger audit_store_coupons after insert or update or delete on public.store_coupons
for each row execute function public.audit_row_change();
drop trigger if exists audit_store_settings on public.store_settings;
create trigger audit_store_settings after insert or update or delete on public.store_settings
for each row execute function public.audit_row_change();
drop trigger if exists audit_product_variants on public.product_variants;
create trigger audit_product_variants after insert or update or delete on public.product_variants
for each row execute function public.audit_row_change();

-- Leitura direta da trilha: completa com audit.read; financeiro só as tabelas financeiras.
drop policy if exists "owners and admins read audit log" on public.audit_log;
create policy "panel reads audit log"
on public.audit_log for select to authenticated
using (
  (select public.member_can(organization_id, 'audit.read'))
  or (
    table_name in ('sales_orders', 'sales_order_adjustments', 'affiliate_conversions', 'financial_ledger_entries', 'store_orders')
    and (select public.member_can(organization_id, 'audit.read_finance'))
  )
);

-- Redação de campos sensíveis (dados pessoais e segredos) na consulta. Mesmo padrão de
-- AUDIT_SENSITIVE_KEY_PATTERN em src/lib/admin/audit.ts (o teste confere o texto). content_hash
-- fica visível: é a prova da versão aprovada (regra 3), não segredo.
create or replace function public.audit_redact(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_data is null or jsonb_typeof(p_data) <> 'object' then p_data
    else coalesce((
      select jsonb_object_agg(
        e.key,
        case
          when e.key <> 'content_hash' and e.key ~* '(email|phone|cpf|cnpj|document|address|token|secret|password|hash|encrypt|cipher|_key$|^key$|postal|^ip$|ip_address|customer_name|full_name|birth)' then to_jsonb('[oculto]'::text)
          when jsonb_typeof(e.value) = 'object' then public.audit_redact(e.value)
          else e.value
        end
      )
      from jsonb_each(p_data) e
    ), '{}'::jsonb)
  end;
$$;

revoke all on function public.audit_redact(jsonb) from public, anon, authenticated;

-- Consulta da trilha para a tela de Auditoria. Filtros opcionais; paginação por id
-- (p_before_id = último id da página anterior). Quem só tem audit.read_finance vê as
-- tabelas financeiras e o papel do autor, não o e-mail.
create or replace function public.admin_list_audit(
  p_organization_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_kind text default null,
  p_table text default null,
  p_actor_id uuid default null,
  p_record_id text default null,
  p_before_id bigint default null,
  p_limit integer default 50
)
returns table (
  id bigint,
  occurred_at timestamptz,
  action text,
  table_name text,
  record_id text,
  actor_id uuid,
  actor_email text,
  actor_role text,
  old_data jsonb,
  new_data jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_full boolean;
  v_finance boolean;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 101);
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  v_full := public.member_can(p_organization_id, 'audit.read');
  v_finance := public.member_can(p_organization_id, 'audit.read_finance');
  if not v_full and not v_finance then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_kind is not null and p_kind not in ('create', 'update', 'delete', 'status', 'credential', 'approve') then
    raise exception 'audit_filter_invalid' using errcode = '22023';
  end if;
  if p_table is not null and p_table !~ '^[a-z_]{1,63}$' then
    raise exception 'audit_filter_invalid' using errcode = '22023';
  end if;
  if p_record_id is not null and char_length(p_record_id) > 200 then
    raise exception 'audit_filter_invalid' using errcode = '22023';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'audit_filter_invalid' using errcode = '22023';
  end if;

  return query
    select
      a.id,
      a.occurred_at,
      a.action,
      a.table_name,
      a.record_id,
      a.actor_id,
      case when v_full then lower(u.email)::text end,
      m.role,
      public.audit_redact(a.old_data),
      public.audit_redact(a.new_data)
    from public.audit_log a
    left join auth.users u on u.id = a.actor_id
    left join public.organization_members m
      on m.organization_id = a.organization_id and m.user_id = a.actor_id
    where a.organization_id = p_organization_id
      and (v_full or a.table_name in ('sales_orders', 'sales_order_adjustments', 'affiliate_conversions', 'financial_ledger_entries', 'store_orders'))
      and (p_before_id is null or a.id < p_before_id)
      and (p_from is null or a.occurred_at >= p_from)
      and (p_to is null or a.occurred_at < p_to)
      and (p_table is null or a.table_name = p_table)
      and (p_actor_id is null or a.actor_id = p_actor_id)
      and (p_record_id is null or a.record_id = p_record_id)
      and (
        p_kind is null
        or (p_kind = 'create' and a.action = 'INSERT')
        or (p_kind = 'delete' and a.action = 'DELETE')
        or (p_kind = 'approve' and a.action = 'APPROVE')
        or (p_kind = 'credential' and a.action = 'CREDENTIAL')
        or (p_kind = 'status' and a.action = 'UPDATE'
            and (a.old_data ->> 'status') is distinct from (a.new_data ->> 'status'))
        or (p_kind = 'update' and a.action = 'UPDATE'
            and (a.old_data ->> 'status') is not distinct from (a.new_data ->> 'status'))
      )
    order by a.id desc
    limit v_limit;
end;
$$;

revoke all on function public.admin_list_audit(uuid, timestamptz, timestamptz, text, text, uuid, text, bigint, integer) from public, anon;
grant execute on function public.admin_list_audit(uuid, timestamptz, timestamptz, text, text, uuid, text, bigint, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Credencial do Metricool com autor
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_metricool_credentials(
  p_organization_id uuid,
  p_actor_id uuid,
  p_blog_id text,
  p_user_token_hash text,
  p_encrypted_token jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null or not public.user_can(p_organization_id, p_actor_id, 'integrations.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Lido pelo gatilho audit_credential_change (vale só nesta transação).
  perform set_config('smkon.audit_actor', p_actor_id::text, true);
  perform public.metricool_set_credentials(p_organization_id, p_blog_id, p_user_token_hash, p_encrypted_token);
  perform set_config('smkon.audit_actor', '', true);
end;
$$;

revoke all on function public.admin_set_metricool_credentials(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_set_metricool_credentials(uuid, uuid, text, text, jsonb) to service_role;

commit;

-- SMKON Painel · Marco A0.1 — mudança de status de pedido pelo painel com regra e trilha.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- Antes: o painel gravava qualquer string em store_orders.status com service role
-- ("payment_confirmed", "awaiting_payment" nem existem no check), sem tocar em payment_status,
-- sem devolver estoque no cancelamento e sem organization_id no evento de rastreio
-- (store_shipment_events.organization_id é not null → o insert falhava em silêncio).
--
-- Agora:
--   1. store_admin_update_order: única porta do painel para status/rastreio. Confere papel
--      (owner/admin da organização do pedido, via auth.uid()), valida a transição com as mesmas
--      regras de src/lib/admin/order-status.ts, devolve estoque no cancelamento (variação ou
--      produto) e grava o evento com organization_id, created_by e o motivo.
--      Pagamento e reembolso continuam exclusivos de store_confirm_payment (provedor).
--   2. store_admin_order_summary: contagens e receita APROVADA (payment_status = 'approved')
--      sobre todos os pedidos da organização, não só os 100 mais recentes.
--   3. authenticated perde UPDATE direto em store_orders: nenhum código do app escreve com a
--      sessão do usuário (checkout e webhook usam service role), e o UPDATE direto permitia a
--      um admin trocar payment_status/total pela API REST. A trilha (audit_store_orders) segue.

begin;

-- ---------------------------------------------------------------------------
-- 1. Mudança de status/rastreio pelo painel
-- ---------------------------------------------------------------------------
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
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_order.organization_id
      and m.user_id = v_uid
      and m.role in ('owner', 'admin')
  ) then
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

-- ---------------------------------------------------------------------------
-- 2. Resumo de pedidos para o painel (RLS do chamador decide o que entra)
-- ---------------------------------------------------------------------------
create or replace function public.store_admin_order_summary(p_organization_id uuid)
returns table (
  total_orders bigint,
  pending_payment_orders bigint,
  approved_orders bigint,
  approved_revenue_cents bigint,
  cancelled_orders bigint,
  refunded_orders bigint,
  awaiting_dispatch_orders bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*),
    count(*) filter (where o.status = 'pending_payment'),
    count(*) filter (where o.payment_status = 'approved'),
    coalesce(sum(o.total_cents) filter (where o.payment_status = 'approved'), 0)::bigint,
    count(*) filter (where o.status = 'cancelled'),
    count(*) filter (where o.status = 'refunded'),
    count(*) filter (where o.status in ('paid', 'preparing') and o.has_physical_items)
  from public.store_orders o
  where o.organization_id = p_organization_id;
$$;

revoke all on function public.store_admin_order_summary(uuid) from public, anon;
grant execute on function public.store_admin_order_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Sem UPDATE direto da sessão em store_orders
-- ---------------------------------------------------------------------------
drop policy if exists "owners admins update store orders" on public.store_orders;
revoke update on public.store_orders from authenticated;

commit;

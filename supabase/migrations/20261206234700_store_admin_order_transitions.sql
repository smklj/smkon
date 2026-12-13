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
--   4. store_confirm_payment: aprovação de pedido já fechado (cancelado/reembolsado) não aprova;
--      grava refund_due_at ("estornar no provedor"), sem entrega, sem razão e sem estoque.

begin;

-- Pedido fechado que recebeu pagamento depois (seção 4).
alter table public.store_orders add column if not exists refund_due_at timestamptz;
comment on column public.store_orders.refund_due_at is
  'Quando o provedor aprovou pagamento de pedido já fechado (cancelado/reembolsado). Estornar no provedor; o pedido não é aprovado.';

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
  awaiting_dispatch_orders bigint,
  refund_due_orders bigint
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
    count(*) filter (where o.status in ('paid', 'preparing') and o.has_physical_items),
    count(*) filter (where o.refund_due_at is not null and o.payment_status <> 'refunded')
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

-- ---------------------------------------------------------------------------
-- 4. Pagamento aprovado depois do cancelamento: a estornar, nunca aprovado
-- ---------------------------------------------------------------------------
-- Revisão do Integrador (#156): o painel cancela um Pix pendente e devolve o estoque, mas a
-- cobrança continua aberta no provedor. Se o cliente paga depois, a versão do L1b aprovava o
-- pedido cancelado (approved + cancelled), lançava receita no razão, gerava entrega digital e a
-- loja vendia acima do estoque. Agora a aprovação de pedido fechado vira "a estornar".
-- Esta é a versão vigente de store_confirm_payment: mudança futura parte daqui, não do L1b.
-- (coluna refund_due_at criada no início desta migration, antes do resumo que a lê)

create or replace function public.store_confirm_payment(
  p_order_id uuid,
  p_provider text,
  p_external_payment_id text,
  p_payment_status text,
  p_payment_method text default null,
  p_amount_cents integer default null,
  p_fee_cents integer default 0,
  p_payload_hash text default null,
  p_delivery_tokens jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_prev_payment_status text;
  v_conn_id uuid;
  v_sales_order_id uuid;
  v_item record;
  v_tok jsonb;
  v_hash text := coalesce(p_payload_hash, encode(sha256(convert_to(p_provider || ':' || p_external_payment_id || ':' || p_payment_status, 'UTF8')), 'hex'));
  v_order_status_mapped text;
begin
  if p_payment_status not in ('pending', 'approved', 'rejected', 'refunded', 'cancelled') then
    raise exception 'invalid_payment_status' using errcode = '22023';
  end if;

  select * into v_order from public.store_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  v_prev_payment_status := v_order.payment_status;

  -- Registro idempotente da transação de pagamento
  insert into public.store_payments (
    organization_id, order_id, provider, external_payment_id, payment_method,
    status, amount_cents, fee_cents, currency, payload_hash, occurred_at
  ) values (
    v_order.organization_id, v_order.id, p_provider, p_external_payment_id, p_payment_method,
    p_payment_status, coalesce(p_amount_cents, v_order.total_cents), greatest(coalesce(p_fee_cents, 0), 0),
    v_order.currency, v_hash, now()
  )
  on conflict (provider, external_payment_id)
  do update set
    status = excluded.status,
    payment_method = coalesce(excluded.payment_method, public.store_payments.payment_method),
    fee_cents = greatest(excluded.fee_cents, public.store_payments.fee_cents),
    payload_hash = excluded.payload_hash,
    occurred_at = now();

  -- A0.1: pagamento aprovado depois que o pedido foi fechado (cancelado pelo painel ou pelo
  -- provedor, ou reembolsado). O estoque já voltou para venda, então NÃO aprova: o pedido segue
  -- fechado, o pagamento fica registrado acima como fato (store_payments = 'approved') e o pedido
  -- ganha refund_due_at ("a estornar no provedor"). Sem entrega digital, sem sales_orders, sem
  -- lançamento no razão e sem mexer no estoque. Confirmação repetida não duplica o evento.
  if p_payment_status = 'approved' and v_order.status in ('cancelled', 'refunded') then
    update public.store_orders
    set refund_due_at = coalesce(refund_due_at, now()),
        external_payment_id = coalesce(external_payment_id, p_external_payment_id),
        updated_at = now()
    where id = v_order.id;

    if v_order.refund_due_at is null then
      insert into public.store_shipment_events (
        organization_id, order_id, status, description, location
      ) values (
        v_order.organization_id, v_order.id, 'refund_due',
        left('Pagamento aprovado depois do pedido fechado. Estornar no provedor (' || p_provider
          || ', pagamento ' || p_external_payment_id || '). Sem entrega, sem estoque e sem receita.', 1000),
        'Sistema SMKON'
      );
    end if;

    return jsonb_build_object(
      'ok', true,
      'idempotent', v_order.refund_due_at is not null,
      'refund_due', true,
      'order_id', v_order.id,
      'order_status', v_order.status,
      'payment_status', p_payment_status
    );
  end if;

  -- Se já estava aprovado e chega confirmação duplicada, não regride nem gera estoque/ledger duplo
  if v_prev_payment_status = 'approved' and p_payment_status in ('pending', 'approved') then
    return jsonb_build_object('ok', true, 'idempotent', true, 'payment_status', v_prev_payment_status);
  end if;

  if p_payment_status = 'approved' then
    update public.store_orders
    set payment_status = 'approved',
        status = case when status = 'pending_payment' then 'paid' else status end,
        shipping_status = case when has_physical_items and shipping_status = 'awaiting_payment' then 'pending_dispatch' else shipping_status end,
        payment_provider = p_provider,
        payment_method = coalesce(p_payment_method, payment_method),
        external_payment_id = p_external_payment_id,
        updated_at = now()
    where id = v_order.id;

    -- Gera tokens de entrega digital apenas após aprovação confirmada
    if v_order.has_digital_items and jsonb_typeof(p_delivery_tokens) = 'array' then
      for v_tok in select value from jsonb_array_elements(p_delivery_tokens)
      loop
        insert into public.store_digital_deliveries (
          organization_id, order_id, order_item_id, product_id,
          delivery_token_hash, delivery_token_hint, max_downloads
        )
        select
          v_order.organization_id,
          v_order.id,
          oi.id,
          oi.product_id,
          v_tok->>'token_hash',
          v_tok->>'token_hint',
          10
        from public.store_order_items oi
        where oi.id = (v_tok->>'order_item_id')::uuid
          and oi.order_id = v_order.id
          and oi.fulfillment_mode = 'internal_digital'
        on conflict (order_item_id) do nothing;
      end loop;
    end if;

    -- Garante conexão canônica smkon_store para sincronizar financeiro/ledger sem PII
    insert into public.source_connections (
      organization_id, domain, provider, external_account_id, display_name, status
    ) values (
      v_order.organization_id, 'owned_sales', 'smkon_store', 'smkon-loja-virtual', 'SMKON Loja Virtual', 'connected'
    )
    on conflict (organization_id, provider, external_account_id)
    do update set status = 'connected', last_synced_at = now(), updated_at = now()
    returning id into v_conn_id;

    v_order_status_mapped := case when v_order.has_physical_items then 'paid' else 'fulfilled' end;

    insert into public.sales_orders (
      organization_id, connection_id, domain, provider, external_order_id,
      order_status, currency, gross_amount, discount_amount, fee_amount, shipping_amount, refund_amount,
      occurred_at, settled_at
    ) values (
      v_order.organization_id, v_conn_id, 'owned_sales', 'smkon_store', v_order.order_code,
      v_order_status_mapped, v_order.currency,
      (v_order.subtotal_cents::numeric / 100.0),
      (v_order.discount_cents::numeric / 100.0),
      (coalesce(p_fee_cents, 0)::numeric / 100.0),
      (v_order.shipping_cents::numeric / 100.0),
      0,
      v_order.created_at,
      now()
    )
    on conflict (organization_id, provider, external_order_id)
    do update set
      order_status = excluded.order_status,
      fee_amount = excluded.fee_amount,
      settled_at = coalesce(public.sales_orders.settled_at, now())
    returning id into v_sales_order_id;

    update public.store_orders set sales_order_id = v_sales_order_id where id = v_order.id;

    insert into public.financial_ledger_entries (
      organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
    ) values (
      v_order.organization_id, 'owned_sales', 'sales_gross', 'sales_orders', v_sales_order_id,
      v_order.currency, (v_order.total_cents::numeric / 100.0), now()
    ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;

    if coalesce(p_fee_cents, 0) > 0 then
      insert into public.financial_ledger_entries (
        organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
      ) values (
        v_order.organization_id, 'owned_sales', 'sales_fee', 'sales_orders', v_sales_order_id,
        v_order.currency, -(p_fee_cents::numeric / 100.0), now()
      ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;
    end if;

  elsif p_payment_status in ('cancelled', 'rejected', 'refunded') then
    -- Restaura estoque se ainda não tinha sido cancelado/reembolsado
    if v_prev_payment_status not in ('cancelled', 'rejected', 'refunded') then
      -- L1b: item com variação devolve o estoque à variação (o total do produto é recalculado
      -- pelo gatilho product_variants_sync_stock); item sem variação, ao produto, como antes.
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
    set payment_status = p_payment_status,
        status = case when p_payment_status = 'refunded' then 'refunded' else 'cancelled' end,
        shipping_status = case when has_physical_items then 'cancelled' else shipping_status end,
        external_payment_id = coalesce(external_payment_id, p_external_payment_id),
        updated_at = now()
    where id = v_order.id;

    if v_order.sales_order_id is not null and p_payment_status = 'refunded' then
      update public.sales_orders
      set order_status = 'refunded', refund_amount = (v_order.total_cents::numeric / 100.0)
      where id = v_order.sales_order_id;

      insert into public.financial_ledger_entries (
        organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
      ) values (
        v_order.organization_id, 'owned_sales', 'sales_refund', 'sales_orders', v_order.sales_order_id,
        v_order.currency, -(v_order.total_cents::numeric / 100.0), now()
      ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'order_id', v_order.id,
    'payment_status', p_payment_status
  );
end;
$$;

revoke all on function public.store_confirm_payment(uuid, text, text, text, text, integer, integer, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.store_confirm_payment(uuid, text, text, text, text, integer, integer, text, jsonb)
  to service_role;

commit;

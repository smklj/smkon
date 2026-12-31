-- ==========================================================================
-- SMKON — Auditoria Completa de Banco de Dados (V4) — 31/12/2026
-- Correções de integridade crítica, segurança, auditoria e performance:
--   1. P0 CRÍTICO: adiciona coluna `paid_at` em `public.store_orders`
--      (exigida por `store_confirm_payment` e pelo painel/repositório).
--   2. P0: expande escopos aceitos por `public.rate_limit_consume_store` para
--      cobrir todos os 18 escopos de `src/lib/security/store-rate-limit.ts`.
--   3. P1: adiciona verificação de permissão/tenant em `support_bootstrap_defaults`.
--   4. P1: devolve `store_coupons.used_count` ao cancelar pedido não pago
--      em `store_confirm_payment` e `store_admin_update_order`.
--   5. P1: corrige `store_order_audit()` para registrar `audit_server_actor()`.
--   6. P2: remove triggers duplicados (`support_incidents_audit`,
--      `support_ticket_events_immutable`) e adiciona auditoria em
--      `store_return_requests`, `store_product_questions`, `store_license_keys`.
--   7. P2: revoga EXECUTE de `public`/`anon` em 5 funções internas/triggers.
--   8. P2: elimina os 10 avisos `multiple_permissive_policies` em `support_*`.
--   9. P2: cria índices de cobertura para as 67 FKs sem índice em `public`.
-- ==========================================================================

-- --------------------------------------------------------------------------
-- 1. P0: Coluna `paid_at` em `public.store_orders`
-- --------------------------------------------------------------------------
alter table public.store_orders
  add column if not exists paid_at timestamptz;

update public.store_orders
set paid_at = coalesce(updated_at, created_at)
where payment_status = 'approved'
  and paid_at is null;

create index if not exists store_orders_org_paid_at_idx
  on public.store_orders (organization_id, paid_at desc)
  where paid_at is not null;

-- --------------------------------------------------------------------------
-- 2. P0: Todos os 18 escopos em `public.rate_limit_consume_store`
-- --------------------------------------------------------------------------
create or replace function public.rate_limit_consume_store(
  p_scope text,
  p_subject text,
  p_limit integer default 15,
  p_window integer default 300
)
returns table(allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_scope not in (
    'store_checkout',
    'store_order_verify',
    'store_support_ticket',
    'store_support_chat',
    'store_shipping_calc',
    'store_coupon_validate',
    'store_back_in_stock',
    'store_newsletter',
    'store_abandoned_cart',
    'store_product_question',
    'store_return_request',
    'store_customer_otp',
    'store_customer_orders_verify',
    'admin_integration_test',
    'admin_metricool_save',
    'admin_product_upload',
    'admin_audience_export',
    'admin_external_execute'
  ) then
    raise exception 'invalid_rate_limit_scope' using errcode = 'P0001';
  end if;
  if coalesce(p_subject, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_rate_limit_subject' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'invalid_rate_limit_value' using errcode = 'P0001';
  end if;
  if p_window is null or p_window < 10 or p_window > 86400 then
    raise exception 'invalid_rate_limit_window' using errcode = 'P0001';
  end if;

  return query select * from public.rate_limit_hit(p_scope, p_subject, p_limit, p_window);
end;
$$;

revoke all on function public.rate_limit_consume_store(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.rate_limit_consume_store(text, text, integer, integer)
  to service_role;

-- --------------------------------------------------------------------------
-- 3. P1: Verificação de permissão/tenant em `support_bootstrap_defaults`
-- --------------------------------------------------------------------------
create or replace function public.support_bootstrap_defaults(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_geral_id uuid;
  v_pedidos_id uuid;
  v_tecnico_id uuid;
begin
  if p_organization_id is null then
    return;
  end if;

  if auth.uid() is not null and not (
    public.member_can(p_organization_id, 'support.manage')
    or public.member_can(p_organization_id, 'support.tickets.read')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.support_settings (organization_id)
  values (p_organization_id)
  on conflict (organization_id) do nothing;

  insert into public.support_queues (organization_id, slug, name, description, is_default)
  values
    (p_organization_id, 'geral', 'Atendimento Geral', 'Fila padrão de triagem e dúvidas gerais.', true),
    (p_organization_id, 'pedidos-logistica', 'Pedidos & Logística', 'Pedidos, entregas, trocas, devoluções e pagamentos.', false),
    (p_organization_id, 'suporte-tecnico', 'Suporte Técnico', 'Problemas técnicos no site, cadastro, login e produtos digitais.', false)
  on conflict (organization_id, slug) do nothing;

  select id into v_geral_id from public.support_queues where organization_id = p_organization_id and slug = 'geral';
  select id into v_pedidos_id from public.support_queues where organization_id = p_organization_id and slug = 'pedidos-logistica';
  select id into v_tecnico_id from public.support_queues where organization_id = p_organization_id and slug = 'suporte-tecnico';

  insert into public.support_categories (
    organization_id, slug, name, description, default_queue_id, default_priority,
    first_response_sla_minutes, resolution_sla_minutes, requires_order_code, sort_order
  ) values
    (p_organization_id, 'tecnico', 'Problemas técnicos no site', 'Erros de carregamento, carrinho, checkout ou acesso digital.', v_tecnico_id, 'high', 240, 1080, false, 1),
    (p_organization_id, 'pedidos', 'Pedidos', 'Acompanhamento, alterações ou dúvidas sobre pedidos realizados.', v_pedidos_id, 'normal', 540, 1620, true, 2),
    (p_organization_id, 'pagamentos', 'Pagamentos', 'PIX, cartão de crédito, estornos e confirmação de pagamento.', v_pedidos_id, 'high', 240, 1080, true, 3),
    (p_organization_id, 'entregas', 'Entregas', 'Prazo de envio, código de rastreio e transportadoras.', v_pedidos_id, 'normal', 540, 1620, true, 4),
    (p_organization_id, 'cadastro-login', 'Cadastro e login', 'Dificuldades para acessar sua conta ou validar e-mail.', v_tecnico_id, 'normal', 360, 1080, false, 5),
    (p_organization_id, 'produtos', 'Dúvidas sobre produtos', 'Especificações, compatibilidade e infoprodutos.', v_geral_id, 'normal', 540, 1620, false, 6),
    (p_organization_id, 'trocas-devolucoes', 'Trocas e devoluções', 'Solicitações de troca, garantia ou direito de arrependimento.', v_pedidos_id, 'high', 360, 1620, true, 7),
    (p_organization_id, 'outros', 'Outros', 'Demais solicitações e assuntos gerais.', v_geral_id, 'low', 540, 2160, false, 8)
  on conflict (organization_id, slug) do nothing;
end;
$$;

-- --------------------------------------------------------------------------
-- 4. P1: Devolver `store_coupons.used_count` ao cancelar pedido não pago
--    em `store_confirm_payment` e `store_admin_update_order`
-- --------------------------------------------------------------------------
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
  v_effective_method text;
begin
  if p_payment_status not in ('pending', 'approved', 'rejected', 'refunded', 'cancelled') then
    raise exception 'invalid_payment_status' using errcode = '22023';
  end if;

  select * into v_order from public.store_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  v_prev_payment_status := v_order.payment_status;
  v_effective_method := coalesce(p_payment_method, v_order.payment_method, 'pix');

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
        v_order.organization_id,
        v_order.id,
        'refund_due',
        left('Pagamento aprovado depois do pedido fechado. Estornar no provedor (' || p_provider
          || ', pagamento ' || p_external_payment_id || '). Sem entrega, sem estoque e sem receita.', 1000),
        'Sistema SMKON'
      );
    end if;

    return jsonb_build_object(
      'ok', true,
      'idempotent', v_order.refund_due_at is not null,
      'refund_due', true,
      'conflict', 'payment_on_cancelled_order',
      'order_id', v_order.id,
      'order_status', v_order.status,
      'payment_status', p_payment_status
    );
  end if;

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
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = v_order.id;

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

  elsif p_payment_status = 'rejected'
        and v_order.status = 'pending_payment'
        and v_effective_method in ('credit_card', 'checkout_pro') then
    update public.store_orders
    set payment_status = 'rejected',
        external_payment_id = coalesce(p_external_payment_id, external_payment_id),
        updated_at = now()
    where id = v_order.id;

  elsif p_payment_status in ('cancelled', 'rejected', 'refunded') then
    if v_prev_payment_status not in ('cancelled', 'refunded')
       and v_order.status not in ('cancelled', 'refunded') then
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

      -- Devolve cota de cupom quando o pedido é cancelado antes do pagamento (ex.: PIX expirado).
      if p_payment_status <> 'refunded'
         and v_prev_payment_status <> 'approved'
         and v_order.coupon_code is not null then
        update public.store_coupons
        set used_count = greatest(used_count - 1, 0), updated_at = now()
        where organization_id = v_order.organization_id
          and code = v_order.coupon_code;
      end if;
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
    v_tracking_ok := coalesce(v_order.has_physical_items, false)
      and (v_order.status in ('paid', 'preparing', 'shipped') or coalesce(v_to = 'shipped', false));
    if not v_tracking_ok then
      raise exception 'order_tracking_not_allowed' using errcode = '22023';
    end if;
  end if;

  if v_to = 'shipped' and coalesce(v_code, v_order.tracking_code) is null and v_reason is null then
    raise exception 'order_shipping_proof_required' using errcode = '22023';
  end if;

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

    if v_order.coupon_code is not null then
      update public.store_coupons
      set used_count = greatest(used_count - 1, 0), updated_at = now()
      where organization_id = v_order.organization_id
        and code = v_order.coupon_code;
    end if;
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

-- --------------------------------------------------------------------------
-- 5. P1: `store_order_audit()` registrando `audit_server_actor()`
-- --------------------------------------------------------------------------
create or replace function public.store_order_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(auth.uid(), public.audit_server_actor());
begin
  insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (
    new.organization_id,
    v_actor,
    tg_op,
    'store_orders',
    new.id::text,
    case when tg_op = 'UPDATE' then jsonb_build_object(
      'status', old.status,
      'payment_status', old.payment_status,
      'shipping_status', old.shipping_status,
      'tracking_code', old.tracking_code,
      'invoice_number', old.invoice_number,
      'melhor_envio_order_id', old.melhor_envio_order_id
    ) end,
    jsonb_build_object(
      'order_code', new.order_code,
      'status', new.status,
      'payment_status', new.payment_status,
      'shipping_status', new.shipping_status,
      'total_cents', new.total_cents,
      'tracking_code', new.tracking_code,
      'invoice_number', new.invoice_number,
      'melhor_envio_order_id', new.melhor_envio_order_id
    )
  );
  return null;
end;
$$;

-- --------------------------------------------------------------------------
-- 6. P2: Remover triggers duplicados e auditar tabelas administrativas V3
-- --------------------------------------------------------------------------
drop trigger if exists support_incidents_audit on public.support_incidents;
drop trigger if exists support_ticket_events_immutable on public.support_ticket_events;

drop trigger if exists audit_store_return_requests on public.store_return_requests;
create trigger audit_store_return_requests
  after insert or update or delete on public.store_return_requests
  for each row execute function public.audit_row_change();

drop trigger if exists audit_store_product_questions on public.store_product_questions;
create trigger audit_store_product_questions
  after insert or update or delete on public.store_product_questions
  for each row execute function public.audit_row_change();

drop trigger if exists audit_store_license_keys on public.store_license_keys;
create trigger audit_store_license_keys
  after insert or update or delete on public.store_license_keys
  for each row execute function public.audit_row_change();

-- --------------------------------------------------------------------------
-- 7. P2: Revogar EXECUTE de `public`/`anon` em funções internas e triggers
-- --------------------------------------------------------------------------
revoke all on function public.external_action_hash(text, jsonb) from public, anon;
revoke all on function public.product_reviews_moderation() from public, anon, authenticated;
revoke all on function public.product_variants_validate() from public, anon, authenticated;
revoke all on function public.products_lock_variant_axes() from public, anon, authenticated;
revoke all on function public.store_funnel_reject_update() from public, anon, authenticated;

-- --------------------------------------------------------------------------
-- 8. P2: Eliminar os 10 avisos `multiple_permissive_policies` em `support_*`
--        (troca FOR ALL por INSERT/UPDATE/DELETE para não sobrepor FOR SELECT)
-- --------------------------------------------------------------------------
drop policy if exists "support managers write agents" on public.support_agents;
create policy "support managers insert agents" on public.support_agents
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update agents" on public.support_agents
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete agents" on public.support_agents
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write articles" on public.support_articles;
create policy "support managers insert articles" on public.support_articles
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update articles" on public.support_articles
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete articles" on public.support_articles
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write categories" on public.support_categories;
create policy "support managers insert categories" on public.support_categories
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update categories" on public.support_categories
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete categories" on public.support_categories
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write channel events" on public.support_channel_events;
create policy "support managers insert channel events" on public.support_channel_events
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update channel events" on public.support_channel_events
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete channel events" on public.support_channel_events
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write incidents" on public.support_incidents;
create policy "support managers insert incidents" on public.support_incidents
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update incidents" on public.support_incidents
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete incidents" on public.support_incidents
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support writers manage notifications" on public.support_notifications;
create policy "support writers insert notifications" on public.support_notifications
  for insert to authenticated with check (public.member_can(organization_id, 'support.tickets.write'));
create policy "support writers update notifications" on public.support_notifications
  for update to authenticated
  using (public.member_can(organization_id, 'support.tickets.write'))
  with check (public.member_can(organization_id, 'support.tickets.write'));
create policy "support writers delete notifications" on public.support_notifications
  for delete to authenticated using (public.member_can(organization_id, 'support.tickets.write'));

drop policy if exists "support managers write queues" on public.support_queues;
create policy "support managers insert queues" on public.support_queues
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update queues" on public.support_queues
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete queues" on public.support_queues
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write settings" on public.support_settings;
create policy "support managers insert settings" on public.support_settings
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update settings" on public.support_settings
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete settings" on public.support_settings
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write sla rules" on public.support_sla_rules;
create policy "support managers insert sla rules" on public.support_sla_rules
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update sla rules" on public.support_sla_rules
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete sla rules" on public.support_sla_rules
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

drop policy if exists "support managers write templates" on public.support_templates;
create policy "support managers insert templates" on public.support_templates
  for insert to authenticated with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers update templates" on public.support_templates
  for update to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));
create policy "support managers delete templates" on public.support_templates
  for delete to authenticated using (public.member_can(organization_id, 'support.manage'));

-- --------------------------------------------------------------------------
-- 9. P2: Índices de cobertura para todas as 67 FKs sem índice em `public`
-- --------------------------------------------------------------------------
create index if not exists consent_events_contact_org_fk_idx on public.consent_events (contact_id, organization_id);
create index if not exists dsr_contact_org_fk_idx on public.data_subject_requests (contact_id, organization_id);
create index if not exists external_action_requests_decided_by_fk_idx on public.external_action_requests (decided_by);
create index if not exists external_action_requests_requested_by_fk_idx on public.external_action_requests (requested_by);
create index if not exists hotmart_credentials_conn_org_domain_fk_idx on public.hotmart_credentials (connection_id, organization_id, domain);
create index if not exists media_licenses_asset_org_fk_idx on public.media_licenses (media_asset_id, organization_id);
create index if not exists product_evidence_product_org_fk_idx on public.product_evidence (product_id, organization_id);

create index if not exists store_abandoned_carts_recovered_order_fk_idx on public.store_abandoned_carts (recovered_order_id);
create index if not exists store_back_in_stock_alerts_product_fk_idx on public.store_back_in_stock_alerts (product_id);
create index if not exists store_back_in_stock_alerts_variant_fk_idx on public.store_back_in_stock_alerts (variant_id);
create index if not exists store_coupons_created_by_fk_idx on public.store_coupons (created_by);
create index if not exists store_integration_secrets_updated_by_fk_idx on public.store_integration_secrets (updated_by);
create index if not exists store_license_keys_order_fk_idx on public.store_license_keys (order_id);
create index if not exists store_license_keys_order_item_fk_idx on public.store_license_keys (order_item_id);
create index if not exists store_product_questions_answered_by_fk_idx on public.store_product_questions (answered_by);
create index if not exists store_product_questions_org_fk_idx on public.store_product_questions (organization_id);
create index if not exists store_return_requests_order_fk_idx on public.store_return_requests (order_id);
create index if not exists store_settings_updated_by_fk_idx on public.store_settings (updated_by);
create index if not exists store_shipment_events_created_by_fk_idx on public.store_shipment_events (created_by);

create index if not exists support_agents_user_fk_idx on public.support_agents (user_id);
create index if not exists support_articles_approved_by_fk_idx on public.support_articles (approved_by);
create index if not exists support_articles_created_by_fk_idx on public.support_articles (created_by);
create index if not exists support_attachments_message_fk_idx on public.support_attachments (message_id);
create index if not exists support_attachments_org_fk_idx on public.support_attachments (organization_id);
create index if not exists support_canned_responses_created_by_fk_idx on public.support_canned_responses (created_by);
create index if not exists support_categories_default_queue_org_fk_idx on public.support_categories (default_queue_id, organization_id);
create index if not exists support_categories_department_fk_idx on public.support_categories (department_id);
create index if not exists support_channel_events_ticket_org_fk_idx on public.support_channel_events (ticket_id, organization_id);
create index if not exists support_csat_ratings_org_fk_idx on public.support_csat_ratings (organization_id);
create index if not exists support_incidents_confirmed_by_fk_idx on public.support_incidents (confirmed_by);
create index if not exists support_incidents_created_by_fk_idx on public.support_incidents (created_by);
create index if not exists support_kb_articles_updated_by_fk_idx on public.support_kb_articles (updated_by);
create index if not exists support_messages_org_fk_idx on public.support_messages (organization_id);
create index if not exists support_messages_sender_user_fk_idx on public.support_messages (sender_user_id);
create index if not exists support_notifications_recipient_user_fk_idx on public.support_notifications (recipient_user_id);
create index if not exists support_notifications_ticket_org_fk_idx on public.support_notifications (ticket_id, organization_id);
create index if not exists support_qa_reviews_org_fk_idx on public.support_qa_reviews (organization_id);
create index if not exists support_qa_reviews_reviewer_fk_idx on public.support_qa_reviews (reviewer_id);
create index if not exists support_qa_reviews_ticket_fk_idx on public.support_qa_reviews (ticket_id);
create index if not exists support_satisfaction_ticket_org_fk_idx on public.support_satisfaction (ticket_id, organization_id);
create index if not exists support_settings_updated_by_fk_idx on public.support_settings (updated_by);
create index if not exists support_sla_config_updated_by_fk_idx on public.support_sla_config (updated_by);
create index if not exists support_sla_rules_category_org_fk_idx on public.support_sla_rules (category_id, organization_id);
create index if not exists support_sla_rules_org_fk_idx on public.support_sla_rules (organization_id);
create index if not exists support_templates_created_by_fk_idx on public.support_templates (created_by);
create index if not exists support_templates_org_fk_idx on public.support_templates (organization_id);
create index if not exists support_ticket_attachments_message_org_fk_idx on public.support_ticket_attachments (message_id, organization_id);
create index if not exists support_ticket_attachments_ticket_org_fk_idx on public.support_ticket_attachments (ticket_id, organization_id);
create index if not exists support_ticket_attachments_uploaded_by_fk_idx on public.support_ticket_attachments (uploaded_by_id);
create index if not exists support_ticket_events_actor_fk_idx on public.support_ticket_events (actor_id);
create index if not exists support_ticket_events_actor_user_fk_idx on public.support_ticket_events (actor_user_id);
create index if not exists support_ticket_events_ticket_org_fk_idx on public.support_ticket_events (ticket_id, organization_id);
create index if not exists support_ticket_internal_notes_author_fk_idx on public.support_ticket_internal_notes (author_user_id);
create index if not exists support_ticket_internal_notes_ticket_org_fk_idx on public.support_ticket_internal_notes (ticket_id, organization_id);
create index if not exists support_ticket_messages_sender_user_fk_idx on public.support_ticket_messages (sender_user_id);
create index if not exists support_ticket_messages_ticket_org_fk_idx on public.support_ticket_messages (ticket_id, organization_id);
create index if not exists support_ticket_presence_org_fk_idx on public.support_ticket_presence (organization_id);
create index if not exists support_ticket_presence_user_fk_idx on public.support_ticket_presence (user_id);
create index if not exists support_tickets_active_viewer_fk_idx on public.support_tickets (active_viewer_id);
create index if not exists support_tickets_assigned_agent_fk_idx on public.support_tickets (assigned_agent_id);
create index if not exists support_tickets_assigned_to_fk_idx on public.support_tickets (assigned_to);
create index if not exists support_tickets_category_org_fk_idx on public.support_tickets (category_id, organization_id);
create index if not exists support_tickets_customer_user_fk_idx on public.support_tickets (customer_user_id);
create index if not exists support_tickets_department_fk_idx on public.support_tickets (department_id);
create index if not exists support_tickets_incident_org_fk_idx on public.support_tickets (incident_id, organization_id);
create index if not exists support_tickets_queue_org_fk_idx on public.support_tickets (queue_id, organization_id);
create index if not exists support_tickets_related_ticket_fk_idx on public.support_tickets (related_ticket_id);

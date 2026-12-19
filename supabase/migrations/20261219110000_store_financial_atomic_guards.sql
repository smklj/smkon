-- SMKON Auditoria Lote 2 — Blindagem atômica financeira/estoque e trilha de auditoria da Loja.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- Correções P0/P1:
--   1. store_confirm_payment: bloqueia confirmação contábil/entrega digital quando um pagamento
--      aprovado tardio chega para pedido já cancelado ou reembolsado (cujo estoque já foi devolvido
--      por store_admin_update_order). Registra o pagamento em store_payments, cria evento de alerta
--      em store_shipment_events e devolve conflict = 'payment_on_cancelled_order' para estorno seguro.
--   2. audit_row_change: suporta chave primária por organization_id (store_settings) e ator
--      repassado via app.actor_id em operações server-side autenticadas.
--   3. Gatilhos de auditoria append-only em store_settings, store_coupons, product_variants,
--      store_orders e store_payments.

begin;

-- ---------------------------------------------------------------------------
-- 1. Evolução compatível de audit_row_change
-- ---------------------------------------------------------------------------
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
  v_actor_raw text := nullif(current_setting('app.actor_id', true), '');
  v_actor uuid;
begin
  v_org := coalesce(
    v_row ->> 'organization_id',
    case when tg_table_name = 'organizations' then v_row ->> 'id' end
  );
  v_record := coalesce(
    v_row ->> 'id',
    case when tg_table_name = 'organization_members'
      then (v_row ->> 'organization_id') || ':' || (v_row ->> 'user_id') end,
    v_row ->> 'organization_id'
  );

  v_actor := coalesce(auth.uid(), public.audit_server_actor());
  if v_actor is null and v_actor_raw is not null and v_actor_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_actor := v_actor_raw::uuid;
  end if;

  if v_org is not null then
    insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (v_org::uuid, v_actor, tg_op, tg_table_name, coalesce(v_record, 'unknown'), v_old, v_new);
  end if;

  return null;
end;
$$;

revoke all on function public.audit_row_change() from public, anon, authenticated;

drop trigger if exists audit_store_settings on public.store_settings;
create trigger audit_store_settings
  after insert or update or delete on public.store_settings
  for each row execute function public.audit_row_change();

drop trigger if exists audit_store_coupons on public.store_coupons;
create trigger audit_store_coupons
  after insert or update or delete on public.store_coupons
  for each row execute function public.audit_row_change();

drop trigger if exists audit_product_variants on public.product_variants;
create trigger audit_product_variants
  after insert or update or delete on public.product_variants
  for each row execute function public.audit_row_change();

-- audit_store_orders já usa public.store_order_audit() (redação de PII); preservar intacto.
drop trigger if exists audit_store_payments on public.store_payments;
create trigger audit_store_payments
  after insert or update or delete on public.store_payments
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- 2. store_confirm_payment blindado contra pagamento tardio em pedido cancelado
-- ---------------------------------------------------------------------------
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

  -- Idempotência: já aprovado não regride nem duplica ledger/estoque
  if v_prev_payment_status = 'approved' and p_payment_status in ('pending', 'approved') then
    return jsonb_build_object('ok', true, 'idempotent', true, 'payment_status', v_prev_payment_status);
  end if;

  -- Guardião P0 (compatível com A0.1): pedido já cancelado ou reembolsado teve seu estoque liberado.
  -- Nunca lança venda cumprida no ledger sem reserva de estoque; marca refund_due_at e registra evento refund_due.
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

  elsif p_payment_status in ('cancelled', 'rejected', 'refunded') then
    if v_prev_payment_status not in ('cancelled', 'rejected', 'refunded')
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

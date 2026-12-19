-- Auditoria Lote 2: pagamento tardio em pedido cancelado nunca gera receita falsa nem devolve estoque em dobro.
\set ON_ERROR_STOP 1
\set owner_l2 'a0200000-0000-4000-8000-000000000001'
\set prod_l2  'a0200000-0000-4000-8000-000000000002'
\set tok_l2   'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'
begin;

select tests.create_user(:'owner_l2', 'owner-l2@smkon.test');
set local role authenticated;
select tests.login(:'owner_l2');
select workspace_id as org_l2 from public.ensure_workspace() \gset
reset role;

insert into public.products (
  id, organization_id, created_by, name, source, type, price_cents, status, revenue_domain,
  slug, fulfillment_mode, is_published_in_store, stock_quantity, track_inventory, variant_option_names
) values (
  :'prod_l2', :'org_l2', :'owner_l2', 'Teclado Mecânico L2', 'smkon_store', 'physical', 25000, 'active', 'owned_sales',
  'teclado-mecanico-l2', 'internal_physical', true, 2, true, '{}'
);

-- 1. Cria pedido reservando 2 unidades (estoque vai de 2 para 0)
select public.store_create_order(
  :'org_l2', 'SMK-L2GUARD01', :'tok_l2', 'Comprador L2', 'buyer-l2@smkon.test', '11988887777',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_l2', 'quantity', 2))::jsonb
) ->> 'order_id' as order_l2 \gset

select tests.ok(
  (select stock_quantity from public.products where id = :'prod_l2') = 0,
  '1a reserva atômica baixou estoque para 0'
);

-- 2. Admin cancela o pedido pendente (estoque volta de 0 para 2)
set local role authenticated;
select tests.login(:'owner_l2');
select public.store_admin_update_order(:'order_l2', 'cancelled', 'Cliente desistiu antes da compensação') ->> 'status' as cancel_st \gset
reset role;

select tests.ok(
  :'cancel_st' = 'cancelled'
  and (select stock_quantity from public.products where id = :'prod_l2') = 2,
  '2a cancelamento pelo painel devolveu estoque para 2'
);

-- 3. Chega webhook tardio aprovando pagamento no pedido já cancelado
select public.store_confirm_payment(
  :'order_l2'::uuid, 'mercado_pago', 'mp_late_999', 'approved', 'pix', 25000, 0
) ->> 'conflict' as late_conflict \gset

select tests.ok(
  :'late_conflict' = 'payment_on_cancelled_order',
  '3a store_confirm_payment sinaliza conflito em pedido cancelado'
);

select tests.ok(
  (select status from public.store_orders where id = :'order_l2') = 'cancelled'
  and (select refund_due_at from public.store_orders where id = :'order_l2') is not null
  and (select sales_order_id from public.store_orders where id = :'order_l2') is null
  and (select count(*) from public.store_payments where order_id = :'order_l2' and external_payment_id = 'mp_late_999') = 1
  and (select count(*) from public.store_shipment_events where order_id = :'order_l2' and status = 'refund_due') = 1,
  '3b registra transação, refund_due_at e evento de alerta sem lançar venda cumprida no ledger'
);

-- 4. Se o provedor também mandar evento de cancelamento depois, estoque não é devolvido em dobro
select public.store_confirm_payment(
  :'order_l2'::uuid, 'mercado_pago', 'mp_late_999', 'cancelled', 'pix', 25000, 0
) ->> 'ok' as cancel_dup \gset

select tests.ok(
  (select stock_quantity from public.products where id = :'prod_l2') = 2,
  '4a cancelamento subsequente do provedor não duplica devolução de estoque'
);

-- 5. Auditoria de store_settings e store_coupons ativa
insert into public.store_coupons (organization_id, code, discount_type, discount_value, created_by)
values (:'org_l2', 'LOTE2TEST', 'percent', 10, :'owner_l2');

select tests.ok(
  (select count(*) from public.audit_log where organization_id = :'org_l2' and table_name = 'store_coupons') >= 1,
  '5a gatilho audit_store_coupons grava em audit_log'
);

rollback;

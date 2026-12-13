-- Painel A0.1: status de pedido só por regra (store_admin_update_order), com estoque e trilha.
\set ON_ERROR_STOP 1
\set owner_a 'a0100000-0000-4000-8000-00000000000a'
\set admin_a 'a0100000-0000-4000-8000-0000000000a2'
\set viewer_a 'a0100000-0000-4000-8000-0000000000a3'
\set owner_b 'b0100000-0000-4000-8000-00000000000b'
\set prod_v 'a0100000-0000-4000-8000-0000000000f1'
\set prod_s 'a0100000-0000-4000-8000-0000000000f2'
\set prod_d 'a0100000-0000-4000-8000-0000000000f3'
\set var_m 'a0100000-0000-4000-8000-0000000000e1'
\set tok 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
begin;

select tests.create_user(:'owner_a', 'owner-a-a01@smkon.test');
select tests.create_user(:'admin_a', 'admin-a-a01@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-a01@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-a01@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (:'org_a', :'admin_a', 'admin'),
  (:'org_a', :'viewer_a', 'viewer');

insert into public.products (id, organization_id, created_by, name, source, type, price_cents, status, revenue_domain,
  slug, fulfillment_mode, is_published_in_store, stock_quantity, track_inventory, variant_option_names)
values
  (:'prod_v', :'org_a', :'owner_a', 'Camiseta A01', 'smkon_store', 'physical', 8000, 'active', 'owned_sales',
   'camiseta-a01', 'internal_physical', true, 0, true, '{Tamanho}'),
  (:'prod_s', :'org_a', :'owner_a', 'Caneca A01', 'smkon_store', 'physical', 3000, 'active', 'owned_sales',
   'caneca-a01', 'internal_physical', true, 5, true, '{}'),
  (:'prod_d', :'org_a', :'owner_a', 'Curso A01', 'smkon_store', 'digital', 9900, 'active', 'owned_sales',
   'curso-a01', 'internal_digital', true, 0, false, '{}');
insert into public.product_variants (id, organization_id, product_id, option_values, price_cents, stock_quantity, position)
values (:'var_m', :'org_a', :'prod_v', '{M}', null, 3, 0);

-- Pedido 1: físico (variação + simples), ainda sem pagamento
select public.store_create_order(:'org_a', 'SMK-A01PED01', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(
    json_build_object('product_id', :'prod_v', 'variant_id', :'var_m', 'quantity', 2),
    json_build_object('product_id', :'prod_s', 'quantity', 1)
  )::jsonb) ->> 'order_id' as order1 \gset
-- Pedido 2: físico, será pago
select public.store_create_order(:'org_a', 'SMK-A01PED02', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_s', 'quantity', 1))::jsonb) ->> 'order_id' as order2 \gset
-- Pedido 3: só digital, será pago
select public.store_create_order(:'org_a', 'SMK-A01PED03', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  null, json_build_array(json_build_object('product_id', :'prod_d', 'quantity', 1))::jsonb) ->> 'order_id' as order3 \gset

select tests.ok(
  (select stock_quantity from public.product_variants where id = :'var_m') = 1
  and (select stock_quantity from public.products where id = :'prod_s') = 3,
  '0 reservas baixaram o estoque (variação 3→1, caneca 5→3)');

-- 1. Permissões e estrutura
select tests.ok(
  has_function_privilege('authenticated', 'public.store_admin_update_order(uuid,text,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.store_admin_update_order(uuid,text,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.store_admin_order_summary(uuid)', 'execute'),
  '1a só sessão autenticada chama as funções do painel');
select tests.ok(
  not has_table_privilege('authenticated', 'public.store_orders', 'UPDATE')
  and has_table_privilege('service_role', 'public.store_orders', 'UPDATE'),
  '1b sessão não faz UPDATE direto em store_orders; servidor (service role) continua');

set local role authenticated;
select tests.login(:'viewer_a');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'Cliente desistiu da compra')$$, :'order1'),
  'forbidden', '1c viewer não muda status');
select tests.login(:'owner_b');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'Cliente desistiu da compra')$$, :'order1'),
  'order_not_found', '1d outra organização não enxerga o pedido');
select tests.throws(
  format($$update public.store_orders set payment_status = 'approved' where id = %L$$, :'order1'),
  '42501', '1e UPDATE direto pela API é recusado');

-- 2. Pagamento é do provedor
select tests.login(:'owner_a');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'paid')$$, :'order1'),
  'order_payment_managed_by_provider', '2a painel não marca pago');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'refunded', 'Estorno combinado')$$, :'order1'),
  'order_payment_managed_by_provider', '2b painel não marca reembolsado');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'payment_confirmed')$$, :'order1'),
  'order_status_unknown', '2c valor antigo do painel (fora do check) é recusado');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'shipped', null, 'NL123456789BR')$$, :'order1'),
  'order_transition_invalid', '2d pedido sem pagamento não vai para enviado');

-- 3. Cancelamento antes do pagamento: motivo, estoque de volta, evento com autoria
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled')$$, :'order1'),
  'order_reason_required', '3a cancelar exige motivo');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'curt')$$, :'order1'),
  'order_reason_required', '3b motivo com menos de 5 caracteres é recusado');
select public.store_admin_update_order(:'order1', 'cancelled', '  Cliente pediu cancelamento por WhatsApp  ') ->> 'status' as st1 \gset
select tests.ok(:'st1' = 'cancelled', '3c owner cancela pedido sem pagamento');
reset role;
select tests.ok(
  (select payment_status from public.store_orders where id = :'order1') = 'cancelled'
  and (select shipping_status from public.store_orders where id = :'order1') = 'cancelled',
  '3d pagamento pendente vira cancelado e a logística também');
select tests.ok(
  (select stock_quantity from public.product_variants where id = :'var_m') = 3
  and (select stock_quantity from public.products where id = :'prod_v') = 3
  and (select stock_quantity from public.products where id = :'prod_s') = 4,
  '3e estoque volta para a variação e para o produto simples');
select tests.ok(
  (select count(*) from public.store_shipment_events e
   where e.order_id = :'order1' and e.organization_id = :'org_a' and e.created_by = :'owner_a'::uuid
     and e.status = 'cancelled' and e.description like '%Motivo: Cliente pediu cancelamento por WhatsApp') = 1,
  '3f evento com organização, autor e motivo (aparado)');
select tests.ok(
  (select count(*) from public.audit_log a
   where a.table_name = 'store_orders' and a.record_id = :'order1' and a.action = 'UPDATE'
     and a.actor_id = :'owner_a'::uuid and a.new_data ->> 'status' = 'cancelled') >= 1,
  '3g auditoria registra quem cancelou');
set local role authenticated;
select tests.login(:'owner_a');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'De novo, mesmo motivo')$$, :'order1'),
  'order_nothing_to_update', '3h cancelar de novo não faz nada nem devolve estoque duas vezes');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'preparing')$$, :'order1'),
  'order_transition_invalid', '3i cancelado é final');
reset role;
select tests.ok((select stock_quantity from public.products where id = :'prod_s') = 4, '3j estoque não foi devolvido em dobro');

-- 4. Fluxo físico pago: separação → envio (rastreio) → entrega
select public.store_confirm_payment(:'order2', 'mercado_pago', 'mp-a01-2', 'approved', 'pix', null, 0, null, '[]'::jsonb);
set local role authenticated;
select tests.login(:'admin_a');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'Cliente desistiu depois de pagar')$$, :'order2'),
  'order_cancel_after_payment', '4a pago não se cancela no painel (estorno é no provedor)');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'delivered')$$, :'order2'),
  'order_transition_invalid', '4b físico pago não pula direto para entregue');
select tests.ok(
  (public.store_admin_update_order(:'order2', 'preparing') ->> 'status') = 'preparing', '4c admin põe em separação');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'shipped')$$, :'order2'),
  'order_shipping_proof_required', '4d enviar exige rastreio ou motivo');
select tests.throws(
  format($$select public.store_admin_update_order(%L, null, null, 'N 1')$$, :'order2'),
  'order_tracking_invalid', '4e rastreio curto demais é recusado');
select tests.throws(
  format($$select public.store_admin_update_order(%L, null, null, null, 'http://rastreio.example/x')$$, :'order2'),
  'order_tracking_invalid', '4f link de rastreio sem https é recusado');
select tests.ok(
  (public.store_admin_update_order(:'order2', 'shipped', null, ' nl123456789br ') ->> 'tracking_code') = 'NL123456789BR',
  '4g envia com rastreio normalizado');
reset role;
select tests.ok(
  (select shipping_status from public.store_orders where id = :'order2') = 'posted'
  and (select payment_status from public.store_orders where id = :'order2') = 'approved',
  '4h logística vira postado e o pagamento não muda');
set local role authenticated;
select tests.login(:'admin_a');
select tests.ok(
  (public.store_admin_update_order(:'order2', 'delivered') ->> 'status') = 'delivered', '4i entregue');
select tests.throws(
  format($$select public.store_admin_update_order(%L, null, null, 'QB999999999BR')$$, :'order2'),
  'order_tracking_not_allowed', '4j entregue não troca rastreio');
reset role;
select tests.ok(
  (select count(*) from public.store_shipment_events where order_id = :'order2' and created_by = :'admin_a'::uuid) = 3,
  '4k três eventos do painel com autor (separação, envio, entrega)');

-- 5. Só digital: pago → entregue; sem rastreio
select public.store_confirm_payment(:'order3', 'mercado_pago', 'mp-a01-3', 'approved', 'pix', null, 0, null, '[]'::jsonb);
set local role authenticated;
select tests.login(:'owner_a');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'preparing')$$, :'order3'),
  'order_transition_invalid', '5a digital não tem separação');
select tests.throws(
  format($$select public.store_admin_update_order(%L, null, null, 'NL123456789BR')$$, :'order3'),
  'order_tracking_not_allowed', '5b digital não tem rastreio');
select tests.ok(
  (public.store_admin_update_order(:'order3', 'delivered') ->> 'status') = 'delivered', '5c digital pago → entregue');

-- 6. Resumo: receita só do que o provedor aprovou, sobre todos os pedidos
select * from public.store_admin_order_summary(:'org_a') \gset sum_
select tests.ok(
  :sum_total_orders = 3 and :sum_approved_orders = 2 and :sum_cancelled_orders = 1
  and :sum_pending_payment_orders = 0 and :sum_awaiting_dispatch_orders = 0,
  '6a contagens por estado');
select tests.ok(
  :sum_approved_revenue_cents = (select sum(total_cents) from public.store_orders where id in (:'order2', :'order3')),
  '6b receita aprovada = soma dos pedidos aprovados (cancelado fora)');
-- A2: o resumo passou a conferir store.orders.read e recusa (antes: vinha zerado pela RLS).
select tests.login(:'viewer_a');
select tests.throws(format($$select * from public.store_admin_order_summary(%L)$$, :'org_a'), 'forbidden', '6c viewer não vê o resumo');
select tests.login(:'owner_b');
select tests.throws(format($$select * from public.store_admin_order_summary(%L)$$, :'org_a'), 'forbidden', '6d outra organização não soma pedidos alheios');
reset role;

-- 7. Revisão do Integrador (#156): admin cancela → cliente paga o Pix depois → provedor aprova.
--    Não aprova: pedido segue cancelado, pagamento "a estornar", sem entrega, razão nem estoque.
select public.store_create_order(:'org_a', 'SMK-A01PED04', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(
    json_build_object('product_id', :'prod_s', 'quantity', 1),
    json_build_object('product_id', :'prod_d', 'quantity', 1)
  )::jsonb) ->> 'order_id' as order4 \gset
select stock_quantity as stock_s_reserved from public.products where id = :'prod_s' \gset
set local role authenticated;
select tests.login(:'owner_a');
select public.store_admin_update_order(:'order4', 'cancelled', 'Cliente desistiu antes de pagar') ->> 'status' as st4 \gset
reset role;
select stock_quantity as stock_s_after_cancel from public.products where id = :'prod_s' \gset
select tests.ok(:'st4' = 'cancelled' and :stock_s_after_cancel = :stock_s_reserved + 1,
  '7a painel cancela o pedido pendente e a unidade volta para venda');
select public.store_confirm_payment(:'order4', 'mercado_pago', 'mp-a01-4', 'approved', 'pix', null, 120, null,
  (select jsonb_build_array(jsonb_build_object(
     'order_item_id', oi.id, 'token_hash', repeat('d', 64), 'token_hint', 'dddd'))
   from public.store_order_items oi where oi.order_id = :'order4' and oi.fulfillment_mode = 'internal_digital')
) as late4 \gset
select tests.ok(
  (:'late4'::jsonb ->> 'refund_due')::boolean and not (:'late4'::jsonb ->> 'idempotent')::boolean
  and (:'late4'::jsonb ->> 'order_status') = 'cancelled',
  '7b aprovação tardia responde ok com refund_due (o webhook não cai no caminho de erro)');
select tests.ok(
  (select status from public.store_orders where id = :'order4') = 'cancelled'
  and (select payment_status from public.store_orders where id = :'order4') = 'cancelled'
  and (select refund_due_at from public.store_orders where id = :'order4') is not null
  and (select external_payment_id from public.store_orders where id = :'order4') = 'mp-a01-4',
  '7c pedido continua cancelado, marcado "a estornar" e com o id do pagamento do provedor');
select tests.ok(
  (select status from public.store_payments where provider = 'mercado_pago' and external_payment_id = 'mp-a01-4') = 'approved',
  '7d o pagamento recebido fica registrado como fato (store_payments aprovado)');
select tests.ok(
  (select count(*) from public.store_digital_deliveries where order_id = :'order4') = 0,
  '7e nenhuma entrega digital gerada');
select tests.ok(
  (select sales_order_id from public.store_orders where id = :'order4') is null
  and (select count(*) from public.sales_orders where external_order_id = 'SMK-A01PED04') = 0
  and (select count(*) from public.financial_ledger_entries l
       join public.sales_orders s on s.id = l.source_id and l.source_table = 'sales_orders'
       where s.external_order_id = 'SMK-A01PED04') = 0,
  '7f sem venda e sem lançamento no razão');
select tests.ok((select stock_quantity from public.products where id = :'prod_s') = :stock_s_after_cancel,
  '7g estoque não muda (a unidade já tinha voltado para venda)');
select tests.ok(
  (select count(*) from public.store_shipment_events
   where order_id = :'order4' and status = 'refund_due' and description like '%Estornar no provedor (mercado_pago, pagamento mp-a01-4)%') = 1,
  '7h evento "a estornar" com provedor e id do pagamento');
select refund_due_at as due4 from public.store_orders where id = :'order4' \gset
select public.store_confirm_payment(:'order4', 'mercado_pago', 'mp-a01-4', 'approved', 'pix', null, 120, null, '[]'::jsonb) as late4b \gset
select tests.ok(
  (:'late4b'::jsonb ->> 'idempotent')::boolean
  and (select refund_due_at from public.store_orders where id = :'order4') = :'due4'::timestamptz
  and (select count(*) from public.store_shipment_events where order_id = :'order4' and status = 'refund_due') = 1,
  '7i confirmação repetida é idempotente (mesma data, um evento só)');

set local role authenticated;
select tests.login(:'owner_a');
select * from public.store_admin_order_summary(:'org_a') \gset rsum_
reset role;
select tests.ok(
  :rsum_refund_due_orders = 1 and :rsum_approved_orders = 2
  and :rsum_approved_revenue_cents = (select sum(total_cents) from public.store_orders where id in (:'order2', :'order3')),
  '7j resumo conta 1 estorno pendente e a receita aprovada não muda');

-- Estorno feito no provedor: pedido vira reembolsado, sai da lista de pendentes, estoque intacto.
select public.store_confirm_payment(:'order4', 'mercado_pago', 'mp-a01-4', 'refunded', 'pix', null, 0, null, '[]'::jsonb);
select tests.ok(
  (select status from public.store_orders where id = :'order4') = 'refunded'
  and (select payment_status from public.store_orders where id = :'order4') = 'refunded'
  and (select stock_quantity from public.products where id = :'prod_s') = :stock_s_after_cancel
  and (select count(*) from public.financial_ledger_entries l
       join public.sales_orders s on s.id = l.source_id and l.source_table = 'sales_orders'
       where s.external_order_id = 'SMK-A01PED04') = 0,
  '7k estorno no provedor fecha o caso sem mexer em estoque nem no razão');
set local role authenticated;
select tests.login(:'owner_a');
select * from public.store_admin_order_summary(:'org_a') \gset fsum_
reset role;
select tests.ok(:fsum_refund_due_orders = 0, '7l resumo zera o estorno pendente depois do estorno');

-- Pedido recusado pelo provedor (estoque devolvido) e aprovado depois: mesma regra.
select public.store_create_order(:'org_a', 'SMK-A01PED05', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_s', 'quantity', 1))::jsonb) ->> 'order_id' as order5 \gset
select public.store_confirm_payment(:'order5', 'mercado_pago', 'mp-a01-5', 'rejected', 'card', null, 0, null, '[]'::jsonb);
select stock_quantity as stock_s_after_reject from public.products where id = :'prod_s' \gset
select public.store_confirm_payment(:'order5', 'mercado_pago', 'mp-a01-5b', 'approved', 'pix', null, 0, null, '[]'::jsonb);
select tests.ok(
  (select status from public.store_orders where id = :'order5') = 'cancelled'
  and (select refund_due_at from public.store_orders where id = :'order5') is not null
  and (select sales_order_id from public.store_orders where id = :'order5') is null
  and (select stock_quantity from public.products where id = :'prod_s') = :stock_s_after_reject,
  '7m recusado pelo provedor e aprovado depois também fica "a estornar"');

-- Caminho normal intacto: pedido pendente aprovado continua virando pago, com venda e razão.
select tests.ok(
  (select status from public.store_orders where id = :'order2') = 'delivered'
  and (select refund_due_at from public.store_orders where id = :'order2') is null
  and (select sales_order_id from public.store_orders where id = :'order2') is not null,
  '7n aprovação de pedido aberto segue igual (pago, venda e razão)');

rollback;

-- Loja L5: eventos de funil e atribuição do pedido (ADR-008).
\set ON_ERROR_STOP 1
\set owner_a 'f5a00000-0000-4000-8000-00000000000a'
\set analyst_a 'f5000000-0000-4000-8000-0000000000a2'
\set viewer_a 'f5000000-0000-4000-8000-0000000000a3'
\set owner_b 'f5b00000-0000-4000-8000-00000000000b'
\set prod_a 'f5000000-0000-4000-8000-0000000000f1'
\set prod_b 'f5000000-0000-4000-8000-0000000000f2'
\set order_a 'f5000000-0000-4000-8000-0000000000c1'
\set order_a2 'f5000000-0000-4000-8000-0000000000c2'
\set tok 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
\set sid 'sessaoTeste0123456789'
begin;

select tests.create_user(:'owner_a', 'owner-a-l5@smkon.test');
select tests.create_user(:'analyst_a', 'analyst-a-l5@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-l5@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-l5@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (:'org_a', :'analyst_a', 'analyst'),
  (:'org_a', :'viewer_a', 'viewer');

insert into public.products (id, organization_id, created_by, name, source, type, price_cents, status, revenue_domain,
  slug, fulfillment_mode, is_published_in_store, stock_quantity, track_inventory)
values
  (:'prod_a', :'org_a', :'owner_a', 'Teclado L5', 'smkon_store', 'physical', 25000, 'active', 'owned_sales',
   'teclado-l5', 'internal_physical', true, 4, true),
  (:'prod_b', :'org_b', :'owner_b', 'Mouse L5', 'smkon_store', 'physical', 9000, 'active', 'owned_sales',
   'mouse-l5', 'internal_physical', true, 4, true);

insert into public.store_orders (id, organization_id, order_code, access_token_hash, customer_name, customer_email,
  customer_phone, subtotal_cents, total_cents)
values
  (:'order_a', :'org_a', 'SMK-L5FUN001', :'tok', 'Cliente L5', 'c@smkon.test', '11999999999', 25000, 25000),
  (:'order_a2', :'org_a', 'SMK-L5FUN002', :'tok', 'Cliente L5', 'c@smkon.test', '11999999999', 25000, 25000);

-- 1. Estrutura: RLS ligada, sem escrita para anon/authenticated
select tests.ok(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('store_funnel_events', 'store_order_attributions')),
  '1a RLS ligada nas duas tabelas'
);
select tests.ok(
  not has_table_privilege('authenticated', 'public.store_funnel_events', 'insert')
  and not has_table_privilege('anon', 'public.store_funnel_events', 'insert')
  and not has_table_privilege('anon', 'public.store_funnel_events', 'select')
  and not has_table_privilege('authenticated', 'public.store_order_attributions', 'insert'),
  '1b anon/authenticated não gravam; anon não lê'
);
select tests.ok(
  not has_function_privilege('authenticated', 'public.store_funnel_events_purge(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.store_funnel_events_purge(timestamptz)', 'execute'),
  '1c purga só pelo service_role'
);
select tests.ok(
  has_table_privilege('service_role', 'public.store_funnel_events', 'insert')
  and not has_table_privilege('service_role', 'public.store_funnel_events', 'delete')
  and not has_table_privilege('service_role', 'public.store_funnel_events', 'update')
  and not has_table_privilege('service_role', 'public.store_order_attributions', 'delete'),
  '1d service_role só lê e acrescenta (não apaga nem altera venda)'
);

-- 2. Gravação válida (como service_role faria)
insert into public.store_funnel_events (event_id, organization_id, event_name, session_id, product_id, quantity,
  item_count, value_cents, revenue_channel, traffic_type, utm_source, utm_medium, utm_campaign, utm_content, landing_path, referrer_host)
values
  ('a5000000-0000-4000-8000-000000000001', :'org_a', 'view_item', :'sid', :'prod_a', 1, 1, 25000, 'own', 'social',
   'instagram', 'social', 'natal', 'peca-123', '/loja/produtos/teclado-l5', 'instagram.com'),
  ('a5000000-0000-4000-8000-000000000002', :'org_a', 'add_to_cart', :'sid', :'prod_a', 1, 1, 25000, 'own', 'social',
   'instagram', 'social', 'natal', 'peca-123', '/loja/produtos/teclado-l5', 'instagram.com');
select tests.ok((select count(*) from public.store_funnel_events where organization_id = :'org_a') = 2, '2a eventos válidos gravados');

select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel) values (%L, %L, 'view_item', 'own')$$,
    'a5000000-0000-4000-8000-000000000001', :'org_a'),
  'store_funnel_events_event_id_key', '2b event_id repetido é recusado (reenvio do beacon)');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel) values (gen_random_uuid(), %L, 'page_view', 'own')$$, :'org_a'),
  'store_funnel_events_event_name_check', '2c evento fora do contrato é recusado');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel) values (gen_random_uuid(), %L, 'view_item', 'ads')$$, :'org_a'),
  'store_funnel_events_revenue_channel_check', '2d canal de receita fora de own/affiliate/media é recusado');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel, session_id) values (gen_random_uuid(), %L, 'view_item', 'own', 'joao@email.com')$$, :'org_a'),
  'store_funnel_events_session_id_check', '2e sessão com formato de e-mail é recusada');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel, product_id) values (gen_random_uuid(), %L, 'view_item', 'own', %L)$$, :'org_a', :'prod_b'),
  'store_funnel_org_mismatch', '2f produto de outra organização é recusado');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel, order_id) values (gen_random_uuid(), %L, 'purchase', 'own', %L)$$, :'org_a', :'order_a'),
  'store_funnel_events_purchase_value', '2g purchase sem valor é recusado');

-- 3. purchase conta uma vez por pedido
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, session_id, order_id, value_cents, revenue_channel) values (gen_random_uuid(), %L, 'purchase', %L, %L, 25000, 'own')$$, :'org_a', :'sid', :'order_a'),
  'store_funnel_events_purchase_no_session', '3c purchase não carrega a sessão de navegação');
insert into public.store_funnel_events (event_id, organization_id, event_name, order_id, value_cents, revenue_channel, traffic_type)
values ('a5000000-0000-4000-8000-000000000010', :'org_a', 'purchase', :'order_a', 25000, 'own', 'social');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, order_id, value_cents, revenue_channel) values (gen_random_uuid(), %L, 'purchase', %L, 25000, 'own')$$, :'org_a', :'order_a'),
  'store_funnel_events_purchase_order_uidx', '3a segundo purchase do mesmo pedido é recusado');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, order_id, value_cents, revenue_channel) values (gen_random_uuid(), %L, 'purchase', %L, 9000, 'own')$$, :'org_b', :'order_a'),
  'store_funnel_org_mismatch', '3b purchase de pedido de outra organização é recusado');

-- 4. Só acréscimo
select tests.throws(
  $$update public.store_funnel_events set value_cents = 1 where event_id = 'a5000000-0000-4000-8000-000000000002'$$,
  'store_funnel_append_only', '4a evento não é alterado');

-- 5. Atribuição do pedido
select tests.ok(
  not exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name = 'store_order_attributions' and column_name = 'session_id'),
  '5f atribuição do pedido não tem coluna de sessão');
insert into public.store_order_attributions (order_id, organization_id, traffic_type, utm_source, utm_medium,
  utm_campaign, utm_content, landing_path, referrer_host, touched_at, first_traffic_type, first_utm_source, measurement_consent)
values (:'order_a', :'org_a', 'paid_media', 'meta', 'cpc', 'natal', 'peca-123', '/loja/produtos/teclado-l5', null, now(),
  'social', 'instagram', true);
select tests.ok((select utm_content from public.store_order_attributions where order_id = :'order_a') = 'peca-123', '5a UTMs gravadas no pedido');
select tests.throws(
  format($$insert into public.store_order_attributions (order_id, organization_id, utm_source, measurement_consent) values (%L, %L, 'meta', false)$$, :'order_a2', :'org_a'),
  'store_order_attributions_consent', '5b sem consentimento não guarda origem');
insert into public.store_order_attributions (order_id, organization_id, measurement_consent) values (:'order_a2', :'org_a', false);
select tests.ok((select traffic_type from public.store_order_attributions where order_id = :'order_a2') = 'unknown', '5c sem consentimento fica unknown');
select tests.throws(
  format($$insert into public.store_order_attributions (order_id, organization_id, measurement_consent) values (%L, %L, false)$$, :'order_a', :'org_a'),
  'store_order_attributions_pkey', '5d uma atribuição por pedido');
select tests.throws(
  $$update public.store_order_attributions set utm_source = 'google' where utm_content = 'peca-123'$$,
  'store_funnel_append_only', '5e atribuição não é alterada');

-- 6. Leitura por papel e organização
set local role authenticated;
select tests.login(:'owner_a');
select tests.ok((select count(*) from public.store_funnel_events) = 3, '6a owner lê o funil da organização');
select tests.login(:'analyst_a');
select tests.ok((select count(*) from public.store_funnel_events) = 3 and (select count(*) from public.store_order_attributions) = 2,
  '6b analyst lê funil e atribuição');
select tests.login(:'viewer_a');
select tests.ok((select count(*) from public.store_funnel_events) = 0, '6c viewer não lê');
select tests.login(:'owner_b');
select tests.ok((select count(*) from public.store_funnel_events) = 0 and (select count(*) from public.store_order_attributions) = 0,
  '6d outra organização não lê');
select tests.throws(
  format($$insert into public.store_funnel_events (event_id, organization_id, event_name, revenue_channel) values (gen_random_uuid(), %L, 'view_item', 'own')$$, :'org_b'),
  '42501', '6e usuário logado não grava evento direto');
reset role;
set local role anon;
select tests.throws($$select count(*) from public.store_funnel_events$$, '42501', '6f anônimo não lê');
reset role;

-- 7. Apagar produto/pedido não é travado pelo "só acréscimo" (FK vira null)
delete from public.store_order_attributions where order_id = :'order_a2';
delete from public.store_orders where id = :'order_a2';
select tests.ok(not exists (select 1 from public.store_orders where id = :'order_a2'), '7a pedido sem eventos é apagado');
delete from public.products where id = :'prod_a';
select tests.ok(
  (select count(*) from public.store_funnel_events where organization_id = :'org_a' and product_id is null and event_name in ('view_item', 'add_to_cart')) = 2,
  '7b apagar produto mantém o evento com product_id nulo'
);

delete from public.store_orders where id = :'order_a';
select tests.ok(
  (select value_cents from public.store_funnel_events where event_id = 'a5000000-0000-4000-8000-000000000010' and order_id is null) = 25000
  and not exists (select 1 from public.store_order_attributions where order_id = :'order_a'),
  '7c apagar pedido pago mantém a venda no funil (order_id nulo) e leva a atribuição junto'
);

-- 8. Purga respeita a retenção mínima
select tests.throws($$select public.store_funnel_events_purge(now() - interval '1 day')$$, 'store_funnel_purge_too_recent', '8a purga recente é recusada');
select tests.ok(public.store_funnel_events_purge() = 0, '8b purga de 13 meses roda (nada tão antigo)');

rollback;

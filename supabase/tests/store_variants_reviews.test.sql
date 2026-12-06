-- Loja L1b: variações (estoque/preço por combinação) e avaliações de compra verificada.
\set ON_ERROR_STOP 1
\set owner_a 'c1b00000-0000-4000-8000-00000000000a'
\set viewer_a 'c1b00000-0000-4000-8000-0000000000a3'
\set owner_b 'd1b00000-0000-4000-8000-00000000000b'
\set prod_v 'c1b00000-0000-4000-8000-0000000000f1'
\set prod_s 'c1b00000-0000-4000-8000-0000000000f2'
\set prod_d 'c1b00000-0000-4000-8000-0000000000f3'
\set var_pm 'c1b00000-0000-4000-8000-0000000000e1'
\set var_pg 'c1b00000-0000-4000-8000-0000000000e2'
\set var_bm 'c1b00000-0000-4000-8000-0000000000e3'
\set tok 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
\set tok2 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
begin;

select tests.create_user(:'owner_a', 'owner-a-l1b@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-l1b@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-l1b@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'viewer_a', 'viewer');

-- Produto com variação (Cor × Tamanho), produto simples e produto digital.
insert into public.products (id, organization_id, created_by, name, source, type, price_cents, status, revenue_domain,
  slug, fulfillment_mode, is_published_in_store, stock_quantity, track_inventory, variant_option_names)
values
  (:'prod_v', :'org_a', :'owner_a', 'Camiseta L1b', 'smkon_store', 'physical', 8000, 'active', 'owned_sales',
   'camiseta-l1b', 'internal_physical', true, 0, true, '{Cor,Tamanho}'),
  (:'prod_s', :'org_a', :'owner_a', 'Caneca L1b', 'smkon_store', 'physical', 3000, 'active', 'owned_sales',
   'caneca-l1b', 'internal_physical', true, 5, true, '{}'),
  (:'prod_d', :'org_a', :'owner_a', 'Curso L1b', 'smkon_store', 'digital', 9900, 'active', 'owned_sales',
   'curso-l1b', 'internal_digital', true, 0, false, '{}');

-- 1. Estrutura e permissões
select tests.ok(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.product_variants'::regclass, 'public.product_reviews'::regclass)),
  '1a RLS ligada em product_variants e product_reviews');
select tests.ok(
  not has_table_privilege('anon', 'public.product_variants', 'SELECT')
  and not has_table_privilege('anon', 'public.product_reviews', 'SELECT')
  and not has_table_privilege('authenticated', 'public.product_reviews', 'INSERT')
  and not has_column_privilege('authenticated', 'public.product_reviews', 'body', 'UPDATE')
  and has_column_privilege('authenticated', 'public.product_reviews', 'status', 'UPDATE'),
  '1b anon sem acesso; painel só modera status (não escreve nem reescreve avaliação)');
select tests.ok(
  not has_function_privilege('authenticated', 'public.store_submit_review(text,text,uuid,integer,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.store_submit_review(text,text,uuid,integer,text,text,text)', 'execute')
  and has_function_privilege('service_role', 'public.store_submit_review(text,text,uuid,integer,text,text,text)', 'execute'),
  '1c envio de avaliação só pelo servidor (service_role)');

-- 2. Regras das variações
insert into public.product_variants (id, organization_id, product_id, option_values, sku, price_cents, stock_quantity, position)
values
  (:'var_pm', :'org_a', :'prod_v', '{Preto,M}', 'CAM-P-M', null, 3, 0),
  (:'var_pg', :'org_a', :'prod_v', '{Preto,G}', 'CAM-P-G', 8500, 1, 1),
  (:'var_bm', :'org_a', :'prod_v', '{Branco,M}', 'CAM-B-M', null, 0, 2);
select tests.ok((select stock_quantity from public.products where id = :'prod_v') = 4,
  '2a estoque do produto = soma das variações ativas');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{Preto}')$$, :'org_a', :'prod_v'),
  'variant_options_mismatch', '2b quantidade de valores diferente dos eixos é recusada');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{Preto,M}')$$, :'org_a', :'prod_v'),
  'product_variants_product_options_key', '2c combinação repetida é recusada');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{Azul}')$$, :'org_a', :'prod_s'),
  'variant_options_mismatch', '2d produto sem eixos não aceita variação');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{Azul,P}')$$, :'org_b', :'prod_v'),
  'variant_product_mismatch', '2e variação não aponta para produto de outra organização');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{" Azul",P}')$$, :'org_a', :'prod_v'),
  'variant_option_value_invalid', '2f valor com espaço sobrando é recusado');
select tests.throws(
  format($$update public.products set variant_option_names = '{Cor}' where id = %L$$, :'prod_v'),
  'variant_axes_locked', '2g não muda a quantidade de eixos com variações cadastradas');
update public.product_variants set is_active = false where id = :'var_pg';
select tests.ok((select stock_quantity from public.products where id = :'prod_v') = 3,
  '2h variação inativa sai da soma');
update public.product_variants set is_active = true where id = :'var_pg';

-- 3. RLS das variações
set local role authenticated;
select tests.login(:'viewer_a');
select tests.ok((select count(*) from public.product_variants where product_id = :'prod_v') = 3, '3a membro lê as variações');
select tests.throws(
  format($$insert into public.product_variants (organization_id, product_id, option_values) values (%L, %L, '{Azul,P}')$$, :'org_a', :'prod_v'),
  'row-level security', '3b viewer não cria variação');
select tests.login(:'owner_b');
select tests.ok((select count(*) from public.product_variants where product_id = :'prod_v') = 0, '3c outra organização não vê');
select tests.login(:'owner_a');
update public.product_variants set stock_quantity = 2 where id = :'var_bm';
select tests.ok((select stock_quantity from public.product_variants where id = :'var_bm') = 2, '3d owner ajusta estoque');
reset role;
select tests.ok((select stock_quantity from public.products where id = :'prod_v') = 6, '3e soma acompanha o ajuste');

-- 4. Pedido com variação
select tests.throws(
  format($$select public.store_create_order(%L, 'SMK-L1BVAR01', %L, 'Cliente Teste', 'c@smkon.test', '11999999999',
    '{"postalCode":"01001000"}'::jsonb, %L::jsonb)$$, :'org_a', :'tok',
    json_build_array(json_build_object('product_id', :'prod_v', 'quantity', 1))::text),
  'variant_required', '4a produto com variação exige variant_id');
select tests.throws(
  format($$select public.store_create_order(%L, 'SMK-L1BVAR02', %L, 'Cliente Teste', 'c@smkon.test', '11999999999',
    '{"postalCode":"01001000"}'::jsonb, %L::jsonb)$$, :'org_a', :'tok',
    json_build_array(json_build_object('product_id', :'prod_s', 'variant_id', :'var_pm', 'quantity', 1))::text),
  'variant_unavailable', '4b variação de outro produto é recusada');
select tests.throws(
  format($$select public.store_create_order(%L, 'SMK-L1BVAR03', %L, 'Cliente Teste', 'c@smkon.test', '11999999999',
    '{"postalCode":"01001000"}'::jsonb, %L::jsonb)$$, :'org_a', :'tok',
    json_build_array(json_build_object('product_id', :'prod_v', 'variant_id', :'var_pg', 'quantity', 2))::text),
  'insufficient_stock', '4c estoque da variação (1) vale, não o do produto (6)');

select public.store_create_order(:'org_a', 'SMK-L1BVAR04', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(
    json_build_object('product_id', :'prod_v', 'variant_id', :'var_pg', 'quantity', 1),
    json_build_object('product_id', :'prod_v', 'variant_id', :'var_pm', 'quantity', 2),
    json_build_object('product_id', :'prod_s', 'quantity', 1),
    json_build_object('product_id', :'prod_d', 'quantity', 1)
  )::jsonb, null, 1500) as order_result \gset
select (:'order_result'::jsonb->>'order_id') as order_id \gset

select tests.ok((:'order_result'::jsonb->>'subtotal_cents')::int = 8500 + 2 * 8000 + 3000 + 9900,
  '4d subtotal usa o preço da variação (G: 85,00) e o do produto quando a variação não tem preço');
select tests.ok(
  (select stock_quantity from public.product_variants where id = :'var_pg') = 0
  and (select stock_quantity from public.product_variants where id = :'var_pm') = 1
  and (select stock_quantity from public.products where id = :'prod_v') = 3
  and (select stock_quantity from public.products where id = :'prod_s') = 4,
  '4e baixa no estoque da variação; total do produto recalculado; produto simples como antes');
select tests.ok(
  (select variant_label from public.store_order_items where order_id = :'order_id' and variant_id = :'var_pg') = 'Cor: Preto · Tamanho: G'
  and (select sku from public.store_order_items where order_id = :'order_id' and variant_id = :'var_pg') = 'CAM-P-G'
  and (select unit_price_cents from public.store_order_items where order_id = :'order_id' and variant_id = :'var_pg') = 8500
  and (select sku from public.store_order_items where order_id = :'order_id' and product_id = :'prod_s') is null,
  '4f item guarda variação, rótulo, SKU e preço cobrado');

-- 5. Avaliação: só depois do pagamento e, no físico, da entrega
select oi.id as item_v from public.store_order_items oi where oi.order_id = :'order_id' and oi.variant_id = :'var_pg' \gset
select oi.id as item_d from public.store_order_items oi where oi.order_id = :'order_id' and oi.product_id = :'prod_d' \gset

select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 5, null, 'Tecido muito bom, caimento certo.', 'Ana')$$, :'tok', :'item_d'),
  'review_not_allowed_yet', '5a pedido sem pagamento não avalia');

select public.store_confirm_payment(:'order_id', 'mercado_pago', 'mp-l1b-1', 'approved', 'pix', null, 0, null, '[]'::jsonb);

select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 5, null, 'Tecido muito bom, caimento certo.', 'Ana')$$, :'tok2', :'item_d'),
  'order_not_found', '5b token errado é tratado como pedido inexistente');
select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 5, null, 'Tecido muito bom, caimento certo.', 'Ana')$$, :'tok', :'item_v'),
  'review_not_allowed_yet', '5c item físico pago mas não entregue ainda não avalia');
select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 6, null, 'Tecido muito bom, caimento certo.', 'Ana')$$, :'tok', :'item_d'),
  'review_invalid', '5d nota fora de 1–5 é recusada');
select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 4, null, 'curto', 'Ana')$$, :'tok', :'item_d'),
  'review_invalid', '5e texto com menos de 10 caracteres é recusado');

select public.store_submit_review('SMK-L1BVAR04', :'tok', :'item_d', 4, 'Direto ao ponto', 'Aulas curtas e objetivas, valeu o preço.', 'Ana') ->> 'status' as review_status \gset
select tests.ok(:'review_status' = 'pending', '5f digital pago avalia e a avaliação entra pendente');
select tests.throws(
  format($$select public.store_submit_review('SMK-L1BVAR04', %L, %L, 5, null, 'Segunda avaliação do mesmo item.', 'Ana')$$, :'tok', :'item_d'),
  'review_already_submitted', '5g uma avaliação por item comprado');

update public.store_orders set status = 'delivered', shipping_status = 'delivered' where id = :'order_id';
select public.store_submit_review('SMK-L1BVAR04', :'tok', :'item_v', 5, null, 'Chegou rápido e o tamanho G veste bem.', 'Bruno') ->> 'status' as review_status_v \gset
select tests.ok(:'review_status_v' = 'pending', '5h físico entregue avalia');

-- 6. Moderação pelo painel
set local role authenticated;
select tests.login(:'viewer_a');
update public.product_reviews set status = 'approved' where order_item_id = :'item_d';
select tests.ok((select count(*) from public.product_reviews where status = 'approved') = 0, '6a viewer não aprova (RLS filtra o update)');
select tests.login(:'owner_a');
update public.product_reviews set status = 'approved' where order_item_id = :'item_d';
select tests.ok(
  (select moderated_by from public.product_reviews where order_item_id = :'item_d') = :'owner_a'::uuid
  and (select moderated_at from public.product_reviews where order_item_id = :'item_d') is not null,
  '6b owner aprova e fica registrado quem e quando');
select tests.throws(
  format($$update public.product_reviews set body = 'Texto reescrito pelo painel.' where order_item_id = %L$$, :'item_d'),
  '42501', '6c painel não reescreve o texto do cliente');
select tests.login(:'owner_b');
select tests.ok((select count(*) from public.product_reviews) = 0, '6d outra organização não vê as avaliações');
reset role;
select tests.throws(
  format($$update public.product_reviews set rating = 1 where order_item_id = %L$$, :'item_d'),
  'review_content_immutable', '6e nem o servidor altera a nota depois de enviada');

-- 7. Cancelamento devolve estoque à variação
select public.store_create_order(:'org_a', 'SMK-L1BVAR05', :'tok', 'Cliente Teste', 'c@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_v', 'variant_id', :'var_pm', 'quantity', 1))::jsonb) ->> 'order_id' as order2 \gset
select tests.ok((select stock_quantity from public.product_variants where id = :'var_pm') = 0, '7a reserva baixou a variação');
select public.store_confirm_payment(:'order2', 'mercado_pago', 'mp-l1b-2', 'cancelled', 'pix', null, 0, null, '[]'::jsonb);
select tests.ok(
  (select stock_quantity from public.product_variants where id = :'var_pm') = 1
  and (select stock_quantity from public.products where id = :'prod_v') = 3,
  '7b cancelamento devolve à variação e o total do produto acompanha');

rollback;

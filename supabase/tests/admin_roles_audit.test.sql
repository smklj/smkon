-- Painel A2: papéis com permissão por ação (RLS e funções) e trilha de auditoria consultável.
\set ON_ERROR_STOP 1
\set owner_a 'a2000000-0000-4000-8000-00000000000a'
\set admin_a 'a2000000-0000-4000-8000-0000000000a2'
\set editor_a 'a2000000-0000-4000-8000-0000000000a3'
\set support_a 'a2000000-0000-4000-8000-0000000000a4'
\set finance_a 'a2000000-0000-4000-8000-0000000000a5'
\set viewer_a 'a2000000-0000-4000-8000-0000000000a6'
\set owner_b 'b2000000-0000-4000-8000-00000000000b'
\set prod_s 'a2000000-0000-4000-8000-0000000000f1'
\set tok 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'
begin;

select tests.create_user(:'owner_a', 'owner-a-a2@smkon.test');
select tests.create_user(:'admin_a', 'admin-a-a2@smkon.test');
select tests.create_user(:'editor_a', 'editor-a-a2@smkon.test');
select tests.create_user(:'support_a', 'support-a-a2@smkon.test');
select tests.create_user(:'finance_a', 'finance-a-a2@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-a2@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-a2@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;

-- 1. Papéis novos no banco
insert into public.organization_members (organization_id, user_id, role) values
  (:'org_a', :'admin_a', 'admin'),
  (:'org_a', :'editor_a', 'analyst'),
  (:'org_a', :'support_a', 'support'),
  (:'org_a', :'finance_a', 'finance'),
  (:'org_a', :'viewer_a', 'viewer');
select tests.ok(
  (select count(*) from public.organization_members where organization_id = :'org_a') = 6,
  '1a membros aceitam support (Atendente) e finance (Financeiro)');
select tests.throws(
  format($$insert into public.organization_members (organization_id, user_id, role) values (%L, %L, 'superuser')$$,
    :'org_b', :'owner_a'),
  'organization_members_role_check', '1b papel fora da lista é recusado');

-- 2. Matriz de permissões: semeada e só leitura (29 do Painel A2 + 8 da Central de Suporte OS 01 = 37)
select tests.ok((select count(*) from public.role_permissions) = 37, '2a matriz com 37 pares (espelho do TS)');
select tests.ok(
  not exists (select 1 from public.role_permissions where role = 'viewer')
  and not exists (select 1 from public.role_permissions where role = 'admin' and permission = 'members.manage'),
  '2b leitor sem permissão; administrador não muda papéis');
select tests.throws(
  $$insert into public.role_permissions (role, permission) values ('viewer', 'store.orders.read')$$,
  'append-only', '2c matriz não muda fora de migration (nem com privilégio de dono da tabela)');
select tests.ok(
  has_table_privilege('authenticated', 'public.role_permissions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.role_permissions', 'INSERT')
  and not has_function_privilege('anon', 'public.member_can(uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.user_can(uuid,uuid,text)', 'execute')
  and has_function_privilege('service_role', 'public.user_can(uuid,uuid,text)', 'execute'),
  '2d sessão lê a matriz e pergunta member_can; user_can só no servidor');

set local role authenticated;
select tests.login(:'support_a');
select tests.ok(
  public.member_can(:'org_a', 'store.orders.update') and not public.member_can(:'org_a', 'store.revenue.read')
  and not public.member_can(:'org_b', 'store.orders.read'),
  '2e atendente muda pedido, não vê receita, nada em outra organização');
select tests.login(:'finance_a');
select tests.ok(
  public.member_can(:'org_a', 'store.revenue.read') and not public.member_can(:'org_a', 'store.orders.update'),
  '2f financeiro vê receita e não muda pedido');
reset role;

-- 3. Pedidos da loja por permissão
insert into public.products (id, organization_id, created_by, name, source, type, price_cents, status, revenue_domain,
  slug, fulfillment_mode, is_published_in_store, stock_quantity, track_inventory, variant_option_names)
values (:'prod_s', :'org_a', :'owner_a', 'Caneca A2', 'smkon_store', 'physical', 3000, 'active', 'owned_sales',
  'caneca-a2', 'internal_physical', true, 9, true, '{}');

select public.store_create_order(:'org_a', 'SMK-A2PED0001', :'tok', 'Cliente A2', 'cliente-a2@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_s', 'quantity', 1))::jsonb) ->> 'order_id' as order1 \gset
select public.store_create_order(:'org_a', 'SMK-A2PED0002', :'tok', 'Cliente A2', 'cliente-a2@smkon.test', '11999999999',
  '{"postalCode":"01001000"}'::jsonb,
  json_build_array(json_build_object('product_id', :'prod_s', 'quantity', 1))::jsonb) ->> 'order_id' as order2 \gset
select public.store_confirm_payment(:'order2', 'mercado_pago', 'mp-a2-2', 'approved', 'pix', null, 0, null, '[]'::jsonb);

set local role authenticated;
select tests.login(:'viewer_a');
select tests.ok((select count(*) from public.store_orders) = 0, '3a leitor não lê pedidos');
select tests.throws(format($$select * from public.store_admin_list_orders(%L)$$, :'org_a'), 'forbidden', '3a2 leitor não lista pedidos');
select tests.throws(format($$select * from public.store_admin_order_summary(%L)$$, :'org_a'), 'forbidden', '3a3 leitor não vê resumo');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'cancelled', 'Cliente desistiu da compra')$$, :'order1'),
  'forbidden', '3b leitor não muda status');

select tests.login(:'editor_a');
select tests.ok((select count(*) from public.store_orders) = 0, '3c editor não lê pedidos');
select tests.ok(not public.member_can(:'org_a', 'store.products.write'), '3c2 editor (analyst) não ganhou o catálogo da loja');

select tests.login(:'finance_a');
select tests.ok((select count(*) from public.store_orders) = 0,
  '3d financeiro NÃO lê a linha do pedido direto (nome, e-mail, telefone, endereço)');
select tests.ok(
  (select count(*) from public.store_admin_list_orders(:'org_a')) = 2
  and not exists (select 1 from public.store_admin_list_orders(:'org_a') where customer_email is not null or customer_name is not null),
  '3d2 financeiro lista pedidos pela função, sem dados do cliente');
select tests.ok((select total_orders from public.store_admin_order_summary(:'org_a')) = 2, '3d3 resumo do financeiro conta todos os pedidos');
select tests.ok((select count(*) from public.store_payments) >= 1, '3e financeiro lê pagamentos');
select tests.ok(
  (select approved_revenue_cents from public.store_admin_order_summary(:'org_a')) > 0,
  '3f financeiro vê a receita aprovada no resumo');
select tests.throws(
  format($$select public.store_admin_update_order(%L, 'preparing')$$, :'order2'),
  'forbidden', '3g financeiro não muda status');

select tests.login(:'support_a');
select tests.ok((select count(*) from public.store_orders where organization_id = :'org_a') = 2, '3h atendente lê pedidos');
select tests.ok(
  (select count(*) from public.store_admin_list_orders(:'org_a') where customer_email = 'cliente-a2@smkon.test') = 2,
  '3h2 atendente vê o e-mail do cliente na lista');
select tests.throws(
  format($$insert into public.store_shipment_events (organization_id, order_id, status, description) values (%L, %L, 'delivered', 'forjado')$$,
    :'org_a', :'order2'),
  '42501', '3h3 atendente não grava evento de envio direto (só pela função)');
select tests.ok((select count(*) from public.store_payments) = 0, '3i atendente não lê pagamentos');
select tests.ok(
  (select approved_revenue_cents from public.store_admin_order_summary(:'org_a')) is null
  and (select approved_orders from public.store_admin_order_summary(:'org_a')) = 1,
  '3j resumo do atendente: contagens sim, receita não (nula)');
select tests.ok(
  (public.store_admin_update_order(:'order2', 'preparing') ->> 'status') = 'preparing',
  '3k atendente põe pedido pago em separação');
select tests.throws(
  $$insert into public.store_coupons (organization_id, code, discount_type, discount_value) values
    ((select organization_id from public.organization_members where user_id = auth.uid() limit 1), 'ATEND10', 'percent', 10)$$,
  'row-level security', '3l atendente não cria cupom');

select tests.login(:'owner_a');
insert into public.store_coupons (organization_id, code, discount_type, discount_value, created_by)
values (:'org_a', 'DONO10', 'percent', 10, :'owner_a');
select tests.ok((select count(*) from public.store_coupons where code = 'DONO10') = 1, '3m dono cria cupom');
reset role;

-- 4. Membros e convites com os papéis novos
set local role authenticated;
select tests.login(:'owner_a');
select tests.ok(
  (select member_role from public.change_member_role(:'org_a', :'viewer_a', 'finance')) = 'finance',
  '4a dono muda leitor para financeiro');
select tests.ok(
  (select created from public.create_invitation(:'org_a', 'novo-atendente@smkon.test', 'support', repeat('a', 64))),
  '4b convite para atendente');
select tests.login(:'admin_a');
select tests.ok(
  (select created from public.create_invitation(:'org_a', 'novo-fin@smkon.test', 'finance', repeat('b', 64))),
  '4c administrador convida financeiro');
select tests.throws(
  format($$select * from public.change_member_role(%L, %L, 'viewer')$$, :'org_a', :'viewer_a'),
  'forbidden', '4d administrador não muda papel');
select tests.login(:'support_a');
select tests.throws(
  format($$select * from public.create_invitation(%L, 'x@smkon.test', 'viewer', %L)$$, :'org_a', repeat('c', 64)),
  'forbidden', '4e atendente não convida');
select tests.login(:'owner_a');
select tests.ok(
  (select member_role from public.change_member_role(:'org_a', :'viewer_a', 'viewer')) = 'viewer',
  '4f dono devolve o papel de leitor');
reset role;

-- 5. Credencial: só metadados, com autor
set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select tests.throws(
  format($$select public.admin_set_metricool_credentials(%L, %L, 'blog-1', %L, '{"v":1}'::jsonb)$$,
    :'org_a', :'support_a', repeat('e', 64)),
  'forbidden', '5a atendente não troca credencial (conferido no banco)');
select public.admin_set_metricool_credentials(:'org_a', :'admin_a', 'blog-1', repeat('e', 64), '{"v":1,"ct":"cifra"}'::jsonb);
select public.admin_set_metricool_credentials(:'org_a', :'owner_a', 'blog-1', repeat('f', 64), '{"v":1,"ct":"outra"}'::jsonb);
update public.metricool_credentials set last_synced_at = now() where organization_id = :'org_a';
-- Escrita do servidor informa o autor pelo cabeçalho (PostgREST: request.headers).
select set_config('request.headers', json_build_object('x-smkon-actor', :'editor_a')::text, true);
update public.products set name = 'Caneca A2 editada' where id = :'prod_s';
reset role;
select tests.ok(
  (select actor_id from public.audit_log where table_name = 'products' and action = 'UPDATE' order by id desc limit 1)
    = :'editor_a'::uuid,
  '5e edição com service role registra o autor do cabeçalho');
-- Sessão comum não escolhe o autor: o cabeçalho é ignorado, vale auth.uid().
set local role authenticated;
select tests.login(:'owner_a');
select set_config('request.headers', json_build_object('x-smkon-actor', :'editor_a')::text, true);
update public.store_coupons set description = 'Cupom do dono' where code = 'DONO10';
select set_config('request.headers', '', true);
reset role;
select tests.ok(
  (select actor_id from public.audit_log where table_name = 'store_coupons' and action = 'UPDATE' order by id desc limit 1)
    = :'owner_a'::uuid,
  '5f sessão comum não forja o autor pelo cabeçalho');

select tests.ok(
  (select count(*) from public.audit_log where table_name = 'metricool_credentials' and organization_id = :'org_a') = 2,
  '5b conexão e troca registradas; sincronização não é troca');
select tests.ok(
  (select actor_id from public.audit_log where table_name = 'metricool_credentials' and action = 'CREDENTIAL'
    order by id limit 1) = :'admin_a'::uuid
  and (select new_data ->> 'operation' from public.audit_log where table_name = 'metricool_credentials'
    order by id limit 1) = 'connected'
  and (select new_data -> 'fields' from public.audit_log where table_name = 'metricool_credentials'
    order by id desc limit 1) = '["user_token_hash", "encrypted_token"]'::jsonb,
  '5c autor, operação e nomes dos campos trocados');
select tests.ok(
  not exists (
    select 1 from public.audit_log
    where table_name = 'metricool_credentials'
      and (new_data::text like '%eeee%' or new_data::text like '%cifra%' or new_data::text like '%ffff%'
        or old_data is not null)
  ),
  '5d nenhum hash, cifra ou valor vai para a trilha');

-- 6. Consulta da trilha
set local role authenticated;
select tests.login(:'owner_a');
select tests.ok(
  exists (
    select 1 from public.admin_list_audit(:'org_a', p_kind => 'status')
    where table_name = 'store_orders' and actor_email = 'support-a-a2@smkon.test' and actor_role = 'support'
  ),
  '6a dono vê a mudança de status com o e-mail e o papel de quem fez');
select tests.ok(
  exists (select 1 from public.admin_list_audit(:'org_a', p_kind => 'credential') where actor_email = 'admin-a-a2@smkon.test')
  and not exists (select 1 from public.admin_list_audit(:'org_a', p_kind => 'credential') where action <> 'CREDENTIAL'),
  '6b filtro de credencial');
select tests.ok(
  not exists (select 1 from public.admin_list_audit(:'org_a', p_kind => 'update') where table_name = 'store_orders'
    and (old_data ->> 'status') is distinct from (new_data ->> 'status')),
  '6c "edição" não repete mudança de status');
select tests.ok(
  (select count(*) from public.admin_list_audit(:'org_a', p_limit => 2)) = 2
  and (select min(id) from public.admin_list_audit(:'org_a', p_limit => 2))
      > (select max(id) from public.admin_list_audit(:'org_a', p_before_id => (select min(id) from public.admin_list_audit(:'org_a', p_limit => 2)), p_limit => 2)),
  '6d paginação por id sem repetir linha');
select tests.ok(
  exists (select 1 from public.admin_list_audit(:'org_a', p_table => 'store_coupons', p_kind => 'create')),
  '6e criação de cupom na trilha (gatilho novo)');
select tests.ok(
  not exists (select 1 from public.admin_list_audit(:'org_a') where new_data::text like '%owner-b-a2%'),
  '6f nada de outra organização');
select tests.throws(
  format($$select * from public.admin_list_audit(%L, p_kind => 'drop table')$$, :'org_a'),
  'audit_filter_invalid', '6g filtro inválido é recusado');
select tests.throws(
  format($$select * from public.admin_list_audit(%L, p_from => now(), p_to => now() - interval '1 day')$$, :'org_a'),
  'audit_filter_invalid', '6h período invertido é recusado');

select tests.login(:'finance_a');
select tests.ok(
  exists (select 1 from public.admin_list_audit(:'org_a') where table_name = 'store_orders')
  and not exists (select 1 from public.admin_list_audit(:'org_a') where table_name not in
    ('sales_orders', 'sales_order_adjustments', 'affiliate_conversions', 'financial_ledger_entries', 'store_orders'))
  and not exists (select 1 from public.admin_list_audit(:'org_a') where actor_email is not null),
  '6i financeiro vê só a trilha financeira, sem e-mail de colega');
select tests.ok(
  (select count(*) from public.audit_log where table_name = 'products') = 0
  and (select count(*) from public.audit_log where table_name = 'store_orders') > 0,
  '6j RLS da trilha também restringe a leitura direta do financeiro');

select tests.login(:'support_a');
select tests.throws(format($$select * from public.admin_list_audit(%L)$$, :'org_a'), 'forbidden', '6k atendente não consulta a trilha');
select tests.ok((select count(*) from public.audit_log) = 0, '6l atendente não lê a trilha direto');
select tests.login(:'owner_b');
select tests.throws(format($$select * from public.admin_list_audit(%L)$$, :'org_a'), 'forbidden', '6m outra organização não consulta');
reset role;

-- 7. Redação
select tests.ok(
  public.audit_redact('{"customer_email":"a@b.c","status":"paid","nested":{"user_token_hash":"x","name":"Caneca"}}'::jsonb)
    = '{"customer_email":"[oculto]","status":"paid","nested":{"user_token_hash":"[oculto]","name":"Caneca"}}'::jsonb
  and public.audit_redact('{"content_hash":"abc","token":"x"}'::jsonb) = '{"content_hash":"abc","token":"[oculto]"}'::jsonb,
  '7a e-mail e hash ocultos, inclusive aninhados; nome de produto e content_hash ficam');

rollback;

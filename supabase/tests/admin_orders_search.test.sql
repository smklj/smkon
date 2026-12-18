-- Painel A3: página de pedidos (busca, filtros, ordenação, total) por store_admin_search_orders.
\set ON_ERROR_STOP 1
\set owner_a 'a3000000-0000-4000-8000-00000000000a'
\set support_a 'a3000000-0000-4000-8000-0000000000a4'
\set finance_a 'a3000000-0000-4000-8000-0000000000a5'
\set viewer_a 'a3000000-0000-4000-8000-0000000000a3'
\set owner_b 'b3000000-0000-4000-8000-00000000000b'
\set h 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'
begin;

select tests.create_user(:'owner_a', 'owner-a-a3@smkon.test');
select tests.create_user(:'support_a', 'support-a-a3@smkon.test');
select tests.create_user(:'finance_a', 'finance-a-a3@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-a3@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-a3@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (:'org_a', :'support_a', 'support'),
  (:'org_a', :'finance_a', 'finance'),
  (:'org_a', :'viewer_a', 'viewer');

-- Seis pedidos na A (datas em UTC; 02/12 00:30 UTC = 01/12 21:30 em Brasília) e um na B.
insert into public.store_orders (organization_id, order_code, access_token_hash, customer_name, customer_email, customer_phone,
  has_physical_items, has_digital_items, status, payment_status, subtotal_cents, total_cents, created_at)
values
  (:'org_a', 'SMK-A3PED001', :'h', 'João da Silva', 'joao@smkon.test', '11999990001', true, false, 'pending_payment', 'pending', 5000, 5000, '2026-12-01 12:00:00+00'),
  (:'org_a', 'SMK-A3PED002', :'h', 'Maria Souza', 'maria@smkon.test', '11999990002', true, true, 'paid', 'approved', 12000, 12000, '2026-12-02 00:30:00+00'),
  (:'org_a', 'SMK-A3PED003', :'h', 'Ana_Percent', 'ana%teste@smkon.test', '11999990003', false, true, 'delivered', 'approved', 9900, 9900, '2026-12-03 12:00:00+00'),
  (:'org_a', 'SMK-A3PED004', :'h', 'Carlos Lima', 'carlos@smkon.test', '11999990004', true, false, 'shipped', 'approved', 30000, 30000, '2026-12-04 12:00:00+00'),
  (:'org_a', 'SMK-A3PED005', :'h', 'Beatriz Rocha', 'bia@smkon.test', '11999990005', false, true, 'cancelled', 'cancelled', 1500, 1500, '2026-12-05 12:00:00+00'),
  (:'org_a', 'SMK-A3PED006', :'h', 'Daniel Alves', 'daniel@smkon.test', '11999990006', true, false, 'preparing', 'approved', 30000, 30000, '2026-12-06 12:00:00+00'),
  (:'org_b', 'SMK-A3PEDB01', :'h', 'Cliente B', 'joao@outra.test', '11999990099', true, false, 'paid', 'approved', 7000, 7000, '2026-12-03 12:00:00+00');

-- Ajuda de leitura: códigos da página na ordem devolvida.
create or replace function pg_temp.codes(p jsonb) returns text language sql as $$
  select string_agg(r ->> 'order_code', ',' order by ord) from jsonb_array_elements(p -> 'rows') with ordinality as t(r, ord)
$$;

set local role authenticated;

-- 1. Dono: padrão, total e paginação
select tests.login(:'owner_a');
select tests.ok(
  (public.store_admin_search_orders(:'org_a') ->> 'total')::int = 6
  and pg_temp.codes(public.store_admin_search_orders(:'org_a')) = 'SMK-A3PED006,SMK-A3PED005,SMK-A3PED004,SMK-A3PED003,SMK-A3PED002,SMK-A3PED001',
  '1a padrão: 6 pedidos da própria organização, mais recentes primeiro');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_limit => 2, p_offset => 2)) = 'SMK-A3PED004,SMK-A3PED003'
  and (public.store_admin_search_orders(:'org_a', p_limit => 2, p_offset => 2) ->> 'total')::int = 6,
  '1b página 2 de 2 em 2 mantém o total do filtro');
select tests.ok(
  jsonb_array_length(public.store_admin_search_orders(:'org_a', p_limit => 25, p_offset => 50) -> 'rows') = 0
  and (public.store_admin_search_orders(:'org_a', p_limit => 25, p_offset => 50) ->> 'total')::int = 6,
  '1c página além da última: sem linhas, mas com o total (o servidor volta para a última)');
select tests.ok(
  (public.store_admin_search_orders(:'org_a') -> 'rows' -> 0 ->> 'customer_email') = 'daniel@smkon.test'
  and (public.store_admin_search_orders(:'org_a') -> 'rows' -> 0) ? 'total_cents'
  and not ((public.store_admin_search_orders(:'org_a') -> 'rows' -> 0) ? 'access_token_hash')
  and not ((public.store_admin_search_orders(:'org_a') -> 'rows' -> 0) ? 'customer_phone')
  and ((public.store_admin_search_orders(:'org_a') -> 'rows' -> 0) ? 'refund_due_at'),
  '1d dono recebe nome/e-mail e marcador refund_due_at; hash de acesso e telefone nunca saem na lista');

-- 2. Ordenação
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_sort => 'total_cents', p_direction => 'desc'))
    = 'SMK-A3PED006,SMK-A3PED004,SMK-A3PED002,SMK-A3PED003,SMK-A3PED001,SMK-A3PED005',
  '2a total do maior para o menor; empate (300,00) desempata pelo mais recente');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_sort => 'order_code', p_direction => 'asc', p_limit => 2)) = 'SMK-A3PED001,SMK-A3PED002',
  '2b código de A a Z');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_sort => 'status', p_direction => 'asc'))
    = 'SMK-A3PED001,SMK-A3PED002,SMK-A3PED006,SMK-A3PED004,SMK-A3PED003,SMK-A3PED005',
  '2c status na ordem do ciclo de vida (aguardando → pago → separação → enviado → entregue → cancelado)');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_sort => 'created_at', p_direction => 'asc', p_limit => 1)) = 'SMK-A3PED001',
  '2d data do mais antigo para o mais novo');

-- 3. Filtros
select tests.ok((public.store_admin_search_orders(:'org_a', p_status => 'paid') ->> 'total')::int = 1, '3a filtro por status');
select tests.ok((public.store_admin_search_orders(:'org_a', p_payment_status => 'approved') ->> 'total')::int = 4, '3b filtro por pagamento');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_fulfillment => 'physical') ->> 'total')::int = 4
  and (public.store_admin_search_orders(:'org_a', p_fulfillment => 'digital') ->> 'total')::int = 2,
  '3c tipo: com envio físico (inclui o misto) e só digital');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_from => '2026-12-02 03:00:00+00', p_to => '2026-12-04 03:00:00+00'))
    = 'SMK-A3PED003',
  '3d período de 02/12 a 03/12 em Brasília: o pedido de 01/12 21:30 (BRT) fica fora');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_status => 'shipped', p_payment_status => 'approved', p_fulfillment => 'physical') ->> 'total')::int = 1,
  '3e filtros combinados');

-- 4. Busca
select tests.ok(pg_temp.codes(public.store_admin_search_orders(:'org_a', p_query => 'a3ped004')) = 'SMK-A3PED004', '4a código sem diferenciar maiúsculas');
select tests.ok(pg_temp.codes(public.store_admin_search_orders(:'org_a', p_query => '  joão ')) = 'SMK-A3PED001', '4b nome do cliente (com espaços nas pontas)');
select tests.ok(pg_temp.codes(public.store_admin_search_orders(:'org_a', p_query => 'maria@smkon')) = 'SMK-A3PED002', '4c e-mail do cliente');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_query => '%') ->> 'total')::int = 1
  and (public.store_admin_search_orders(:'org_a', p_query => '_') ->> 'total')::int = 1,
  '4d % e _ são literais (só o pedido que tem esses caracteres), não curinga');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_query => 'joao@outra') ->> 'total')::int = 0,
  '4e nunca acha pedido de outra organização');
select tests.ok(
  pg_temp.codes(public.store_admin_search_orders(:'org_a', p_query => 'JOAO')) = 'SMK-A3PED001'
  and pg_temp.codes(public.store_admin_search_orders(:'org_a', p_query => 'silva joão')) = 'SMK-A3PED001'
  and (public.store_admin_search_orders(:'org_a', p_query => 'silva maria') ->> 'total')::int = 0,
  '4f sem acento, sem maiúscula e por palavras em qualquer ordem (todas obrigatórias)');
select tests.ok(public.admin_search_fold('Conceição ÁGUA') = 'conceicao agua', '4g normalização de busca');

-- 5. Validação (segunda porta)
select tests.throws(format($$select public.store_admin_search_orders(%L, p_status => 'pago')$$, :'org_a'), 'invalid_filter', '5a status fora da lista');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_fulfillment => 'misto')$$, :'org_a'), 'invalid_filter', '5b tipo fora da lista');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_sort => 'customer_email')$$, :'org_a'), 'invalid_sort', '5c ordenar por coluna fora da lista');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_direction => 'up')$$, :'org_a'), 'invalid_sort', '5d sentido inválido');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_limit => 500)$$, :'org_a'), 'invalid_page', '5e mais de 100 por página');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_offset => -1)$$, :'org_a'), 'invalid_page', '5f offset negativo');
select tests.throws(format($$select public.store_admin_search_orders(%L, p_query => repeat('x', 101))$$, :'org_a'), 'invalid_query', '5g busca longa demais');
select tests.throws(
  format($$select public.store_admin_search_orders(%L, p_from => '2026-12-05', p_to => '2026-12-01')$$, :'org_a'),
  'invalid_period', '5h período invertido');

-- 6. Papéis
select tests.login(:'support_a');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_query => 'carlos') ->> 'total')::int = 1
  and (public.store_admin_search_orders(:'org_a', p_query => 'carlos') -> 'rows' -> 0 ->> 'customer_name') = 'Carlos Lima',
  '6a atendente busca por nome e vê o cliente');
select tests.login(:'finance_a');
select tests.ok(
  (public.store_admin_search_orders(:'org_a') ->> 'total')::int = 6
  and (public.store_admin_search_orders(:'org_a') -> 'rows' -> 0 -> 'customer_name') = 'null'::jsonb
  and (public.store_admin_search_orders(:'org_a') -> 'rows' -> 0 -> 'customer_email') = 'null'::jsonb,
  '6b financeiro lista todos os pedidos sem nome e e-mail');
select tests.ok(
  (public.store_admin_search_orders(:'org_a', p_query => 'maria@smkon') ->> 'total')::int = 0
  and (public.store_admin_search_orders(:'org_a', p_query => 'Carlos') ->> 'total')::int = 0
  and (public.store_admin_search_orders(:'org_a', p_query => 'A3PED002') ->> 'total')::int = 1,
  '6c financeiro só busca por código: nome/e-mail não revelam se a pessoa comprou');
select tests.login(:'viewer_a');
select tests.throws(format($$select public.store_admin_search_orders(%L)$$, :'org_a'), 'forbidden', '6d leitor não lista pedidos');
select tests.login(:'owner_b');
select tests.throws(format($$select public.store_admin_search_orders(%L)$$, :'org_a'), 'forbidden', '6e outra organização não lista');
select tests.ok((public.store_admin_search_orders(:'org_b') ->> 'total')::int = 1, '6f dono da B vê só o seu');
reset role;

set local role anon;
select tests.throws(format($$select public.store_admin_search_orders(%L)$$, :'org_a'), '42501', '6g anônimo não executa');
reset role;

rollback;

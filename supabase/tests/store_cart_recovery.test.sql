-- Loja L7: sacolas com lembrete por e-mail e saída permanente.
\set ON_ERROR_STOP 1
\set owner_a 'f7a00000-0000-4000-8000-00000000000a'
\set analyst_a 'f7000000-0000-4000-8000-0000000000a2'
\set owner_b 'f7b00000-0000-4000-8000-00000000000b'
\set order_a 'f7000000-0000-4000-8000-0000000000c1'
\set order_b 'f7000000-0000-4000-8000-0000000000c2'
\set rec_a 'f7000000-0000-4000-8000-0000000000e1'
\set tok 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
\set h1 '1111111111111111111111111111111111111111111111111111111111111111'
\set h2 '2222222222222222222222222222222222222222222222222222222222222222'
\set h3 '3333333333333333333333333333333333333333333333333333333333333333'
\set items '[{"productId":"f7000000-0000-4000-8000-0000000000f1","variantId":null,"quantity":1}]'
begin;

select tests.create_user(:'owner_a', 'owner-a-l7@smkon.test');
select tests.create_user(:'analyst_a', 'analyst-a-l7@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-l7@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'analyst_a', 'analyst');

insert into public.store_orders (id, organization_id, order_code, access_token_hash, customer_name, customer_email,
  customer_phone, subtotal_cents, total_cents)
values
  (:'order_a', :'org_a', 'SMK-L7REC001', :'tok', 'Cliente L7', 'c@smkon.test', '11999999999', 1000, 1000),
  (:'order_b', :'org_b', 'SMK-L7REC002', :'tok', 'Cliente L7', 'c@smkon.test', '11999999999', 1000, 1000);

-- 1. Estrutura
select tests.ok(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('store_cart_recoveries', 'store_cart_recovery_optouts')),
  '1a RLS ligada nas duas tabelas'
);
select tests.ok(
  not has_table_privilege('anon', 'public.store_cart_recoveries', 'select')
  and not has_table_privilege('anon', 'public.store_cart_recoveries', 'insert')
  and not has_table_privilege('authenticated', 'public.store_cart_recoveries', 'insert')
  and not has_table_privilege('authenticated', 'public.store_cart_recoveries', 'update')
  and not has_table_privilege('authenticated', 'public.store_cart_recovery_optouts', 'insert'),
  '1b anon não lê; ninguém além do servidor grava'
);
select tests.ok(
  has_table_privilege('service_role', 'public.store_cart_recovery_optouts', 'insert')
  and not has_table_privilege('service_role', 'public.store_cart_recovery_optouts', 'delete')
  and not has_table_privilege('service_role', 'public.store_cart_recovery_optouts', 'update'),
  '1c saída é permanente: o servidor não apaga nem altera'
);
select tests.ok(
  not has_function_privilege('authenticated', 'public.store_cart_recovery_purge(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.store_cart_recovery_purge(timestamptz)', 'execute'),
  '1d purga só pelo service_role'
);

-- 2. Gravação válida e restrições
insert into public.store_cart_recoveries (id, organization_id, email, customer_name, items, subtotal_cents,
  client_token_hash, next_reminder_at)
values (:'rec_a', :'org_a', 'c@smkon.test', 'Cliente', :'items'::jsonb, 1000, :'h1', now() + interval '1 hour');
select tests.ok((select count(*) from public.store_cart_recoveries where organization_id = :'org_a') = 1, '2a sacola válida gravada');

select tests.throws(
  format($$insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash, next_reminder_at)
    values (%L, 'C@Smkon.test', %L::jsonb, %L, now())$$, :'org_a', :'items', :'h2'),
  'store_cart_recoveries_email_check', '2b e-mail precisa estar normalizado'
);
select tests.throws(
  format($$insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash, next_reminder_at)
    values (%L, 'c@smkon.test', %L::jsonb, %L, now())$$, :'org_a', :'items', :'h2'),
  'store_cart_recoveries_org_email_key', '2c uma sacola por e-mail na mesma loja'
);
select tests.throws(
  format($$insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash, next_reminder_at)
    values (%L, 'd@smkon.test', '[]'::jsonb, %L, now())$$, :'org_a', :'h2'),
  'store_cart_recoveries_items_check', '2d sacola vazia não é guardada'
);
select tests.throws(
  format($$insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash)
    values (%L, 'd@smkon.test', %L::jsonb, %L)$$, :'org_a', :'items', :'h2'),
  'store_cart_recoveries_schedule', '2e ativa sem próximo horário é recusada'
);
select tests.throws(
  format($$update public.store_cart_recoveries set reminders_sent = 3 where id = %L$$, :'rec_a'),
  'store_cart_recoveries_reminders_sent_check', '2f no máximo 2 lembretes'
);
select tests.throws(
  format($$update public.store_cart_recoveries set status = 'converted', next_reminder_at = null, closed_at = now(),
    converted_order_id = %L where id = %L$$, :'order_b', :'rec_a'),
  'store_cart_recovery_org_mismatch', '2g pedido de outra organização não converte a sacola'
);
update public.store_cart_recoveries set status = 'converted', next_reminder_at = null, closed_at = now(),
  converted_order_id = :'order_a' where id = :'rec_a';
select tests.ok((select status from public.store_cart_recoveries where id = :'rec_a') = 'converted', '2h conversão com pedido da mesma organização');

-- 3. Saída permanente
insert into public.store_cart_recovery_optouts (organization_id, email) values (:'org_a', 'sair@smkon.test');
select tests.throws(
  format($$insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash, next_reminder_at)
    values (%L, 'sair@smkon.test', %L::jsonb, %L, now())$$, :'org_a', :'items', :'h3'),
  'store_cart_recovery_opted_out', '3a quem saiu não volta a ter sacola ativa'
);
insert into public.store_cart_recoveries (organization_id, email, items, client_token_hash, next_reminder_at)
values (:'org_b', 'sair@smkon.test', :'items'::jsonb, :'h3', now());
select tests.ok(exists (select 1 from public.store_cart_recoveries where organization_id = :'org_b' and email = 'sair@smkon.test'),
  '3b a saída vale só para a loja de onde a pessoa saiu');

-- 4. Leitura por papel
set local role authenticated;
select tests.login(:'owner_a');
select tests.ok((select count(*) from public.store_cart_recoveries) = 1
  and (select count(*) from public.store_cart_recovery_optouts) = 1, '4a owner lê só a própria organização');
select tests.login(:'analyst_a');
select tests.ok((select count(*) from public.store_cart_recoveries) = 0, '4b analista não lê e-mail de sacola');
select tests.login(:'owner_b');
select tests.ok((select count(*) from public.store_cart_recoveries) = 1
  and (select count(*) from public.store_cart_recovery_optouts) = 0, '4c owner da outra organização vê só a dela');
reset role;
set local role anon;
select tests.throws($$select count(*) from public.store_cart_recoveries$$, 'permission denied', '4d anônimo não lê');
reset role;

-- 5. Purga
select tests.throws($$select public.store_cart_recovery_purge(now() - interval '1 day')$$, 'store_cart_recovery_purge_too_recent', '5a purga recente é recusada');
update public.store_cart_recoveries set last_activity_at = now() - interval '40 days' where organization_id = :'org_b';
select tests.ok(public.store_cart_recovery_purge() = 1, '5b purga apaga a ativa parada há mais de 30 dias');
select tests.ok(exists (select 1 from public.store_cart_recoveries where id = :'rec_a'), '5c encerrada recente fica');
select tests.ok(exists (select 1 from public.store_cart_recovery_optouts where email = 'sair@smkon.test'), '5d a saída não é purgada');

rollback;

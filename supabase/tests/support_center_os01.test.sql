-- OS-01: testes de schema, bootstrap, isolamento multi-tenant, notas internas e timeline imutável.
\set ON_ERROR_STOP 1
\set sup_owner_a 'a0300000-0000-4000-8000-000000000001'
\set sup_owner_b 'b0300000-0000-4000-8000-000000000002'
\set sup_tok     'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
begin;

select tests.create_user(:'sup_owner_a', 'sup-a@smkon.test');
select tests.create_user(:'sup_owner_b', 'sup-b@smkon.test');

set local role authenticated;
select tests.login(:'sup_owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'sup_owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;

-- 1. Bootstrap cria 8 categorias e 5 departamentos idempotentemente
select public.support_bootstrap_workspace(:'org_a'::uuid);
select public.support_bootstrap_workspace(:'org_a'::uuid);

select tests.ok(
  (select count(*) from public.support_categories where organization_id = :'org_a') = 8
  and (select count(*) from public.support_departments where organization_id = :'org_a') = 5,
  '1a bootstrap cria exatamente 8 categorias e 5 departamentos sem duplicar'
);

-- 2. Cria ticket, nota interna e evento
insert into public.support_tickets (
  organization_id, protocol, access_token_hash, channel,
  customer_name, customer_email, category_slug, subject, description,
  sla_first_response_due_at, sla_resolution_due_at
) values (
  :'org_a', 'SMK-SUP-20261219-ABC12', :'sup_tok', 'web',
  'Maria Cliente', 'maria@cliente.test', 'pedidos', 'Dúvida sobre rastreio', 'Não recebi o código de rastreamento.',
  now() + interval '1 day', now() + interval '3 days'
) returning id as ticket_a \gset

insert into public.support_messages (organization_id, ticket_id, sender_type, sender_name, body, is_internal_note)
values (:'org_a', :'ticket_a', 'agent', 'Atendente', 'Nota confidencial da equipe', true);

insert into public.support_ticket_events (organization_id, ticket_id, event_type, actor_type, actor_name, detail)
values (:'org_a', :'ticket_a', 'ticket_created', 'customer', 'Maria Cliente', '{}'::jsonb);

-- 3. Cliente nunca pode inserir nota interna (check constraint)
select tests.throws(
  format($$insert into public.support_messages (organization_id, ticket_id, sender_type, sender_name, body, is_internal_note) values (%L, %L, 'customer', 'Maria', 'hack', true)$$, :'org_a', :'ticket_a'),
  '23514',
  '3a cliente não pode criar nota interna'
);

-- 4. Timeline é estritamente append-only
select tests.throws(
  format($$delete from public.support_ticket_events where ticket_id = %L$$, :'ticket_a'),
  '42501',
  '4a timeline support_ticket_events bloqueia DELETE'
);

-- 5. Isolamento multi-tenant via RLS (org B não vê ticket nem mensagem da org A)
set local role authenticated;
select tests.login(:'sup_owner_b');
select tests.ok(
  (select count(*) from public.support_tickets where id = :'ticket_a') = 0
  and (select count(*) from public.support_messages where ticket_id = :'ticket_a') = 0,
  '5a organização B não enxerga tickets nem mensagens da organização A'
);
reset role;

-- 6. Anon não possui privilégio direto nas tabelas
select tests.ok(
  not has_table_privilege('anon', 'public.support_tickets', 'SELECT')
  and not has_table_privilege('anon', 'public.support_messages', 'SELECT'),
  '6a anon não tem acesso direto às tabelas de suporte'
);

rollback;

-- SMKON Central de Suporte (OS 01): schema, RLS, isolamento multi-tenant, notas internas e imutabilidade.
\set ON_ERROR_STOP 1
\set sup_a '51000000-0000-4000-8000-000000000001'
\set sup_b '52000000-0000-4000-8000-000000000002'
\set viewer_a '53000000-0000-4000-8000-000000000003'
\set ticket_a '50000000-0000-4000-8000-000000000111'
\set event_a '50000000-0000-4000-8000-000000000222'
begin;

-- 1. Tabelas e RLS ativa
select tests.ok(
  (select relrowsecurity from pg_class where oid = 'public.support_tickets'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.support_ticket_internal_notes'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.support_ticket_events'::regclass),
  '1a tabelas de suporte existem com RLS ativa'
);

select tests.ok(
  not has_table_privilege('anon', 'public.support_tickets', 'SELECT')
  and not has_table_privilege('anon', 'public.support_ticket_internal_notes', 'SELECT'),
  '1b anon não tem acesso direto às tabelas de suporte'
);

-- 2. Fixtures: dois workspaces, um atendente em cada e um leitor no workspace A
select tests.create_user(:'sup_a', 'sup-a-os01@smkon.test');
select tests.create_user(:'sup_b', 'sup-b-os01@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-os01@smkon.test');

set local role authenticated;
select tests.login(:'sup_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'sup_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;

update public.organization_members set role = 'support' where organization_id = :'org_a' and user_id = :'sup_a';
update public.organization_members set role = 'support' where organization_id = :'org_b' and user_id = :'sup_b';
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', :'viewer_a', 'viewer');

-- 3. Bootstrap cria 8 categorias padrão
select public.support_bootstrap_defaults(:'org_a');
select tests.ok(
  (select count(*) from public.support_categories where organization_id = :'org_a') = 8,
  '2a bootstrap cria as 8 categorias iniciais'
);

insert into public.support_tickets (
  id, organization_id, protocol, customer_name, customer_email, category_slug, subject, description
) values (
  :'ticket_a', :'org_a', 'SUP-261219-AAA111', 'Cliente Alpha', 'alpha@cliente.test',
  'pedidos', 'Dúvida sobre entrega', 'Gostaria de saber o prazo de entrega do meu pedido.'
);

insert into public.support_ticket_internal_notes (
  organization_id, ticket_id, author_user_id, author_name, body
) values (
  :'org_a', :'ticket_a', :'sup_a', 'Atendente A', 'Nota estritamente interna de análise.'
);

insert into public.support_ticket_events (
  id, organization_id, ticket_id, event_type, actor_type, actor_name
) values (
  :'event_a', :'org_a', :'ticket_a', 'created', 'customer', 'Cliente Alpha'
);

-- 4. Imutabilidade da linha do tempo
select tests.throws(
  format($$delete from public.support_ticket_events where id = %L$$, :'event_a'),
  'append-only',
  '3a linha do tempo do ticket é imutável'
);

-- 5. Isolamento multi-tenant e por papel
set local role authenticated;
select tests.login(:'sup_a');
select tests.ok((select count(*) from public.support_tickets where id = :'ticket_a') = 1, '4a atendente A vê ticket do próprio tenant');
select tests.ok((select count(*) from public.support_ticket_internal_notes where ticket_id = :'ticket_a') = 1, '4b atendente A vê nota interna do próprio tenant');

select tests.login(:'sup_b');
select tests.ok((select count(*) from public.support_tickets where id = :'ticket_a') = 0, '4c atendente B não vê ticket do tenant A');
select tests.ok((select count(*) from public.support_ticket_internal_notes where ticket_id = :'ticket_a') = 0, '4d atendente B não vê nota interna do tenant A');

select tests.login(:'viewer_a');
select tests.ok((select count(*) from public.support_ticket_internal_notes where ticket_id = :'ticket_a') = 0, '4e leitor não vê notas internas');

rollback;

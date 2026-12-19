-- SMKON Central de Suporte (OS 01): schema, RLS, isolamento multi-tenant, notas internas e imutabilidade.
-- Executar contra banco Supabase local descartável após aplicar migrations (`supabase test db`).
begin;

select plan(16);

-- 1. Tabelas principais e RLS ativa
select has_table('public', 'support_tickets', 'support_tickets existe');
select has_table('public', 'support_ticket_messages', 'support_ticket_messages existe');
select has_table('public', 'support_ticket_internal_notes', 'support_ticket_internal_notes existe');
select has_table('public', 'support_ticket_events', 'support_ticket_events existe');
select has_table('public', 'support_articles', 'support_articles existe');
select has_table('public', 'support_incidents', 'support_incidents existe');

select ok((select relrowsecurity from pg_class where oid = 'public.support_tickets'::regclass), 'support_tickets tem RLS ativa');
select ok((select relrowsecurity from pg_class where oid = 'public.support_ticket_internal_notes'::regclass), 'support_ticket_internal_notes tem RLS ativa');

-- 2. Nenhum acesso anon direto
select ok(not has_table_privilege('anon', 'public.support_tickets', 'select'), 'anon não lê support_tickets');
select ok(not has_table_privilege('anon', 'public.support_ticket_internal_notes', 'select'), 'anon não lê notas internas');

-- 3. Fixtures: dois tenants, um atendente em cada e um leitor no tenant A
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('50000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'sup-a@smkon.test', '', now(), now(), now()),
  ('50000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'sup-b@smkon.test', '', now(), now(), now()),
  ('50000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'viewer-a@smkon.test', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.organizations (id, name, slug, created_by)
values
  ('50000000-0000-4000-8000-000000000011', 'Support Tenant A', 'sup-tenant-a', '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000022', 'Support Tenant B', 'sup-tenant-b', '50000000-0000-4000-8000-000000000002');

insert into public.organization_members (organization_id, user_id, role)
values
  ('50000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000001', 'support'),
  ('50000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000003', 'viewer'),
  ('50000000-0000-4000-8000-000000000022', '50000000-0000-4000-8000-000000000002', 'support');

-- 4. Bootstrap cria as 8 categorias padrão
select public.support_bootstrap_defaults('50000000-0000-4000-8000-000000000011');
select is(
  (select count(*)::integer from public.support_categories where organization_id = '50000000-0000-4000-8000-000000000011'),
  8,
  'bootstrap cria as 8 categorias iniciais'
);

insert into public.support_tickets (
  id, organization_id, protocol, customer_name, customer_email, category_slug, subject, description
) values (
  '50000000-0000-4000-8000-000000000111',
  '50000000-0000-4000-8000-000000000011',
  'SUP-261219-AAA111',
  'Cliente Alpha',
  'alpha@cliente.test',
  'pedidos',
  'Dúvida sobre entrega',
  'Gostaria de saber o prazo de entrega do meu pedido.'
);

insert into public.support_ticket_internal_notes (
  organization_id, ticket_id, author_user_id, author_name, body
) values (
  '50000000-0000-4000-8000-000000000011',
  '50000000-0000-4000-8000-000000000111',
  '50000000-0000-4000-8000-000000000001',
  'Atendente A',
  'Nota estritamente interna de análise.'
);

insert into public.support_ticket_events (
  id, organization_id, ticket_id, event_type, actor_type, actor_name
) values (
  '50000000-0000-4000-8000-000000000222',
  '50000000-0000-4000-8000-000000000011',
  '50000000-0000-4000-8000-000000000111',
  'created',
  'customer',
  'Cliente Alpha'
);

-- 5. Eventos são imutáveis
select throws_ok(
  $$delete from public.support_ticket_events where id = '50000000-0000-4000-8000-000000000222'$$,
  null,
  'support_ticket_events bloqueia exclusão (histórico imutável)'
);

-- 6. Atendente do Tenant A vê seu ticket e nota interna
set local role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select is((select count(*)::integer from public.support_tickets), 1, 'Atendente A vê o ticket do Tenant A');
select is((select count(*)::integer from public.support_ticket_internal_notes), 1, 'Atendente A vê a nota interna do Tenant A');

-- 7. Atendente do Tenant B NÃO vê ticket nem nota interna do Tenant A
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is((select count(*)::integer from public.support_tickets), 0, 'Atendente B não vê tickets do Tenant A');

-- 8. Leitor (viewer) do Tenant A NÃO vê notas internas
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select is((select count(*)::integer from public.support_ticket_internal_notes), 0, 'Viewer não lê notas internas');

select * from finish();
rollback;


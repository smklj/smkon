-- SMKON Ordem de Serviço 01 — Central de Atendimento Profissional.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- Schema completo, aditivo e idempotente para tickets, chat persistente, filas/departamentos,
-- atendentes/supervisores, SLA/horário comercial, presença/concorrência, respostas prontas,
-- base de conhecimento, incidentes, diagnóstico sanitizado, CSAT, QA e auditoria imutável.

begin;

-- ---------------------------------------------------------------------------
-- 1. Filas / Departamentos e Categorias iniciais (8 categorias OS-01 §6)
-- ---------------------------------------------------------------------------
create table if not exists public.support_departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]+$' and char_length(slug) between 2 and 60),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 300),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create table if not exists public.support_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]+$' and char_length(slug) between 2 and 60),
  name text not null check (char_length(trim(name)) between 2 and 80),
  department_id uuid references public.support_departments(id) on delete set null,
  default_priority text not null default 'normal' check (default_priority in ('low', 'normal', 'high', 'urgent')),
  requires_order_code boolean not null default false,
  captures_diagnostics boolean not null default false,
  is_active boolean not null default true,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, slug)
);

alter table public.support_categories
  add column if not exists department_id uuid references public.support_departments(id) on delete set null,
  add column if not exists captures_diagnostics boolean not null default false,
  add column if not exists position smallint not null default 0;

create index if not exists support_categories_org_pos_idx on public.support_categories (organization_id, position);

-- ---------------------------------------------------------------------------
-- 2. Atendentes, Supervisores e Disponibilidade
-- ---------------------------------------------------------------------------
create table if not exists public.support_agents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 2 and 100),
  support_role text not null default 'agent' check (support_role in ('agent', 'supervisor', 'admin')),
  department_slugs text[] not null default '{}'::text[],
  specialties text[] not null default '{}'::text[],
  max_concurrent_tickets integer not null default 15 check (max_concurrent_tickets between 1 and 200),
  availability_status text not null default 'offline' check (availability_status in ('online', 'busy', 'away', 'offline')),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

alter table public.support_agents
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists support_role text not null default 'agent' check (support_role in ('agent', 'supervisor', 'admin')),
  add column if not exists department_slugs text[] not null default '{}'::text[],
  add column if not exists availability_status text not null default 'offline' check (availability_status in ('online', 'busy', 'away', 'offline')),
  add column if not exists last_seen_at timestamptz;

create index if not exists support_agents_org_avail_idx on public.support_agents (organization_id, is_active, availability_status);

-- ---------------------------------------------------------------------------
-- 3. Configuração de SLA, Horário Comercial e Feriados
-- ---------------------------------------------------------------------------
create table if not exists public.support_sla_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  timezone text not null default 'America/Sao_Paulo',
  business_days smallint[] not null default '{1,2,3,4,5}'::smallint[],
  start_hour smallint not null default 9 check (start_hour between 0 and 23),
  end_hour smallint not null default 18 check (end_hour between 1 and 24 and end_hour > start_hour),
  first_response_business_hours integer not null default 9 check (first_response_business_hours between 1 and 240),
  resolution_business_hours integer not null default 27 check (resolution_business_hours between 1 and 720),
  holidays jsonb not null default '[]'::jsonb check (jsonb_typeof(holidays) = 'array'),
  auto_assign_enabled boolean not null default true,
  allow_customer_reopen_days integer not null default 7 check (allow_customer_reopen_days between 0 and 90),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. Gestão de Incidentes (múltiplos tickets relacionados)
-- ---------------------------------------------------------------------------
create table if not exists public.support_incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 4 and 160),
  description text not null check (char_length(trim(description)) between 4 and 4000),
  severity text not null default 'high' check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'investigating' check (status in ('investigating', 'identified', 'monitoring', 'resolved')),
  affected_category_slug text,
  public_notice text check (public_notice is null or char_length(public_notice) <= 600),
  show_public_banner boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.support_incidents
  add column if not exists description text not null default '',
  add column if not exists affected_category_slug text,
  add column if not exists public_notice text check (public_notice is null or char_length(public_notice) <= 600),
  add column if not exists show_public_banner boolean not null default false;

do $compat_incidents$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'support_incidents' and column_name = 'code'
  ) then
    execute $sql$
      alter table public.support_incidents
      alter column code set default ('INC-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)))
    $sql$;
  end if;
end;
$compat_incidents$;

create index if not exists support_incidents_org_status_idx on public.support_incidents (organization_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Tickets (7 status OS-01 §7, 4 prioridades, lock otimista e SLA)
-- ---------------------------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  protocol text not null unique check (protocol ~ '^SMK-SUP-[0-9]{8}-[A-Z0-9]{5,8}$'),
  access_token_hash text not null check (access_token_hash ~ '^[a-f0-9]{64}$'),
  channel text not null default 'web' check (channel in ('web', 'chat', 'email', 'whatsapp')),
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 160),
  customer_email text not null check (char_length(trim(customer_email)) between 5 and 200),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 40),
  customer_user_id uuid references auth.users(id) on delete set null,
  order_code text check (order_code is null or order_code ~ '^SMK-[A-Z0-9-]{4,24}$'),
  order_id uuid references public.store_orders(id) on delete set null,
  department_id uuid references public.support_departments(id) on delete set null,
  category_slug text not null default 'outros' check (char_length(category_slug) between 2 and 60),
  subject text not null check (char_length(trim(subject)) between 3 and 200),
  description text not null check (char_length(trim(description)) between 5 and 8000),
  status text not null default 'open' check (status in (
    'open', 'awaiting_agent', 'in_analysis', 'awaiting_customer', 'in_progress', 'resolved', 'closed'
  )),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_agent_id uuid references auth.users(id) on delete set null,
  incident_id uuid references public.support_incidents(id) on delete set null,
  related_ticket_id uuid references public.support_tickets(id) on delete set null,
  version integer not null default 1 check (version >= 1),
  sla_first_response_due_at timestamptz not null,
  sla_resolution_due_at timestamptz not null,
  first_human_response_at timestamptz,
  sla_paused_at timestamptz,
  sla_paused_seconds integer not null default 0 check (sla_paused_seconds >= 0),
  resolved_at timestamptz,
  closed_at timestamptz,
  reopened_count integer not null default 0 check (reopened_count >= 0),
  diagnostic_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.support_tickets
  add column if not exists access_token_hash text,
  add column if not exists order_id uuid references public.store_orders(id) on delete set null,
  add column if not exists department_id uuid references public.support_departments(id) on delete set null,
  add column if not exists assigned_agent_id uuid references auth.users(id) on delete set null,
  add column if not exists related_ticket_id uuid references public.support_tickets(id) on delete set null,
  add column if not exists sla_first_response_due_at timestamptz not null default (now() + interval '9 hours'),
  add column if not exists sla_resolution_due_at timestamptz not null default (now() + interval '27 hours'),
  add column if not exists first_human_response_at timestamptz,
  add column if not exists sla_paused_at timestamptz,
  add column if not exists sla_paused_seconds integer not null default 0,
  add column if not exists diagnostic_payload jsonb;

alter table public.support_tickets drop constraint if exists support_tickets_channel_check;
alter table public.support_tickets add constraint support_tickets_channel_check
  check (channel in ('web', 'web_center', 'chat', 'email', 'whatsapp'));

alter table public.support_tickets drop constraint if exists support_tickets_protocol_check;
alter table public.support_tickets add constraint support_tickets_protocol_check
  check (protocol ~ '^(SMK-SUP-[0-9]{8}-[A-Z0-9]{5,8}|SUP-[0-9]{6}-[A-Z0-9]{6})$');

alter table public.support_tickets drop constraint if exists support_tickets_status_check;
alter table public.support_tickets add constraint support_tickets_status_check
  check (status in ('open', 'awaiting_agent', 'waiting_support', 'in_analysis', 'awaiting_customer', 'waiting_customer', 'in_progress', 'resolved', 'closed'));

alter table public.support_tickets drop constraint if exists support_tickets_description_check;
alter table public.support_tickets add constraint support_tickets_description_check
  check (char_length(trim(description)) between 5 and 8000);

alter table public.support_tickets drop constraint if exists support_tickets_subject_check;
alter table public.support_tickets add constraint support_tickets_subject_check
  check (char_length(trim(subject)) between 3 and 200);

create index if not exists support_tickets_org_status_idx on public.support_tickets (organization_id, status, priority, created_at desc);
create index if not exists support_tickets_org_assigned_idx on public.support_tickets (organization_id, assigned_agent_id, status);
create index if not exists support_tickets_org_email_idx on public.support_tickets (organization_id, lower(customer_email));
create index if not exists support_tickets_order_idx on public.support_tickets (order_id);
create index if not exists support_tickets_incident_idx on public.support_tickets (incident_id);
create index if not exists support_tickets_sla_due_idx on public.support_tickets (organization_id, sla_first_response_due_at) where status not in ('resolved', 'closed');

-- ---------------------------------------------------------------------------
-- 6. Mensagens, Notas Internas (isoladas do cliente) e Anexos Privados
-- ---------------------------------------------------------------------------
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_type text not null check (sender_type in ('customer', 'agent', 'system')),
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_name text not null check (char_length(trim(sender_name)) between 1 and 160),
  body text not null check (char_length(trim(body)) between 1 and 8000),
  is_internal_note boolean not null default false,
  channel text not null default 'web' check (channel in ('web', 'chat', 'email', 'whatsapp')),
  created_at timestamptz not null default now(),
  check (sender_type <> 'customer' or is_internal_note = false)
);

create index if not exists support_messages_ticket_created_idx on public.support_messages (ticket_id, created_at asc);

create table if not exists public.support_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  message_id uuid references public.support_messages(id) on delete set null,
  storage_path text not null check (char_length(storage_path) between 3 and 500),
  file_name text not null check (char_length(trim(file_name)) between 1 and 200),
  mime_type text not null check (char_length(mime_type) between 3 and 120),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by_type text not null check (uploaded_by_type in ('customer', 'agent')),
  created_at timestamptz not null default now()
);

create index if not exists support_attachments_ticket_idx on public.support_attachments (ticket_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 7. Timeline Imutável (append-only) e Presença Anti-Colisão
-- ---------------------------------------------------------------------------
create table if not exists public.support_ticket_events (
  id bigserial primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 2 and 60),
  actor_type text not null check (actor_type in ('customer', 'agent', 'system')),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.support_ticket_events
  add column if not exists actor_user_id uuid references auth.users(id) on delete set null,
  add column if not exists detail jsonb not null default '{}'::jsonb;

alter table public.support_ticket_events drop constraint if exists support_ticket_events_event_type_check;
alter table public.support_ticket_events add constraint support_ticket_events_event_type_check
  check (char_length(event_type) between 2 and 60);

create index if not exists support_ticket_events_ticket_idx on public.support_ticket_events (ticket_id, created_at desc);

drop trigger if exists support_ticket_events_append_only on public.support_ticket_events;
create trigger support_ticket_events_append_only
  before update or delete on public.support_ticket_events
  for each row execute function public.reject_mutation();

create table if not exists public.support_ticket_presence (
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agent_name text not null,
  mode text not null default 'viewing' check (mode in ('viewing', 'typing')),
  last_ping_at timestamptz not null default now(),
  primary key (ticket_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 8. Respostas Prontas, Base de Conhecimento, CSAT e QA
-- ---------------------------------------------------------------------------
create table if not exists public.support_canned_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  shortcut text check (shortcut is null or shortcut ~ '^[a-z0-9_-]{2,40}$'),
  category_slug text,
  body text not null check (char_length(trim(body)) between 3 and 4000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, shortcut)
);

create table if not exists public.support_kb_articles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]+$' and char_length(slug) between 2 and 120),
  title text not null check (char_length(trim(title)) between 4 and 200),
  category_slug text not null default 'outros',
  body text not null check (char_length(trim(body)) between 10 and 20000),
  visibility text not null default 'public' check (visibility in ('public', 'internal')),
  is_published boolean not null default true,
  helpful_yes integer not null default 0 check (helpful_yes >= 0),
  helpful_no integer not null default 0 check (helpful_no >= 0),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create index if not exists support_kb_org_pub_idx on public.support_kb_articles (organization_id, visibility, is_published);

create table if not exists public.support_csat_ratings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null unique references public.support_tickets(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.support_qa_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  score smallint not null check (score between 1 and 5),
  checklist jsonb not null default '{}'::jsonb,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 9. RLS Estrito em Todas as Tabelas de Suporte (zero acesso anon direto)
-- ---------------------------------------------------------------------------
do $enable_support_rls$
declare
  v_table text;
  v_tables text[] := array[
    'support_departments', 'support_categories', 'support_agents', 'support_sla_config',
    'support_incidents', 'support_tickets', 'support_messages', 'support_attachments',
    'support_ticket_events', 'support_ticket_presence', 'support_canned_responses',
    'support_kb_articles', 'support_csat_ratings', 'support_qa_reviews'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
    execute format('grant select, insert, update, delete on public.%I to service_role', v_table);
    execute format('grant select on public.%I to authenticated', v_table);
    execute format('drop policy if exists "members read %s" on public.%I', v_table, v_table);
    execute format(
      'create policy "members read %s" on public.%I for select to authenticated using (exists (
        select 1 from public.organization_members m
        where m.organization_id = %I.organization_id
          and m.user_id = (select auth.uid())
      ))',
      v_table, v_table, v_table
    );
  end loop;
end;
$enable_support_rls$;

-- ---------------------------------------------------------------------------
-- 10. Auditoria automática das tabelas críticas de suporte
-- ---------------------------------------------------------------------------
drop trigger if exists audit_support_tickets on public.support_tickets;
create trigger audit_support_tickets
  after insert or update or delete on public.support_tickets
  for each row execute function public.audit_row_change();

drop trigger if exists audit_support_agents on public.support_agents;
create trigger audit_support_agents
  after insert or update or delete on public.support_agents
  for each row execute function public.audit_row_change();

drop trigger if exists audit_support_incidents on public.support_incidents;
create trigger audit_support_incidents
  after insert or update or delete on public.support_incidents
  for each row execute function public.audit_row_change();

drop trigger if exists audit_support_kb_articles on public.support_kb_articles;
create trigger audit_support_kb_articles
  after insert or update or delete on public.support_kb_articles
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- 11. Bootstrap idempotente das 8 categorias e 5 departamentos da OS-01
-- ---------------------------------------------------------------------------
create or replace function public.support_bootstrap_workspace(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept_geral uuid;
  v_dept_pedidos uuid;
  v_dept_pagamentos uuid;
  v_dept_tecnico uuid;
  v_dept_trocas uuid;
begin
  insert into public.support_sla_config (organization_id)
  values (p_organization_id)
  on conflict (organization_id) do nothing;

  insert into public.support_departments (organization_id, slug, name, description)
  values
    (p_organization_id, 'geral', 'Atendimento Geral', 'Dúvidas sobre produtos, cadastro, login e assuntos gerais.'),
    (p_organization_id, 'pedidos', 'Pedidos & Entregas', 'Acompanhamento de pedidos, prazos e logística.'),
    (p_organization_id, 'pagamentos', 'Pagamentos & Financeiro', 'PIX, cartão, boleto, confirmação e estornos.'),
    (p_organization_id, 'tecnico', 'Suporte Técnico', 'Erros no site, acesso digital e diagnóstico técnico.'),
    (p_organization_id, 'trocas', 'Trocas & Devoluções', 'Direito de arrependimento, garantia e trocas.')
  on conflict (organization_id, slug) do nothing;

  select id into v_dept_geral from public.support_departments where organization_id = p_organization_id and slug = 'geral';
  select id into v_dept_pedidos from public.support_departments where organization_id = p_organization_id and slug = 'pedidos';
  select id into v_dept_pagamentos from public.support_departments where organization_id = p_organization_id and slug = 'pagamentos';
  select id into v_dept_tecnico from public.support_departments where organization_id = p_organization_id and slug = 'tecnico';
  select id into v_dept_trocas from public.support_departments where organization_id = p_organization_id and slug = 'trocas';

  insert into public.support_categories (organization_id, slug, name, department_id, default_priority, requires_order_code, captures_diagnostics, position)
  values
    (p_organization_id, 'problemas-tecnicos', 'Problemas técnicos no site', v_dept_tecnico, 'high', false, true, 1),
    (p_organization_id, 'pedidos', 'Pedidos', v_dept_pedidos, 'normal', true, false, 2),
    (p_organization_id, 'pagamentos', 'Pagamentos', v_dept_pagamentos, 'high', true, false, 3),
    (p_organization_id, 'entregas', 'Entregas', v_dept_pedidos, 'normal', true, false, 4),
    (p_organization_id, 'cadastro-login', 'Cadastro e login', v_dept_geral, 'normal', false, true, 5),
    (p_organization_id, 'duvidas-produtos', 'Dúvidas sobre produtos', v_dept_geral, 'low', false, false, 6),
    (p_organization_id, 'trocas-devolucoes', 'Trocas e devoluções', v_dept_trocas, 'high', true, false, 7),
    (p_organization_id, 'outros', 'Outros', v_dept_geral, 'normal', false, false, 8)
  on conflict (organization_id, slug) do nothing;
end;
$$;

revoke all on function public.support_bootstrap_workspace(uuid) from public, anon, authenticated;
grant execute on function public.support_bootstrap_workspace(uuid) to service_role;

commit;

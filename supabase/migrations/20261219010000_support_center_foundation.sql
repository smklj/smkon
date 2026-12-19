-- SMKON Ordem de Serviço 01 — Central de Atendimento Profissional (Fundação + Operação + Inteligência).
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
-- Reutiliza: organizations, organization_members, role_permissions, member_can, user_can,
-- store_orders, audit_log, audit_row_change, reject_mutation.

begin;

-- ---------------------------------------------------------------------------
-- 1. Novas permissões granulares de suporte em public.role_permissions
-- ---------------------------------------------------------------------------
select set_config('smkon.role_permissions_seed', 'on', true);
-- seed:support_role_permissions:start
insert into public.role_permissions (role, permission) values
  ('owner', 'support.tickets.read'),
  ('owner', 'support.tickets.write'),
  ('owner', 'support.manage'),
  ('admin', 'support.tickets.read'),
  ('admin', 'support.tickets.write'),
  ('admin', 'support.manage'),
  ('support', 'support.tickets.read'),
  ('support', 'support.tickets.write')
on conflict (role, permission) do nothing;
-- seed:support_role_permissions:end
select set_config('smkon.role_permissions_seed', 'off', true);

-- ---------------------------------------------------------------------------
-- 2. Configurações da Central de Suporte (horários, feriados, roteamento)
-- ---------------------------------------------------------------------------
create table if not exists public.support_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  timezone text not null default 'America/Sao_Paulo' check (char_length(trim(timezone)) between 3 and 64),
  business_hours jsonb not null default '{
    "mon": {"enabled": true, "start": "09:00", "end": "18:00"},
    "tue": {"enabled": true, "start": "09:00", "end": "18:00"},
    "wed": {"enabled": true, "start": "09:00", "end": "18:00"},
    "thu": {"enabled": true, "start": "09:00", "end": "18:00"},
    "fri": {"enabled": true, "start": "09:00", "end": "18:00"},
    "sat": {"enabled": false, "start": "09:00", "end": "13:00"},
    "sun": {"enabled": false, "start": "09:00", "end": "13:00"}
  }'::jsonb check (jsonb_typeof(business_hours) = 'object'),
  holidays jsonb not null default '[]'::jsonb check (jsonb_typeof(holidays) = 'array'),
  out_of_hours_message text not null default 'Nosso atendimento humano funciona em dias úteis, das 09h às 18h (horário de Brasília). Você pode abrir seu ticket normalmente agora; nossa meta de primeira resposta humana é de até 1 dia útil (prazo estimado padrão de até 3 dias úteis).'
    check (char_length(out_of_hours_message) <= 1000),
  auto_routing_enabled boolean not null default true,
  first_response_target_business_days integer not null default 1 check (first_response_target_business_days between 1 and 10),
  standard_response_estimate_business_days integer not null default 3 check (standard_response_estimate_business_days between 1 and 30),
  allow_customer_reopen_days integer not null default 7 check (allow_customer_reopen_days between 0 and 90),
  retention_days integer not null default 365 check (retention_days between 30 and 3650),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. Filas e departamentos
-- ---------------------------------------------------------------------------
create table if not exists public.support_queues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug),
  unique (id, organization_id)
);

-- ---------------------------------------------------------------------------
-- 4. Categorias de atendimento
-- ---------------------------------------------------------------------------
create table if not exists public.support_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  default_queue_id uuid,
  default_priority text not null default 'normal' check (default_priority in ('low', 'normal', 'high', 'urgent')),
  first_response_sla_minutes integer not null default 540 check (first_response_sla_minutes between 15 and 43200),
  resolution_sla_minutes integer not null default 1620 check (resolution_sla_minutes between 30 and 129600),
  requires_order_code boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (default_queue_id, organization_id) references public.support_queues(id, organization_id) on delete set null (default_queue_id),
  unique (organization_id, slug),
  unique (id, organization_id)
);

-- ---------------------------------------------------------------------------
-- 5. Atendentes e supervisores (estende organization_members sem duplicar auth)
-- ---------------------------------------------------------------------------
create table if not exists public.support_agents (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 2 and 100),
  is_active boolean not null default true,
  is_available boolean not null default true,
  is_supervisor boolean not null default false,
  max_concurrent_tickets integer not null default 15 check (max_concurrent_tickets between 1 and 200),
  specialties text[] not null default '{}',
  queue_ids uuid[] not null default '{}',
  work_schedule jsonb not null default '{}'::jsonb check (jsonb_typeof(work_schedule) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 6. Regras de SLA e escalonamento
-- ---------------------------------------------------------------------------
create table if not exists public.support_sla_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 100),
  category_id uuid,
  priority text not null check (priority in ('low', 'normal', 'high', 'urgent')),
  first_response_minutes integer not null check (first_response_minutes between 15 and 43200),
  customer_update_minutes integer not null default 1080 check (customer_update_minutes between 15 and 43200),
  resolution_minutes integer not null check (resolution_minutes between 30 and 129600),
  escalate_after_minutes integer not null default 540 check (escalate_after_minutes between 15 and 43200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, organization_id) references public.support_categories(id, organization_id) on delete set null (category_id)
);

-- ---------------------------------------------------------------------------
-- 7. Gestão de incidentes
-- ---------------------------------------------------------------------------
create table if not exists public.support_incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  code text not null check (code ~ '^INC-[0-9]{6}-[A-Z0-9]{4,8}$'),
  title text not null check (char_length(trim(title)) between 3 and 160),
  summary text not null default '' check (char_length(summary) <= 4000),
  incident_type text not null default 'instability' check (incident_type in ('instability', 'payment_failure', 'access_issue', 'integration_error', 'order_processing', 'other')),
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'investigating' check (status in ('investigating', 'identified', 'monitoring', 'resolved', 'closed')),
  root_cause text not null default '' check (char_length(root_cause) <= 4000),
  resolution_notes text not null default '' check (char_length(resolution_notes) <= 4000),
  confirmed_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  closed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (id, organization_id)
);

-- ---------------------------------------------------------------------------
-- 8. Tickets de atendimento (núcleo multicanal com controle de concorrência)
-- ---------------------------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  protocol text not null check (protocol ~ '^SUP-[0-9]{6}-[A-Z0-9]{6}$'),
  channel text not null default 'web_center' check (channel in ('web_center', 'chat', 'email', 'whatsapp')),
  external_thread_id text check (external_thread_id is null or char_length(external_thread_id) <= 200),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 120),
  customer_user_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 120),
  customer_email text not null check (customer_email = lower(trim(customer_email)) and customer_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 32),
  order_code text check (order_code is null or order_code ~ '^SMK-[A-Z0-9-]{4,24}$'),
  category_id uuid,
  category_slug text not null default 'outros' check (char_length(trim(category_slug)) between 2 and 60),
  queue_id uuid,
  incident_id uuid,
  assigned_to uuid references auth.users(id) on delete set null,
  subject text not null check (char_length(trim(subject)) between 3 and 180),
  description text not null check (char_length(trim(description)) between 10 and 8000),
  status text not null default 'open' check (status in ('open', 'waiting_support', 'in_analysis', 'waiting_customer', 'in_progress', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  version integer not null default 1 check (version >= 1),
  active_viewer_id uuid references auth.users(id) on delete set null,
  active_viewer_at timestamptz,
  first_response_due_at timestamptz,
  resolution_due_at timestamptz,
  first_responded_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  reopened_count integer not null default 0 check (reopened_count >= 0),
  escalated_level integer not null default 0 check (escalated_level between 0 and 2),
  diagnostics jsonb not null default '{}'::jsonb check (jsonb_typeof(diagnostics) = 'object'),
  related_ticket_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, organization_id) references public.support_categories(id, organization_id) on delete set null (category_id),
  foreign key (queue_id, organization_id) references public.support_queues(id, organization_id) on delete set null (queue_id),
  foreign key (incident_id, organization_id) references public.support_incidents(id, organization_id) on delete set null (incident_id),
  unique (organization_id, protocol),
  unique (id, organization_id)
);

create unique index if not exists support_tickets_org_idempotency_uidx
  on public.support_tickets (organization_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists support_tickets_org_channel_thread_uidx
  on public.support_tickets (organization_id, channel, external_thread_id)
  where external_thread_id is not null;

-- ---------------------------------------------------------------------------
-- 9. Mensagens públicas do ticket (visíveis ao cliente e à equipe)
-- ---------------------------------------------------------------------------
create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null,
  sender_type text not null check (sender_type in ('customer', 'agent', 'system')),
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_name text not null check (char_length(trim(sender_name)) between 1 and 120),
  channel text not null default 'web_center' check (channel in ('web_center', 'chat', 'email', 'whatsapp')),
  body text not null check (char_length(trim(body)) between 1 and 8000),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 120),
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete cascade,
  unique (id, organization_id)
);

create unique index if not exists support_ticket_messages_idempotency_uidx
  on public.support_ticket_messages (organization_id, ticket_id, idempotency_key)
  where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- 10. Notas internas (TABELA ISOLADA — jamais exposta ao cliente)
-- ---------------------------------------------------------------------------
create table if not exists public.support_ticket_internal_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  author_name text not null check (char_length(trim(author_name)) between 1 and 120),
  note_type text not null default 'internal' check (note_type in ('internal', 'qa_review', 'escalation')),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- 11. Anexos privados do ticket (bucket support-attachments)
-- ---------------------------------------------------------------------------
create table if not exists public.support_ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null,
  message_id uuid,
  storage_path text not null check (char_length(trim(storage_path)) between 5 and 500),
  file_name text not null check (char_length(trim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by_type text not null check (uploaded_by_type in ('customer', 'agent')),
  uploaded_by_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete cascade,
  foreign key (message_id, organization_id) references public.support_ticket_messages(id, organization_id) on delete set null (message_id)
);

-- ---------------------------------------------------------------------------
-- 12. Linha do tempo e auditoria imutável do ticket
-- ---------------------------------------------------------------------------
create table if not exists public.support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null,
  event_type text not null check (event_type in (
    'created', 'message_customer', 'message_agent', 'internal_note',
    'status_changed', 'priority_changed', 'assigned', 'transferred',
    'escalated', 'attachment_added', 'incident_linked', 'reopened',
    'resolved', 'closed', 'csat_submitted', 'notification_sent', 'notification_failed'
  )),
  actor_type text not null check (actor_type in ('customer', 'agent', 'system')),
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null check (char_length(trim(actor_name)) between 1 and 120),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete cascade
);

create trigger support_ticket_events_immutable
  before update or delete on public.support_ticket_events
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------
-- 13. Respostas prontas (templates)
-- ---------------------------------------------------------------------------
create table if not exists public.support_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (char_length(trim(category)) between 2 and 60),
  title text not null check (char_length(trim(title)) between 2 and 120),
  body text not null check (char_length(trim(body)) between 5 and 6000),
  variables text[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 14. Base de conhecimento (somente artigos publicados/aprovados alimentam ajuda)
-- ---------------------------------------------------------------------------
create table if not exists public.support_articles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 100),
  category text not null check (char_length(trim(category)) between 2 and 60),
  title text not null check (char_length(trim(title)) between 3 and 160),
  summary text not null default '' check (char_length(summary) <= 400),
  body text not null check (char_length(trim(body)) between 10 and 20000),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  view_count integer not null default 0 check (view_count >= 0),
  helpful_count integer not null default 0 check (helpful_count >= 0),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug),
  check (status <> 'published' or approved_by is not null)
);

-- ---------------------------------------------------------------------------
-- 15. Pesquisa de satisfação (CSAT)
-- ---------------------------------------------------------------------------
create table if not exists public.support_satisfaction (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  resolved_confirmed boolean not null,
  comment text check (comment is null or char_length(comment) <= 2000),
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete cascade,
  unique (organization_id, ticket_id)
);

-- ---------------------------------------------------------------------------
-- 16. Notificações e histórico de envios (falha nunca invalida ticket)
-- ---------------------------------------------------------------------------
create table if not exists public.support_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ticket_id uuid,
  recipient_type text not null check (recipient_type in ('customer', 'agent')),
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_address text check (recipient_address is null or char_length(recipient_address) <= 254),
  channel text not null check (channel in ('email', 'in_app')),
  event_type text not null check (char_length(trim(event_type)) between 2 and 60),
  subject text not null default '' check (char_length(subject) <= 200),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  provider_message_id text,
  error_detail text,
  idempotency_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete set null (ticket_id)
);

create unique index if not exists support_notifications_idempotency_uidx
  on public.support_notifications (organization_id, idempotency_key)
  where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- 17. Eventos de canais externos (idempotência multicanal)
-- ---------------------------------------------------------------------------
create table if not exists public.support_channel_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  channel text not null check (channel in ('web_center', 'chat', 'email', 'whatsapp')),
  external_event_id text not null check (char_length(trim(external_event_id)) between 1 and 200),
  ticket_id uuid,
  payload_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(payload_summary) = 'object'),
  processed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (ticket_id, organization_id) references public.support_tickets(id, organization_id) on delete set null (ticket_id),
  unique (organization_id, channel, external_event_id)
);

-- ---------------------------------------------------------------------------
-- 18. Índices de performance (consultas filtradas, ordenadas e paginadas)
-- ---------------------------------------------------------------------------
create index if not exists support_tickets_org_status_updated_idx
  on public.support_tickets (organization_id, status, updated_at desc);

create index if not exists support_tickets_org_assigned_status_idx
  on public.support_tickets (organization_id, assigned_to, status, updated_at desc);

create index if not exists support_tickets_org_priority_due_idx
  on public.support_tickets (organization_id, priority, first_response_due_at asc)
  where status not in ('resolved', 'closed');

create index if not exists support_tickets_org_customer_email_idx
  on public.support_tickets (organization_id, customer_email, created_at desc);

create index if not exists support_tickets_org_order_code_idx
  on public.support_tickets (organization_id, order_code)
  where order_code is not null;

create index if not exists support_tickets_org_incident_idx
  on public.support_tickets (organization_id, incident_id)
  where incident_id is not null;

create index if not exists support_ticket_messages_ticket_created_idx
  on public.support_ticket_messages (organization_id, ticket_id, created_at asc);

create index if not exists support_ticket_internal_notes_ticket_created_idx
  on public.support_ticket_internal_notes (organization_id, ticket_id, created_at asc);

create index if not exists support_ticket_attachments_ticket_idx
  on public.support_ticket_attachments (organization_id, ticket_id, created_at asc);

create index if not exists support_ticket_events_ticket_created_idx
  on public.support_ticket_events (organization_id, ticket_id, created_at asc);

create index if not exists support_articles_org_status_idx
  on public.support_articles (organization_id, status, category, updated_at desc);

create index if not exists support_notifications_org_created_idx
  on public.support_notifications (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 19. RLS e Grants (menor privilégio — zero acesso anon direto)
-- ---------------------------------------------------------------------------
alter table public.support_settings enable row level security;
alter table public.support_queues enable row level security;
alter table public.support_categories enable row level security;
alter table public.support_agents enable row level security;
alter table public.support_sla_rules enable row level security;
alter table public.support_incidents enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.support_ticket_internal_notes enable row level security;
alter table public.support_ticket_attachments enable row level security;
alter table public.support_ticket_events enable row level security;
alter table public.support_templates enable row level security;
alter table public.support_articles enable row level security;
alter table public.support_satisfaction enable row level security;
alter table public.support_notifications enable row level security;
alter table public.support_channel_events enable row level security;

revoke all on
  public.support_settings,
  public.support_queues,
  public.support_categories,
  public.support_agents,
  public.support_sla_rules,
  public.support_incidents,
  public.support_tickets,
  public.support_ticket_messages,
  public.support_ticket_internal_notes,
  public.support_ticket_attachments,
  public.support_ticket_events,
  public.support_templates,
  public.support_articles,
  public.support_satisfaction,
  public.support_notifications,
  public.support_channel_events
from public, anon, authenticated;

grant select, insert, update, delete on
  public.support_settings,
  public.support_queues,
  public.support_categories,
  public.support_agents,
  public.support_sla_rules,
  public.support_incidents,
  public.support_tickets,
  public.support_ticket_messages,
  public.support_ticket_internal_notes,
  public.support_ticket_attachments,
  public.support_templates,
  public.support_articles,
  public.support_satisfaction,
  public.support_notifications,
  public.support_channel_events
to authenticated, service_role;

-- Eventos do ticket: somente leitura e inserção (imutável)
grant select, insert on public.support_ticket_events to authenticated, service_role;

-- Policies: Leitura para quem tem support.tickets.read; Escrita operacional para support.tickets.write;
-- Gestão estrutural (filas, categorias, SLA, configurações, artigos, incidentes, equipe) para support.manage.

-- support_settings
create policy "support readers read settings" on public.support_settings for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write settings" on public.support_settings for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_queues
create policy "support readers read queues" on public.support_queues for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write queues" on public.support_queues for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_categories
create policy "support readers read categories" on public.support_categories for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write categories" on public.support_categories for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_agents
create policy "support readers read agents" on public.support_agents for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write agents" on public.support_agents for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_sla_rules
create policy "support readers read sla rules" on public.support_sla_rules for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write sla rules" on public.support_sla_rules for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_incidents
create policy "support readers read incidents" on public.support_incidents for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write incidents" on public.support_incidents for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_tickets
create policy "support readers read tickets" on public.support_tickets for select to authenticated
  using (
    public.member_can(organization_id, 'support.tickets.read')
    or customer_user_id = (select auth.uid())
  );
create policy "support writers write tickets" on public.support_tickets for insert to authenticated
  with check (public.member_can(organization_id, 'support.tickets.write'));
create policy "support writers update tickets" on public.support_tickets for update to authenticated
  using (public.member_can(organization_id, 'support.tickets.write'))
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_ticket_messages
create policy "support readers read messages" on public.support_ticket_messages for select to authenticated
  using (
    public.member_can(organization_id, 'support.tickets.read')
    or exists (
      select 1 from public.support_tickets t
      where t.id = support_ticket_messages.ticket_id
        and t.organization_id = support_ticket_messages.organization_id
        and t.customer_user_id = (select auth.uid())
    )
  );
create policy "support writers insert messages" on public.support_ticket_messages for insert to authenticated
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_ticket_internal_notes (ESTRITAMENTE EQUIPE — cliente nunca lê nem escreve)
create policy "support team reads internal notes" on public.support_ticket_internal_notes for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support team writes internal notes" on public.support_ticket_internal_notes for insert to authenticated
  with check (
    author_user_id = (select auth.uid())
    and public.member_can(organization_id, 'support.tickets.write')
  );

-- support_ticket_attachments
create policy "support readers read attachments" on public.support_ticket_attachments for select to authenticated
  using (
    public.member_can(organization_id, 'support.tickets.read')
    or exists (
      select 1 from public.support_tickets t
      where t.id = support_ticket_attachments.ticket_id
        and t.organization_id = support_ticket_attachments.organization_id
        and t.customer_user_id = (select auth.uid())
    )
  );
create policy "support writers insert attachments" on public.support_ticket_attachments for insert to authenticated
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_ticket_events
create policy "support readers read events" on public.support_ticket_events for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support writers insert events" on public.support_ticket_events for insert to authenticated
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_templates
create policy "support readers read templates" on public.support_templates for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write templates" on public.support_templates for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_articles
create policy "support readers read articles" on public.support_articles for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write articles" on public.support_articles for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- support_satisfaction
create policy "support readers read satisfaction" on public.support_satisfaction for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support writers insert satisfaction" on public.support_satisfaction for insert to authenticated
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_notifications
create policy "support readers read notifications" on public.support_notifications for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support writers manage notifications" on public.support_notifications for all to authenticated
  using (public.member_can(organization_id, 'support.tickets.write'))
  with check (public.member_can(organization_id, 'support.tickets.write'));

-- support_channel_events
create policy "support readers read channel events" on public.support_channel_events for select to authenticated
  using (public.member_can(organization_id, 'support.tickets.read'));
create policy "support managers write channel events" on public.support_channel_events for all to authenticated
  using (public.member_can(organization_id, 'support.manage'))
  with check (public.member_can(organization_id, 'support.manage'));

-- ---------------------------------------------------------------------------
-- 20. Auditoria nas tabelas administrativas de configuração e incidentes
-- ---------------------------------------------------------------------------
create trigger support_settings_audit
  after insert or update or delete on public.support_settings
  for each row execute function public.audit_row_change();

create trigger support_sla_rules_audit
  after insert or update or delete on public.support_sla_rules
  for each row execute function public.audit_row_change();

create trigger support_incidents_audit
  after insert or update or delete on public.support_incidents
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- 21. Bucket privado para anexos de suporte (URLs assinadas pelo servidor)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments',
  'support-attachments',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "smkon support attachments: team read" on storage.objects;
create policy "smkon support attachments: team read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'support-attachments'
    and public.media_folder_role(name) in ('owner', 'admin', 'support')
  );

drop policy if exists "smkon support attachments: team upload" on storage.objects;
create policy "smkon support attachments: team upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'support-attachments'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,180}$'
    and public.media_folder_role(name) in ('owner', 'admin', 'support')
  );

-- ---------------------------------------------------------------------------
-- 22. Bootstrap idempotente de filas, categorias e configurações por workspace
-- ---------------------------------------------------------------------------
create or replace function public.support_bootstrap_defaults(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_geral_id uuid;
  v_pedidos_id uuid;
  v_tecnico_id uuid;
begin
  if p_organization_id is null then
    return;
  end if;

  insert into public.support_settings (organization_id)
  values (p_organization_id)
  on conflict (organization_id) do nothing;

  insert into public.support_queues (organization_id, slug, name, description, is_default)
  values
    (p_organization_id, 'geral', 'Atendimento Geral', 'Fila padrão de triagem e dúvidas gerais.', true),
    (p_organization_id, 'pedidos-logistica', 'Pedidos & Logística', 'Pedidos, entregas, trocas, devoluções e pagamentos.', false),
    (p_organization_id, 'suporte-tecnico', 'Suporte Técnico', 'Problemas técnicos no site, cadastro, login e produtos digitais.', false)
  on conflict (organization_id, slug) do nothing;

  select id into v_geral_id from public.support_queues where organization_id = p_organization_id and slug = 'geral';
  select id into v_pedidos_id from public.support_queues where organization_id = p_organization_id and slug = 'pedidos-logistica';
  select id into v_tecnico_id from public.support_queues where organization_id = p_organization_id and slug = 'suporte-tecnico';

  insert into public.support_categories (
    organization_id, slug, name, description, default_queue_id, default_priority,
    first_response_sla_minutes, resolution_sla_minutes, requires_order_code, sort_order
  ) values
    (p_organization_id, 'tecnico', 'Problemas técnicos no site', 'Erros de carregamento, carrinho, checkout ou acesso digital.', v_tecnico_id, 'high', 240, 1080, false, 1),
    (p_organization_id, 'pedidos', 'Pedidos', 'Acompanhamento, alterações ou dúvidas sobre pedidos realizados.', v_pedidos_id, 'normal', 540, 1620, true, 2),
    (p_organization_id, 'pagamentos', 'Pagamentos', 'PIX, cartão de crédito, estornos e confirmação de pagamento.', v_pedidos_id, 'high', 240, 1080, true, 3),
    (p_organization_id, 'entregas', 'Entregas', 'Prazo de envio, código de rastreio e transportadoras.', v_pedidos_id, 'normal', 540, 1620, true, 4),
    (p_organization_id, 'cadastro-login', 'Cadastro e login', 'Dificuldades para acessar sua conta ou validar e-mail.', v_tecnico_id, 'normal', 360, 1080, false, 5),
    (p_organization_id, 'produtos', 'Dúvidas sobre produtos', 'Especificações, compatibilidade e infoprodutos.', v_geral_id, 'normal', 540, 1620, false, 6),
    (p_organization_id, 'trocas-devolucoes', 'Trocas e devoluções', 'Solicitações de troca, garantia ou direito de arrependimento.', v_pedidos_id, 'high', 360, 1620, true, 7),
    (p_organization_id, 'outros', 'Outros', 'Demais solicitações e assuntos gerais.', v_geral_id, 'low', 540, 2160, false, 8)
  on conflict (organization_id, slug) do nothing;
end;
$$;

revoke all on function public.support_bootstrap_defaults(uuid) from public, anon;
grant execute on function public.support_bootstrap_defaults(uuid) to authenticated, service_role;

commit;


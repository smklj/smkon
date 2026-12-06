-- Content Studio PRO · M2.2: projetos do Editor PRO na nuvem.
--
-- O editor (src/components/studio/workspace) grava primeiro no IndexedDB do navegador e
-- espelha aqui: o estado atual do projeto (studio_projects) e as versões nomeadas,
-- automáticas, de restauração e de conflito (studio_project_versions).
--
-- - Leitura: qualquer membro do workspace (RLS por organization_members).
-- - Escrita: só por funções security definer, com papel owner/admin/analyst. viewer só lê.
-- - Concorrência otimista: studio_save_project recebe a versão em que a edição se baseou;
--   versão diferente = 'studio_version_conflict' (outra aba ou dispositivo salvou antes).
-- - O documento é o StudioDocument v2 (src/lib/studio/document). A validação completa e as
--   travas (parseStudioDocument + assertStudioLocksRespected, mesma regra do v1) ficam na
--   Server Action; o banco garante forma mínima, tamanho, papel, organização e versão e, em
--   defesa em profundidade, que quem não é owner/admin não altera, cria nem remove camadas e
--   grupos `locked: "brand"` de um projeto existente (studio_brand_nodes), mesmo chamando a
--   função direto pela API.
-- - Projeto não entra na fila de publicação nem no content_hash: é rascunho de trabalho.
-- - Limites: 60 gravações por minuto por projeto, 60 projetos novos por hora e 1000 ativos
--   por workspace, 120 versões por hora por projeto (contadores na linha do projeto); versões antigas saem pela mesma
--   política do navegador (manual 50, auto 30, restauração 10, conflito 10).
-- - Sem delete pelo cliente: arquivar (studio_archive_project). Autosaves não vão para o
--   audit_log (as versões são o histórico); criação e arquivamento vão.
-- Migration aditiva: só objetos novos.

-- Camadas e grupos da marca do documento, em ordem de documento (inclui os aninhados).
-- jsonb compara sem depender da ordem das chaves, então o texto canônico do app e o jsonb
-- guardado são comparáveis.
create or replace function public.studio_brand_nodes(p_document jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_path_query_array(p_document, 'lax $.pages[*].**?(@.locked == "brand")'), '[]'::jsonb);
$$;

revoke all on function public.studio_brand_nodes(jsonb) from public, anon, authenticated;

create table public.studio_projects (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  document jsonb not null,
  guides jsonb not null default '[]'::jsonb,
  width integer generated always as ((document ->> 'width')::integer) stored,
  height integer generated always as ((document ->> 'height')::integer) stored,
  version integer not null default 1 check (version >= 1),
  save_window_start timestamptz not null default now(),
  save_window_count integer not null default 0 check (save_window_count >= 0),
  version_window_start timestamptz not null default now(),
  version_window_count integer not null default 0 check (version_window_count >= 0),
  created_by uuid not null references auth.users (id) on delete restrict,
  updated_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references auth.users (id) on delete restrict,
  unique (id, organization_id),
  -- Mesma forma mínima do v1 (content_items.scene), na versão 2 do documento. O teto em
  -- bytes do texto do jsonb é folgado (384 KiB) porque o app já limita o texto canônico a 256 KiB.
  constraint studio_projects_document_shape check (
    jsonb_typeof(document) = 'object'
    and document ->> 'schema' = '2'
    and document ->> 'kind' in ('image', 'carousel', 'video')
    and jsonb_typeof(document -> 'width') = 'number'
    and jsonb_typeof(document -> 'height') = 'number'
    and (document ->> 'width')::numeric between 1 and 8192
    and (document ->> 'height')::numeric between 1 and 8192
    and jsonb_typeof(document -> 'pages') = 'array'
    and jsonb_array_length(document -> 'pages') between 1 and 10
    and octet_length(document::text) <= 393216
  ),
  constraint studio_projects_guides_shape check (
    jsonb_typeof(guides) = 'array' and jsonb_array_length(guides) <= 200 and octet_length(guides::text) <= 32768
  ),
  constraint studio_projects_archive_coherent check ((archived_at is null) = (archived_by is null))
);

create index studio_projects_org_updated_idx on public.studio_projects (organization_id, updated_at desc, id desc) where archived_at is null;
create index studio_projects_org_created_idx on public.studio_projects (organization_id, created_at desc);
create index studio_projects_created_by_idx on public.studio_projects (created_by);
create index studio_projects_updated_by_idx on public.studio_projects (updated_by);
create index studio_projects_archived_by_idx on public.studio_projects (archived_by);

create table public.studio_project_versions (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('manual', 'auto', 'restauracao', 'conflito')),
  label text not null check (char_length(label) between 1 and 80),
  document jsonb not null,
  bytes integer not null check (bytes between 1 and 393216),
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (project_id, organization_id) references public.studio_projects (id, organization_id) on delete cascade,
  constraint studio_project_versions_document_shape check (
    jsonb_typeof(document) = 'object'
    and document ->> 'schema' = '2'
    and jsonb_typeof(document -> 'pages') = 'array'
    and jsonb_array_length(document -> 'pages') between 1 and 10
    and octet_length(document::text) <= 393216
  )
);

create index studio_project_versions_project_idx on public.studio_project_versions (project_id, organization_id, created_at desc, id desc);
create index studio_project_versions_created_by_idx on public.studio_project_versions (created_by);

alter table public.studio_projects enable row level security;
alter table public.studio_project_versions enable row level security;
revoke all on public.studio_projects from public, anon, authenticated;
revoke all on public.studio_project_versions from public, anon, authenticated;
grant select on public.studio_projects to authenticated;
grant select on public.studio_project_versions to authenticated;

create policy "members read studio projects" on public.studio_projects
  for select to authenticated using (exists (
    select 1 from public.organization_members m
    where m.organization_id = studio_projects.organization_id and m.user_id = (select auth.uid())
  ));

create policy "members read studio project versions" on public.studio_project_versions
  for select to authenticated using (exists (
    select 1 from public.organization_members m
    where m.organization_id = studio_project_versions.organization_id and m.user_id = (select auth.uid())
  ));

-- ---------------------------------------------------------------------------
-- Gravar o projeto (criar ou atualizar), com concorrência otimista.
-- p_base_version = 0 cria; > 0 atualiza se a versão na nuvem ainda for essa.
-- ---------------------------------------------------------------------------
create or replace function public.studio_save_project(
  p_id uuid,
  p_organization_id uuid,
  p_name text,
  p_document jsonb,
  p_guides jsonb,
  p_base_version integer
)
returns table (version integer, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_project public.studio_projects%rowtype;
  v_recent integer;
  v_active integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  v_role := public.publication_member_role(p_organization_id);
  if v_role is null or v_role not in ('owner', 'admin', 'analyst') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null or p_base_version is null or p_base_version < 0 then
    raise exception 'studio_invalid_input' using errcode = '22023';
  end if;

  select * into v_project from public.studio_projects p where p.id = p_id for update;

  if v_project.id is null then
    if p_base_version <> 0 then
      raise exception 'studio_project_not_found' using errcode = 'P0001';
    end if;
    -- Serializa as criações do workspace: os limites abaixo não estouram com chamadas simultâneas.
    perform pg_advisory_xact_lock(hashtextextended('studio_projects:' || p_organization_id::text, 0));
    select count(*) into v_recent from public.studio_projects p
    where p.organization_id = p_organization_id and p.created_at > now() - interval '1 hour';
    select count(*) into v_active from public.studio_projects p
    where p.organization_id = p_organization_id and p.archived_at is null;
    if v_recent >= 60 or v_active >= 1000 then
      raise exception 'studio_limit_reached' using errcode = 'P0001';
    end if;
    insert into public.studio_projects (id, organization_id, name, document, guides, created_by, updated_by, save_window_count)
    values (p_id, p_organization_id, p_name, p_document, coalesce(p_guides, '[]'::jsonb), v_uid, v_uid, 1)
    returning * into v_project;
    insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (p_organization_id, v_uid, 'INSERT', 'studio_projects', p_id::text, null,
            jsonb_build_object('name', v_project.name, 'width', v_project.width, 'height', v_project.height, 'version', v_project.version));
    return query select v_project.version, v_project.updated_at;
    return;
  end if;

  -- Id de outro workspace: responde como inexistente (não revela que o id existe).
  if v_project.organization_id <> p_organization_id then
    raise exception 'studio_project_not_found' using errcode = 'P0001';
  end if;
  if v_project.archived_at is not null then
    raise exception 'studio_project_archived' using errcode = 'P0001';
  end if;
  if v_project.version <> p_base_version then
    raise exception 'studio_version_conflict' using errcode = 'P0001', detail = v_project.version::text;
  end if;
  if v_role not in ('owner', 'admin') and public.studio_brand_nodes(v_project.document) <> public.studio_brand_nodes(p_document) then
    raise exception 'studio_brand_locked' using errcode = '42501';
  end if;
  if v_project.save_window_start > now() - interval '1 minute' then
    if v_project.save_window_count >= 60 then
      raise exception 'studio_rate_limited' using errcode = 'P0001';
    end if;
    v_project.save_window_count := v_project.save_window_count + 1;
  else
    v_project.save_window_start := now();
    v_project.save_window_count := 1;
  end if;

  update public.studio_projects p
  set name = p_name,
      document = p_document,
      guides = coalesce(p_guides, '[]'::jsonb),
      version = p.version + 1,
      updated_by = v_uid,
      updated_at = now(),
      save_window_start = v_project.save_window_start,
      save_window_count = v_project.save_window_count
  where p.id = p_id
  returning * into v_project;
  return query select v_project.version, v_project.updated_at;
end;
$$;

revoke all on function public.studio_save_project(uuid, uuid, text, jsonb, jsonb, integer) from public, anon;
grant execute on function public.studio_save_project(uuid, uuid, text, jsonb, jsonb, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Gravar uma versão (idempotente pelo id gerado no navegador) e aplicar a limpeza por tipo.
-- ---------------------------------------------------------------------------
create or replace function public.studio_save_version(
  p_id uuid,
  p_project_id uuid,
  p_kind text,
  p_label text,
  p_document jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.studio_projects%rowtype;
  v_role text;
  v_existing public.studio_project_versions%rowtype;
  v_limit integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_project from public.studio_projects p where p.id = p_project_id for update;
  v_role := case when v_project.id is null then null else public.publication_member_role(v_project.organization_id) end;
  if v_role is null then
    raise exception 'studio_project_not_found' using errcode = 'P0001';
  end if;
  if v_role not in ('owner', 'admin', 'analyst') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_project.archived_at is not null then
    raise exception 'studio_project_archived' using errcode = 'P0001';
  end if;

  select * into v_existing from public.studio_project_versions v where v.id = p_id;
  if v_existing.id is not null then
    -- Reenvio da mesma versão (fila offline): nada a fazer. Id de outro projeto: inexistente.
    if v_existing.project_id <> p_project_id then
      raise exception 'studio_project_not_found' using errcode = 'P0001';
    end if;
    return;
  end if;

  -- Janela por projeto guardada na própria linha: a limpeza por tipo apaga versões antigas,
  -- então contar as linhas da última hora não seguraria um laço de gravações.
  if v_project.version_window_start > now() - interval '1 hour' then
    if v_project.version_window_count >= 120 then
      raise exception 'studio_limit_reached' using errcode = 'P0001';
    end if;
    update public.studio_projects p set version_window_count = p.version_window_count + 1 where p.id = p_project_id;
  else
    update public.studio_projects p set version_window_start = now(), version_window_count = 1 where p.id = p_project_id;
  end if;

  insert into public.studio_project_versions (id, organization_id, project_id, kind, label, document, bytes, created_by)
  values (p_id, v_project.organization_id, p_project_id, p_kind, p_label, p_document, octet_length(p_document::text), v_uid);

  v_limit := case p_kind when 'manual' then 50 when 'auto' then 30 else 10 end;
  delete from public.studio_project_versions v
  where v.id in (
    select old.id from public.studio_project_versions old
    where old.project_id = p_project_id and old.kind = p_kind
    order by old.created_at desc, old.id desc
    offset v_limit
  );
end;
$$;

revoke all on function public.studio_save_version(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.studio_save_version(uuid, uuid, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Arquivar: owner/admin, ou quem criou o projeto. Sai da lista; versões ficam guardadas.
-- ---------------------------------------------------------------------------
create or replace function public.studio_archive_project(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.studio_projects%rowtype;
  v_role text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_project from public.studio_projects p where p.id = p_id for update;
  v_role := case when v_project.id is null then null else public.publication_member_role(v_project.organization_id) end;
  if v_role is null then
    raise exception 'studio_project_not_found' using errcode = 'P0001';
  end if;
  if not (v_role in ('owner', 'admin') or (v_role = 'analyst' and v_project.created_by = v_uid)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_project.archived_at is not null then
    return;
  end if;
  update public.studio_projects p set archived_at = now(), archived_by = v_uid where p.id = p_id;
  insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (v_project.organization_id, v_uid, 'UPDATE', 'studio_projects', p_id::text,
          jsonb_build_object('archived_at', null), jsonb_build_object('archived_at', now()));
end;
$$;

revoke all on function public.studio_archive_project(uuid) from public, anon;
grant execute on function public.studio_archive_project(uuid) to authenticated;

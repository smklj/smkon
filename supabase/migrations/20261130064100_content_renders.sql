-- Fábrica de Reels R6: render do MP4 sem pessoa.
--
-- Fluxo: owner/admin pede o render da versão SALVA de um vídeo (request_content_render, com o
-- content_hash que o editor abriu) → um worker no GitHub Actions (Chromium headless, o mesmo
-- motor WebCodecs + Mediabunny da exportação do editor) reserva o pedido (claim_content_render),
-- lê a cena do snapshot da versão em content_versions (append-only: é exatamente a versão pedida,
-- mesmo que a peça seja editada depois), gera o MP4, envia ao bucket privado `content-renders`
-- e fecha o pedido (complete_content_render), que só aceita arquivo que existe no Storage, no
-- caminho da versão e do tamanho declarado.
--
-- - Um MP4 por versão: pedido repetido para o mesmo hash devolve o pedido ativo ou pronto.
-- - Nada é publicado aqui. A publicação continua exigindo a aprovação da versão exata.
-- - Worker só com service_role. Cliente só lê os pedidos e os arquivos do próprio workspace.
-- - Limites do plano gratuito: arquivo até 50 MB (o worker ajusta o bitrate para caber) e
--   no máximo 30 pedidos por workspace em 24 h.
-- - Migration aditiva: tabela, bucket e funções novos; nada existente muda.

-- ---------------------------------------------------------------------------
-- 1. Bucket privado dos MP4 renderizados (`<organization_id>/<content_item_id>/<content_hash>.mp4`)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-renders', 'content-renders', false, 52428800, array['video/mp4'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Membros leem os renders do próprio workspace (mesma regra de diretório da mídia).
-- Ninguém do cliente grava: só o worker, com service_role.
drop policy if exists "smkon renders: members read" on storage.objects;
create policy "smkon renders: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'content-renders' and public.media_folder_role(name) is not null);

-- ---------------------------------------------------------------------------
-- 2. Pedidos de render
-- ---------------------------------------------------------------------------
create table public.content_renders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  content_version_id uuid not null references public.content_versions (id),
  version integer not null check (version >= 1),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'queued' check (status in ('queued', 'rendering', 'done', 'failed', 'canceled')),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  claimed_at timestamptz,
  worker text check (worker is null or worker ~ '^[A-Za-z0-9._:/-]{1,120}$'),
  attempts integer not null default 0 check (attempts between 0 and 3),
  finished_at timestamptz,
  storage_path text,
  size_bytes bigint check (size_bytes is null or size_bytes between 1 and 52428800),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  duration_seconds numeric(7, 3) check (duration_seconds is null or duration_seconds > 0 and duration_seconds <= 180),
  width integer check (width is null or width between 16 and 4096),
  height integer check (height is null or height between 16 and 4096),
  frames integer check (frames is null or frames between 1 and 5400),
  video_codec text check (video_codec is null or video_codec in ('avc', 'vp9')),
  audio_codec text check (audio_codec is null or audio_codec in ('aac', 'opus')),
  render_ms integer check (render_ms is null or render_ms >= 0),
  error_code text check (error_code is null or error_code ~ '^[a-z0-9_]{1,60}$'),
  error_detail text check (error_detail is null or char_length(error_detail) <= 500),
  constraint content_renders_path_matches check (
    storage_path is null
    or storage_path = organization_id::text || '/' || content_item_id::text || '/' || content_hash || '.mp4'
  ),
  constraint content_renders_status_coherent check (
    case status
      when 'queued' then claimed_at is null and finished_at is null and storage_path is null
      when 'rendering' then claimed_at is not null and worker is not null and finished_at is null and storage_path is null
      when 'done' then finished_at is not null and storage_path is not null and size_bytes is not null
        and sha256 is not null and duration_seconds is not null and video_codec is not null and error_code is null
      else finished_at is not null and storage_path is null
    end
  )
);

comment on table public.content_renders is
  'Fábrica R6: pedidos de render MP4 de uma versão exata (content_hash) de um vídeo. Só o worker (service_role) muda o estado.';

-- Uma versão tem no máximo um pedido ativo ou pronto.
create unique index content_renders_one_per_version
  on public.content_renders (content_item_id, content_hash)
  where status in ('queued', 'rendering', 'done');
create index content_renders_queue_idx on public.content_renders (requested_at, id) where status = 'queued';
create index content_renders_rendering_idx on public.content_renders (claimed_at) where status = 'rendering';
create index content_renders_item_idx on public.content_renders (content_item_id, requested_at desc);
create index content_renders_org_idx on public.content_renders (organization_id, requested_at desc);
create index content_renders_version_idx on public.content_renders (content_version_id);

alter table public.content_renders enable row level security;
revoke all on public.content_renders from anon, authenticated;
grant select on public.content_renders to authenticated;

-- Toda mudança de estado fica no audit_log (mesmo gatilho das outras tabelas de negócio).
create trigger audit_content_renders after insert or update on public.content_renders
for each row execute function public.audit_row_change();

create policy "members read content renders"
on public.content_renders for select to authenticated
using (exists (
  select 1 from public.organization_members m
  where m.organization_id = content_renders.organization_id and m.user_id = auth.uid()
));

-- ---------------------------------------------------------------------------
-- 3. Pedido (owner/admin, versão salva e atual)
-- ---------------------------------------------------------------------------
create or replace function public.request_content_render(p_content_item_id uuid, p_expected_hash text)
returns public.content_renders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.content_items%rowtype;
  v_version_id uuid;
  v_existing public.content_renders%rowtype;
  v_row public.content_renders%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_expected_hash is null or p_expected_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_hash' using errcode = '22023';
  end if;

  select * into v_item from public.content_items where id = p_content_item_id for update;
  if v_item.id is null or not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_item.organization_id and m.user_id = v_uid and m.role in ('owner', 'admin')
  ) then
    -- Mesmo erro para peça inexistente e de outro workspace: não revela o que existe.
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_item.content_hash <> p_expected_hash then
    raise exception 'stale_version' using errcode = '40001';
  end if;
  if v_item.scene is null or v_item.scene ->> 'kind' <> 'video' then
    raise exception 'not_a_video' using errcode = '22023';
  end if;

  select v.id into v_version_id from public.content_versions v
  where v.content_item_id = v_item.id and v.version = v_item.version and v.content_hash = v_item.content_hash;
  if v_version_id is null then
    raise exception 'version_snapshot_missing' using errcode = 'P0001';
  end if;

  select * into v_existing from public.content_renders r
  where r.content_item_id = v_item.id and r.content_hash = v_item.content_hash
    and r.status in ('queued', 'rendering', 'done');
  if v_existing.id is not null then
    return v_existing;
  end if;

  if (select count(*) from public.content_renders r
      where r.organization_id = v_item.organization_id and r.requested_at > now() - interval '24 hours') >= 30 then
    raise exception 'render_quota' using errcode = '54000';
  end if;

  insert into public.content_renders (organization_id, content_item_id, content_version_id, version, content_hash, requested_by)
  values (v_item.organization_id, v_item.id, v_version_id, v_item.version, v_item.content_hash, v_uid)
  returning * into v_row;

  return v_row;
end;
$$;

-- Cancela um pedido que ainda não começou.
create or replace function public.cancel_content_render(p_render_id uuid)
returns public.content_renders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.content_renders%rowtype;
begin
  select * into v_row from public.content_renders where id = p_render_id for update;
  if v_uid is null or v_row.id is null or not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_row.organization_id and m.user_id = v_uid and m.role in ('owner', 'admin')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_row.status <> 'queued' then
    raise exception 'render_not_queued' using errcode = '55000';
  end if;
  update public.content_renders
  set status = 'canceled', finished_at = now(), error_code = 'canceled'
  where id = p_render_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Worker (service_role)
-- ---------------------------------------------------------------------------
-- Reserva o pedido mais antigo. Antes, devolve à fila (ou falha, na 3ª tentativa) os renders
-- presos além do lease: o runner do Actions pode morrer sem avisar.
create or replace function public.claim_content_render(p_worker text, p_lease_seconds integer default 1800)
returns table (
  render_id uuid,
  organization_id uuid,
  content_item_id uuid,
  version integer,
  content_hash text,
  attempts integer,
  scene jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_id uuid;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9._:/-]{1,120}$' then
    raise exception 'invalid_worker' using errcode = '22023';
  end if;
  if p_lease_seconds is null or p_lease_seconds not between 300 and 7200 then
    raise exception 'invalid_lease' using errcode = '22023';
  end if;

  update public.content_renders r
  set status = case when r.attempts >= 3 then 'failed' else 'queued' end,
      finished_at = case when r.attempts >= 3 then v_now end,
      error_code = case when r.attempts >= 3 then 'worker_timeout' end,
      error_detail = case when r.attempts >= 3 then 'O render passou do tempo limite em 3 tentativas.' end,
      claimed_at = case when r.attempts >= 3 then r.claimed_at end,
      worker = case when r.attempts >= 3 then r.worker end
  where r.id in (
    select s.id from public.content_renders s
    where s.status = 'rendering' and s.claimed_at < v_now - make_interval(secs => p_lease_seconds)
    for update skip locked
  );

  select q.id into v_id from public.content_renders q
  where q.status = 'queued'
  order by q.requested_at, q.id
  limit 1
  for update skip locked;
  if v_id is null then
    return;
  end if;

  update public.content_renders u
  set status = 'rendering', claimed_at = v_now, worker = p_worker, attempts = u.attempts + 1
  where u.id = v_id;

  return query
    select r.id, r.organization_id, r.content_item_id, r.version, r.content_hash, r.attempts, v.snapshot -> 'scene'
    from public.content_renders r
    join public.content_versions v on v.id = r.content_version_id
    where r.id = v_id;
end;
$$;

-- Fecha o render com o arquivo que o worker enviou. O banco confere o Storage: o objeto existe no
-- caminho da versão, é MP4 e tem o tamanho declarado.
create or replace function public.complete_content_render(p_render_id uuid, p_worker text, p_result jsonb)
returns public.content_renders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.content_renders%rowtype;
  v_path text;
  v_object storage.objects%rowtype;
  v_size bigint;
begin
  select * into v_row from public.content_renders where id = p_render_id for update;
  if v_row.id is null or v_row.status <> 'rendering' or v_row.worker is distinct from p_worker then
    raise exception 'render_not_claimed' using errcode = '55000';
  end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' then
    raise exception 'invalid_result' using errcode = '22023';
  end if;

  v_path := v_row.organization_id::text || '/' || v_row.content_item_id::text || '/' || v_row.content_hash || '.mp4';
  select * into v_object from storage.objects o where o.bucket_id = 'content-renders' and o.name = v_path;
  if v_object.id is null then
    raise exception 'render_upload_not_found' using errcode = 'P0001';
  end if;
  v_size := (p_result ->> 'size_bytes')::bigint;
  if coalesce(v_object.metadata ->> 'mimetype', '') <> 'video/mp4'
     or (v_object.metadata ->> 'size') is null
     or (v_object.metadata ->> 'size')::bigint <> v_size then
    raise exception 'render_upload_mismatch' using errcode = 'P0001';
  end if;

  update public.content_renders
  set status = 'done',
      finished_at = clock_timestamp(),
      storage_path = v_path,
      size_bytes = v_size,
      sha256 = p_result ->> 'sha256',
      duration_seconds = (p_result ->> 'duration_seconds')::numeric,
      width = (p_result ->> 'width')::integer,
      height = (p_result ->> 'height')::integer,
      frames = (p_result ->> 'frames')::integer,
      video_codec = p_result ->> 'video_codec',
      audio_codec = nullif(p_result ->> 'audio_codec', ''),
      render_ms = (p_result ->> 'render_ms')::integer,
      error_code = null,
      error_detail = null
  where id = p_render_id
  returning * into v_row;

  return v_row;
end;
$$;

-- Falha do render. p_retry devolve à fila enquanto houver tentativa (erro passageiro: rede,
-- runner); erro do documento (mídia sumiu, cena inválida) falha de vez.
create or replace function public.fail_content_render(p_render_id uuid, p_worker text, p_code text, p_detail text, p_retry boolean default false)
returns public.content_renders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.content_renders%rowtype;
begin
  select * into v_row from public.content_renders where id = p_render_id for update;
  if v_row.id is null or v_row.status <> 'rendering' or v_row.worker is distinct from p_worker then
    raise exception 'render_not_claimed' using errcode = '55000';
  end if;
  if p_code is null or p_code !~ '^[a-z0-9_]{1,60}$' then
    raise exception 'invalid_error_code' using errcode = '22023';
  end if;

  if coalesce(p_retry, false) and v_row.attempts < 3 then
    update public.content_renders
    set status = 'queued', claimed_at = null, worker = null, error_code = p_code, error_detail = left(p_detail, 500)
    where id = p_render_id
    returning * into v_row;
  else
    update public.content_renders
    set status = 'failed', finished_at = clock_timestamp(), error_code = p_code, error_detail = left(p_detail, 500)
    where id = p_render_id
    returning * into v_row;
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Permissões
-- ---------------------------------------------------------------------------
revoke all on function public.request_content_render(uuid, text) from public, anon;
revoke all on function public.cancel_content_render(uuid) from public, anon;
revoke all on function public.claim_content_render(text, integer) from public, anon, authenticated;
revoke all on function public.complete_content_render(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.fail_content_render(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.request_content_render(uuid, text) to authenticated;
grant execute on function public.cancel_content_render(uuid) to authenticated;
grant execute on function public.claim_content_render(text, integer) to service_role;
grant execute on function public.complete_content_render(uuid, text, jsonb) to service_role;
grant execute on function public.fail_content_render(uuid, text, text, text, boolean) to service_role;

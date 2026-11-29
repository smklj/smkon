-- SMKON Fábrica de Reels R1: referências de outros criadores por link.
-- Decisão do owner (28/11/2026): link de outro criador é SÓ referência. Guarda URL, plataforma,
-- autor e título (oEmbed oficial quando houver) e as notas de gancho e estrutura. Nunca guarda
-- nem baixa o vídeo de terceiros; o vídeo final usa mídia própria ou licenciada (media_assets).
--
-- - creator_references: uma linha por link, por workspace. `usage` só aceita 'reference_only'.
-- - Não existe ligação com media_assets/content_items: a referência não pode virar mídia.
-- - Leitura: membros. Gravação: owner/admin (RLS + colunas liberadas por grant).
-- - Sem delete: arquivar (archive_creator_reference). Linha arquivada não muda mais.
-- - Limite: 60 referências novas por hora por workspace e 2000 ativas.
-- Migration aditiva: só objetos novos.

create table public.creator_references (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  url text not null check (char_length(url) between 12 and 2048 and url ~ '^https://[^[:space:]]+$'),
  platform text not null check (platform in ('tiktok', 'instagram', 'youtube', 'shopee', 'mercado_livre')),
  external_id text check (external_id is null or external_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
  usage text not null default 'reference_only' check (usage = 'reference_only'),
  title text check (title is null or char_length(title) between 1 and 500),
  author_name text check (author_name is null or char_length(author_name) between 1 and 200),
  author_url text check (author_url is null or (char_length(author_url) <= 2048 and author_url ~ '^https://[^[:space:]]+$')),
  provider_name text check (provider_name is null or char_length(provider_name) between 1 and 100),
  metadata_source text not null default 'manual' check (metadata_source in ('oembed', 'manual')),
  metadata_fetched_at timestamptz,
  product_id uuid,
  hook_text text check (hook_text is null or char_length(hook_text) between 1 and 300),
  hook_tags text[] not null default '{}'
    check (cardinality(hook_tags) <= 10 and hook_tags <@ array[
      'pergunta', 'lista', 'preco', 'achado', 'review', 'comparacao', 'tutorial', 'antes_depois', 'urgencia', 'prova_social'
    ]::text[]),
  structure_notes text check (structure_notes is null or char_length(structure_notes) between 1 and 2000),
  notes text check (notes is null or char_length(notes) between 1 and 2000),
  created_by uuid not null default auth.uid() references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references auth.users (id) on delete restrict,
  unique (id, organization_id),
  -- Produto apagado: a referência continua, sem o vínculo (só product_id vira null).
  foreign key (product_id, organization_id) references public.products (id, organization_id) on delete set null (product_id),
  constraint creator_references_oembed_coherent check ((metadata_source = 'oembed') = (metadata_fetched_at is not null)),
  constraint creator_references_archive_coherent check ((archived_at is null) = (archived_by is null)),
  -- O host precisa ser da plataforma declarada (defesa em profundidade; o app normaliza antes).
  constraint creator_references_host_matches_platform check (case platform
    when 'tiktok' then url ~ '^https://((www|m|vm|vt)\.)?tiktok\.com/'
    when 'instagram' then url ~ '^https://(www\.)?instagram\.com/'
    when 'youtube' then url ~ '^https://(www\.youtube\.com|youtu\.be)/'
    when 'shopee' then url ~ '^https://(([a-z0-9-]+\.)*shopee\.com\.br|shp\.ee)/'
    when 'mercado_livre' then url ~ '^https://(([a-z0-9-]+\.)*mercadolivre\.com\.br|mercadolivre\.com)/'
    else false end),
  -- Link do autor só em domínio oficial (o mesmo que o app aceita do oEmbed ou monta do @ do link).
  constraint creator_references_author_url_official check (author_url is null
    or author_url ~ '^https://((www|m)\.)?(tiktok\.com|youtube\.com|instagram\.com)/')
);

-- Um link ativo por workspace (arquivado pode ser salvo de novo).
create unique index creator_references_org_url_active_uidx
  on public.creator_references (organization_id, url) where archived_at is null;
-- O mesmo vídeo colado em formatos diferentes (ex.: youtu.be e /shorts/) tem o mesmo id.
create unique index creator_references_org_external_active_uidx
  on public.creator_references (organization_id, platform, external_id)
  where archived_at is null and external_id is not null;
create index creator_references_org_created_idx on public.creator_references (organization_id, created_at desc, id desc);
create index creator_references_product_idx on public.creator_references (product_id, organization_id) where product_id is not null;
create index creator_references_created_by_idx on public.creator_references (created_by);
create index creator_references_archived_by_idx on public.creator_references (archived_by);

alter table public.creator_references enable row level security;
revoke all on public.creator_references from anon, authenticated;
grant select on public.creator_references to authenticated;
grant insert (organization_id, url, platform, external_id, title, author_name, author_url, provider_name,
              metadata_source, metadata_fetched_at, product_id, hook_text, hook_tags, structure_notes, notes)
  on public.creator_references to authenticated;
-- Depois de salva, só o vínculo com o produto e as notas mudam. URL e metadados ficam fixos.
grant update (product_id, hook_text, hook_tags, structure_notes, notes) on public.creator_references to authenticated;

create policy "members read creator references" on public.creator_references
  for select to authenticated using (exists (
    select 1 from public.organization_members m
    where m.organization_id = creator_references.organization_id and m.user_id = (select auth.uid())
  ));

create policy "editors add creator references" on public.creator_references
  for insert to authenticated with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = creator_references.organization_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

create policy "editors update creator references" on public.creator_references
  for update to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = creator_references.organization_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = creator_references.organization_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- Autoria e datas pelo banco; limites de volume; arquivada não muda; sem delete.
create or replace function public.creator_references_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
  v_active integer;
begin
  if tg_op = 'DELETE' then
    raise exception 'reference_immutable' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
    new.usage := 'reference_only';
    new.created_at := now();
    new.updated_at := now();
    new.archived_at := null;
    new.archived_by := null;
    select count(*) into v_recent from public.creator_references r
    where r.organization_id = new.organization_id and r.created_at > now() - interval '1 hour';
    if v_recent >= 60 then
      raise exception 'reference_limit_reached' using errcode = 'P0001';
    end if;
    select count(*) into v_active from public.creator_references r
    where r.organization_id = new.organization_id and r.archived_at is null;
    if v_active >= 2000 then
      raise exception 'reference_limit_reached' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.archived_at is not null then
    -- Única mudança aceita em arquivada: o produto ligado foi apagado (FK on delete set null).
    if old.product_id is not null and new.product_id is null
       and (new.hook_text, new.hook_tags, new.structure_notes, new.notes, new.archived_at, new.archived_by)
           is not distinct from (old.hook_text, old.hook_tags, old.structure_notes, old.notes, old.archived_at, old.archived_by)
       and not exists (select 1 from public.products p where p.id = old.product_id) then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'reference_archived' using errcode = 'P0001';
  end if;
  if (new.id, new.organization_id, new.url, new.platform, new.external_id, new.usage, new.title, new.author_name,
      new.author_url, new.provider_name, new.metadata_source, new.metadata_fetched_at, new.created_by, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.url, old.platform, old.external_id, old.usage, old.title, old.author_name,
      old.author_url, old.provider_name, old.metadata_source, old.metadata_fetched_at, old.created_by, old.created_at) then
    raise exception 'reference_immutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.creator_references_guard() from public, anon, authenticated;

create trigger creator_references_guard before insert or update or delete on public.creator_references
for each row execute function public.creator_references_guard();
create trigger audit_creator_references after insert or update on public.creator_references
for each row execute function public.audit_row_change();

create or replace function public.archive_creator_reference(p_reference_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reference public.creator_references%rowtype;
  v_role text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_reference from public.creator_references r where r.id = p_reference_id for update;
  v_role := case when v_reference.id is null then null else public.publication_member_role(v_reference.organization_id) end;
  if v_role is null then
    raise exception 'reference_not_found' using errcode = 'P0001';
  end if;
  if v_role not in ('owner', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- O cliente não tem grant nas colunas de arquivo: só esta função (security definer) arquiva.
  if v_reference.archived_at is null then
    update public.creator_references r set archived_at = now(), archived_by = v_uid where r.id = p_reference_id;
  end if;
end;
$$;

revoke all on function public.archive_creator_reference(uuid) from public, anon;
grant execute on function public.archive_creator_reference(uuid) to authenticated;

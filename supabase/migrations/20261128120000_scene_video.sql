-- F4 · Vídeo no documento de cena.
--
-- O documento (content_items.scene) passa a aceitar kind 'video': uma página de
-- sobreposições e uma linha do tempo (scene -> 'video') com clipes de vídeo da
-- biblioteca e legenda por palavra. A aplicação valida o formato completo; o banco
-- confere a forma básica e o tamanho, como já fazia para imagem e carrossel.
--
-- A checagem scene_media da fila passa a cobrir também os clipes: cada vídeo usado
-- precisa existir no workspace da peça, ser vídeo, não estar arquivado e ter licença
-- comercial válida no dia da publicação. As demais checagens não mudam.

alter table public.content_items drop constraint content_items_scene_shape;
alter table public.content_items
  add constraint content_items_scene_shape check (
    scene is null or (
      jsonb_typeof(scene) = 'object'
      and scene ->> 'schema' = '1'
      and scene ->> 'kind' in ('image', 'carousel', 'video')
      and jsonb_typeof(scene -> 'pages') = 'array'
      and jsonb_array_length(scene -> 'pages') between 1 and 10
      and (scene ->> 'kind' = 'video') = (jsonb_typeof(scene -> 'video') is not distinct from 'object')
      and octet_length(scene::text) <= 262144
    )
  );

create or replace function public.publication_scene_media_check(p_job public.publication_jobs)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_scene jsonb;
  v_on date := (p_job.scheduled_for at time zone 'America/Sao_Paulo')::date;
  v_total integer := 0;
  v_problems text[] := '{}';
  r record;
begin
  select c.scene into v_scene from public.content_items c where c.id = p_job.content_item_id;

  for r in
    select distinct ids.asset_id, ids.expected_kind, a.id as found_id, a.original_name, a.archived_at, a.organization_id, a.kind
    from (
      select (layer ->> 'assetId')::uuid as asset_id, 'image' as expected_kind
      from jsonb_array_elements(coalesce(v_scene -> 'pages', '[]'::jsonb)) page,
           jsonb_array_elements(coalesce(page -> 'layers', '[]'::jsonb)) layer
      where layer ->> 'type' = 'image'
        and layer ->> 'assetId' ~ '^[0-9a-fA-F-]{36}$'
      union
      select (clip ->> 'assetId')::uuid, 'video'
      from jsonb_array_elements(coalesce(v_scene -> 'video' -> 'clips', '[]'::jsonb)) clip
      where clip ->> 'assetId' ~ '^[0-9a-fA-F-]{36}$'
    ) ids
    left join public.media_assets a on a.id = ids.asset_id
  loop
    v_total := v_total + 1;
    if r.found_id is null or r.organization_id <> p_job.organization_id then
      v_problems := array_append(v_problems, 'mídia fora da biblioteca do workspace');
    elsif r.kind <> r.expected_kind then
      v_problems := array_append(v_problems, format('%s não é %s', r.original_name, case r.expected_kind when 'video' then 'vídeo' else 'imagem' end));
    elsif r.archived_at is not null then
      v_problems := array_append(v_problems, format('%s arquivada', r.original_name));
    elsif (public.media_active_license(r.found_id, v_on)).id is null then
      v_problems := array_append(v_problems, format('%s sem licença comercial válida em %s', r.original_name, to_char(v_on, 'DD/MM/YYYY')));
    end if;
  end loop;

  return jsonb_build_object(
    'check', 'scene_media', 'severity', 'error',
    'ok', cardinality(v_problems) = 0,
    'detail', case
      when v_total = 0 then 'O design não usa imagens nem vídeos da biblioteca.'
      when cardinality(v_problems) = 0 then format('%s mídia(s) do design com licença válida em %s.', v_total, to_char(v_on, 'DD/MM/YYYY'))
      else 'Mídias do design: ' || array_to_string(v_problems, '; ') || '.' end);
end;
$$;

revoke all on function public.publication_scene_media_check(public.publication_jobs) from public, anon, authenticated;

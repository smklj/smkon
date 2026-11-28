-- F4 (022): vídeo no documento de cena; clipes passam pela checagem de licença da fila.
\set ON_ERROR_STOP 1
\set owner_a 'af000000-0000-4000-8000-00000000000a'
begin;

select tests.create_user(:'owner_a', 'owner-a22@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
reset role;

insert into public.media_assets (organization_id, storage_path, kind, mime_type, size_bytes, original_name, uploaded_by)
values (:'org_a', :'org_a' || '/' || gen_random_uuid() || '.mp4', 'video', 'video/mp4', 1000, 'demo.mp4', :'owner_a')
returning id as vid_ok \gset
insert into public.media_assets (organization_id, storage_path, kind, mime_type, size_bytes, original_name, uploaded_by)
values (:'org_a', :'org_a' || '/' || gen_random_uuid() || '.mp4', 'video', 'video/mp4', 1000, 'sem-licenca.mp4', :'owner_a')
returning id as vid_nolicense \gset
insert into public.media_assets (organization_id, storage_path, kind, mime_type, size_bytes, original_name, uploaded_by)
values (:'org_a', :'org_a' || '/' || gen_random_uuid() || '.png', 'image', 'image/png', 1000, 'foto.png', :'owner_a')
returning id as img \gset
insert into public.media_licenses (organization_id, media_asset_id, license_type, licensor, allows_commercial_use, allows_modification)
values (:'org_a', :'vid_ok', 'own_production', 'SMKON', true, true), (:'org_a', :'img', 'own_production', 'SMKON', true, true);

insert into public.content_items (organization_id, created_by, title, caption, channels)
values (:'org_a', :'owner_a', 'Reels', 'Legenda', array['Instagram'])
returning id as item \gset

create or replace function pg_temp.video_scene(p_clips jsonb) returns jsonb language sql as $fn$
  select jsonb_build_object('schema', 1, 'kind', 'video', 'width', 1080, 'height', 1920,
    'pages', jsonb_build_array(jsonb_build_object('id', 'video', 'layers', '[]'::jsonb)),
    'video', jsonb_build_object('duration', 10, 'clips', p_clips));
$fn$;

-- 1. Forma no banco: vídeo exige linha do tempo; imagem não aceita
select tests.throws(
  format($q$update public.content_items set scene = jsonb_build_object('schema', 1, 'kind', 'video', 'width', 1080, 'height', 1920, 'pages', jsonb_build_array(jsonb_build_object('id', 'v', 'layers', '[]'::jsonb))) where id = %L$q$, :'item'),
  '23514', '1a vídeo sem linha do tempo recusado');
select tests.throws(
  format($q$update public.content_items set scene = jsonb_build_object('schema', 1, 'kind', 'image', 'width', 1080, 'height', 1080, 'pages', jsonb_build_array(jsonb_build_object('id', 'p', 'layers', '[]'::jsonb)), 'video', jsonb_build_object('duration', 1, 'clips', '[]'::jsonb)) where id = %L$q$, :'item'),
  '23514', '1b imagem com linha do tempo recusada');

create temp table job_v on commit drop as select * from public.publication_jobs where false;
insert into job_v (id, organization_id, content_item_id, content_version, content_hash, channel, scheduled_for, created_by)
values (gen_random_uuid(), :'org_a', :'item', 1, repeat('a', 64), 'Instagram', now() + interval '2 days', :'owner_a');
create temp view v_check as
select (select c from jsonb_array_elements(public.publication_checks(jsonb_populate_record(null::public.publication_jobs, to_jsonb(j)))) c where c ->> 'check' = 'scene_media') as c
from job_v j;

-- 2. Clipe licenciado: ok
update public.content_items set scene = pg_temp.video_scene(jsonb_build_array(
  jsonb_build_object('id', 'a', 'assetId', :'vid_ok', 'start', 0, 'in', 0, 'duration', 5))) where id = :'item';
select tests.ok((select (c ->> 'ok')::boolean and c ->> 'detail' like '1 mídia(s)%' from v_check), '2a clipe licenciado passa');

-- 3. Sem licença e imagem no lugar de vídeo: erro com o motivo
update public.content_items set scene = pg_temp.video_scene(jsonb_build_array(
  jsonb_build_object('id', 'a', 'assetId', :'vid_ok', 'start', 0, 'in', 0, 'duration', 3),
  jsonb_build_object('id', 'b', 'assetId', :'vid_nolicense', 'start', 3, 'in', 0, 'duration', 3),
  jsonb_build_object('id', 'c', 'assetId', :'img', 'start', 6, 'in', 0, 'duration', 3))) where id = :'item';
select tests.ok((select not (c ->> 'ok')::boolean and c ->> 'severity' = 'error' from v_check), '3a erro bloqueante');
select tests.ok((select c ->> 'detail' like '%sem-licenca.mp4 sem licença comercial válida%' from v_check), '3b aponta o vídeo sem licença');
select tests.ok((select c ->> 'detail' like '%foto.png não é vídeo%' from v_check), '3c imagem não serve de clipe');
select tests.ok((select c ->> 'detail' not like '%demo.mp4%' from v_check), '3d o licenciado não aparece como problema');

-- 4. Checagens de produto continuam rodando sobre o vídeo
select tests.ok(
  (select count(*) = 1 from job_v j, jsonb_array_elements(public.publication_checks(jsonb_populate_record(null::public.publication_jobs, to_jsonb(j)))) c where c ->> 'check' = 'scene_evidence'),
  '4a scene_evidence presente');

rollback;

-- Fábrica de Reels R6: pedidos de render MP4 da versão exata, worker só com service_role.
\set ON_ERROR_STOP 1
\set owner_a 'ae000000-0000-4000-8000-00000000000a'
\set viewer_a 'ae000000-0000-4000-8000-0000000000a2'
\set owner_b 'be000000-0000-4000-8000-00000000000b'
begin;

select tests.create_user(:'owner_a', 'owner-a24@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a24@smkon.test');
select tests.create_user(:'owner_b', 'owner-b24@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'viewer_a', 'viewer');

create or replace function pg_temp.video_scene(p_duration numeric) returns jsonb language sql as $fn$
  select jsonb_build_object('schema', 1, 'kind', 'video', 'width', 1080, 'height', 1920,
    'pages', jsonb_build_array(jsonb_build_object('id', 'video', 'layers', '[]'::jsonb)),
    'video', jsonb_build_object('duration', p_duration, 'clips', '[]'::jsonb));
$fn$;

insert into public.content_items (organization_id, created_by, title, caption, channels, scene)
values (:'org_a', :'owner_a', 'Reels A', 'Legenda', array['Instagram'], pg_temp.video_scene(10))
returning id as item, content_hash as hash1, version as v1 \gset
insert into public.content_items (organization_id, created_by, title, caption, channels, scene)
values (:'org_a', :'owner_a', 'Capa', 'Legenda', array['Instagram'],
        jsonb_build_object('schema', 1, 'kind', 'image', 'width', 1080, 'height', 1080,
          'pages', jsonb_build_array(jsonb_build_object('id', 'p', 'layers', '[]'::jsonb))))
returning id as image_item, content_hash as image_hash \gset
insert into public.content_items (organization_id, created_by, title, caption, channels, scene)
values (:'org_b', :'owner_b', 'Reels B', 'Legenda', array['Instagram'], pg_temp.video_scene(5))
returning id as item_b, content_hash as hash_b \gset

-- 1. Pedido: só owner/admin do workspace, versão atual, só vídeo
set local role authenticated;
select tests.login(:'owner_a');
select id as r1 from public.request_content_render(:'item', :'hash1') \gset
select tests.ok(
  (select status = 'queued' and requested_by = :'owner_a'::uuid and version = :'v1'::int and content_hash = :'hash1'
     and attempts = 0 and organization_id = :'org_a'::uuid
   from public.content_renders where id = :'r1'),
  '1a owner pede o render da versão salva; fica na fila'
);
select tests.ok(
  (select id = :'r1'::uuid from public.request_content_render(:'item', :'hash1')),
  '1b pedir de novo a mesma versão devolve o mesmo pedido'
);
select tests.throws(format('select public.request_content_render(%L, %L)', :'item', repeat('0', 64)),
  'stale_version', '1c hash diferente do atual é recusado');
select tests.throws(format('select public.request_content_render(%L, %L)', :'item', 'abc'),
  'invalid_hash', '1d hash mal formado é recusado');
select tests.throws(format('select public.request_content_render(%L, %L)', :'image_item', :'image_hash'),
  'not_a_video', '1e peça de imagem não tem render de vídeo');
select tests.throws(format('select public.request_content_render(%L, %L)', :'item_b', :'hash_b'),
  'forbidden', '1f peça de outro workspace: proibido');
select tests.login(:'viewer_a');
select tests.throws(format('select public.request_content_render(%L, %L)', :'item', :'hash1'),
  'forbidden', '1g viewer não pede render');
select tests.ok((select count(*) = 1 from public.content_renders), '1h viewer lê os pedidos do workspace');
select tests.login(:'owner_b');
select tests.ok((select count(*) = 0 from public.content_renders), '1i outro workspace não vê os pedidos');

-- 2. Cliente não escreve direto nem chama o worker
select tests.login(:'owner_a');
select tests.throws(format($q$update public.content_renders set status = 'done' where id = %L$q$, :'r1'), '42501', '2a update direto proibido');
select tests.throws(format($q$insert into public.content_renders (organization_id, content_item_id, content_version_id, version, content_hash, requested_by) select organization_id, content_item_id, content_version_id, version, content_hash, requested_by from public.content_renders where id = %L$q$, :'r1'), '42501', '2b insert direto proibido');
select tests.throws($q$select * from public.claim_content_render('w1')$q$, '42501', '2c cliente não reserva');
select tests.throws(format($q$select public.complete_content_render(%L, 'w1', '{}'::jsonb)$q$, :'r1'), '42501', '2d cliente não conclui');
select tests.throws(format($q$select public.fail_content_render(%L, 'w1', 'x', 'y')$q$, :'r1'), '42501', '2e cliente não falha');
reset role;

-- 3. Nova versão salva depois do pedido: o worker recebe a cena da versão pedida, não a atual
update public.content_items set scene = pg_temp.video_scene(12) where id = :'item';
select content_hash as hash2 from public.content_items where id = :'item' \gset
select tests.ok(:'hash1' <> :'hash2', '3a editar o vídeo cria versão nova (hash novo)');

set local role service_role;
select tests.throws($q$select * from public.claim_content_render('worker com espaço')$q$, 'invalid_worker', '3b nome de worker validado');
select tests.throws($q$select * from public.claim_content_render('w1', 10)$q$, 'invalid_lease', '3c lease validado');
select render_id as c1, scene as c1_scene, attempts as c1_attempts from public.claim_content_render('gh-actions/1') \gset
select tests.ok(:'c1' = :'r1' and (:'c1_scene')::jsonb -> 'video' ->> 'duration' = '10' and :'c1_attempts'::int = 1,
  '3d reserva o mais antigo com a cena do snapshot da versão pedida (10 s, não 12 s)');
select tests.ok((select count(*) = 0 from public.claim_content_render('gh-actions/2')), '3e fila vazia: nada para outro worker');
select tests.ok((select status = 'rendering' and worker = 'gh-actions/1' and claimed_at is not null from public.content_renders where id = :'r1'),
  '3f pedido em render com worker e horário');

-- 4. Conclusão confere o Storage
select tests.throws(format($q$select public.complete_content_render(%L, 'gh-actions/2', '{"size_bytes": 10}')$q$, :'r1'),
  'render_not_claimed', '4a outro worker não conclui');
select tests.throws(format($q$select public.complete_content_render(%L, 'gh-actions/1', '{"size_bytes": 10}')$q$, :'r1'),
  'render_upload_not_found', '4b sem arquivo no Storage: recusado');
reset role;
insert into storage.objects (bucket_id, name, metadata)
values ('content-renders', :'org_a' || '/' || :'item' || '/' || :'hash1' || '.mp4', '{"mimetype": "video/mp4", "size": 2048}');
set local role service_role;
select tests.throws(format($q$select public.complete_content_render(%L, 'gh-actions/1', '{"size_bytes": 999}')$q$, :'r1'),
  'render_upload_mismatch', '4c tamanho diferente do arquivo: recusado');
select tests.throws(format($q$select public.complete_content_render(%L, 'gh-actions/1', '{"size_bytes": 2048, "sha256": "x"}')$q$, :'r1'),
  '23514', '4d metadado inválido barrado pela tabela');
select public.complete_content_render(:'r1', 'gh-actions/1', jsonb_build_object(
  'size_bytes', 2048, 'sha256', repeat('a', 64), 'duration_seconds', 10, 'width', 1080, 'height', 1920,
  'frames', 300, 'video_codec', 'avc', 'audio_codec', 'aac', 'render_ms', 4200));
select tests.ok(
  (select status = 'done' and storage_path = :'org_a' || '/' || :'item' || '/' || :'hash1' || '.mp4' and size_bytes = 2048
     and frames = 300 and video_codec = 'avc' and audio_codec = 'aac' and finished_at is not null
   from public.content_renders where id = :'r1'),
  '4e render pronto com caminho da versão e metadados'
);
select tests.ok((select count(*) >= 3 from public.audit_log where table_name = 'content_renders' and record_id = :'r1'),
  '4f pedido, reserva e conclusão ficam no audit_log');
reset role;

-- 5. Leitura do arquivo: membros do workspace, mais ninguém
set local role authenticated;
select tests.login(:'viewer_a');
select tests.ok((select count(*) = 1 from storage.objects where bucket_id = 'content-renders'), '5a viewer do workspace lê o MP4');
select tests.login(:'owner_b');
select tests.ok((select count(*) = 0 from storage.objects where bucket_id = 'content-renders'), '5b outro workspace não lê o MP4');

-- 6. Versão já pronta não renderiza de novo; a versão nova sim
select tests.login(:'owner_a');
select tests.throws(format('select public.request_content_render(%L, %L)', :'item', :'hash1'),
  'stale_version', '6a a versão antiga não é mais a atual');
select id as r2 from public.request_content_render(:'item', :'hash2') \gset
select tests.ok(:'r2' <> :'r1', '6b versão nova ganha pedido novo');

-- 7. Cancelar só na fila
select tests.login(:'viewer_a');
select tests.throws(format('select public.cancel_content_render(%L)', :'r2'), 'forbidden', '7a viewer não cancela');
select tests.login(:'owner_a');
select tests.throws(format('select public.cancel_content_render(%L)', :'r1'), 'render_not_queued', '7b pronto não cancela');
select tests.ok((select status = 'canceled' from public.cancel_content_render(:'r2')), '7c owner cancela pedido na fila');
select id as r3 from public.request_content_render(:'item', :'hash2') \gset
select tests.ok(:'r3' <> :'r2', '7d depois de cancelar, pode pedir de novo');
reset role;

-- 8. Falha: passageira volta à fila até 3 tentativas; do documento falha de vez
set local role service_role;
select render_id as c3 from public.claim_content_render('gh-actions/3') \gset
select tests.throws(format($q$select public.fail_content_render(%L, 'gh-actions/3', 'Bad Code', 'x')$q$, :'c3'), 'invalid_error_code', '8a código de erro validado');
select tests.ok((select status = 'queued' and worker is null and claimed_at is null and error_code = 'network'
                 from public.fail_content_render(:'c3', 'gh-actions/3', 'network', 'timeout no download', true)),
  '8b erro passageiro devolve à fila com o último erro');
select render_id as c3b, attempts as c3_att from public.claim_content_render('gh-actions/3') \gset
select tests.ok(:'c3b' = :'r3' and :'c3_att'::int = 2, '8c segunda tentativa conta');
select tests.ok((select status = 'failed' and error_code = 'media_missing' and finished_at is not null
                 from public.fail_content_render(:'c3', 'gh-actions/3', 'media_missing', 'um vídeo saiu da biblioteca', false)),
  '8d erro do documento falha de vez');

-- 9. Lease vencido: volta à fila; na 3ª tentativa falha com worker_timeout
reset role;
insert into public.content_items (organization_id, created_by, title, caption, channels, scene)
values (:'org_a', :'owner_a', 'Reels C', 'Legenda', array['Instagram'], pg_temp.video_scene(8))
returning id as item_c, content_hash as hash_c \gset
set local role authenticated;
select tests.login(:'owner_a');
select id as r4 from public.request_content_render(:'item_c', :'hash_c') \gset
reset role;
set local role service_role;
select render_id as c4 from public.claim_content_render('gh-actions/4') \gset
reset role;
update public.content_renders set claimed_at = now() - interval '2 hours' where id = :'r4';
set local role service_role;
select render_id as c4b, attempts as c4_att from public.claim_content_render('gh-actions/5', 1800) \gset
select tests.ok(:'c4b' = :'r4' and :'c4_att'::int = 2, '9a lease vencido volta à fila e é reservado de novo');
reset role;
update public.content_renders set claimed_at = now() - interval '2 hours', attempts = 3 where id = :'r4';
set local role service_role;
select tests.ok((select count(*) = 0 from public.claim_content_render('gh-actions/6', 1800)), '9b na 3ª tentativa não volta à fila');
select tests.ok((select status = 'failed' and error_code = 'worker_timeout' from public.content_renders where id = :'r4'),
  '9c falha com worker_timeout');
reset role;

-- 10. Cota: 30 pedidos por workspace em 24 h
update public.content_renders set requested_at = now() where organization_id = :'org_a';
insert into public.content_renders (organization_id, content_item_id, content_version_id, version, content_hash, requested_by, status, finished_at, error_code)
select :'org_a', :'item', (select id from public.content_versions where content_item_id = :'item' order by version limit 1),
       1, :'hash1', :'owner_a', 'failed', now(), 'filler'
from generate_series(1, 26);
reset role;
insert into public.content_items (organization_id, created_by, title, caption, channels, scene)
values (:'org_a', :'owner_a', 'Reels D', 'Legenda', array['Instagram'], pg_temp.video_scene(6))
returning id as item_d, content_hash as hash_d \gset
set local role authenticated;
select tests.login(:'owner_a');
select tests.ok((select count(*) = 30 from public.content_renders where organization_id = :'org_a'), '10a 30 pedidos nas últimas 24 h');
select tests.throws(format('select public.request_content_render(%L, %L)', :'item_d', :'hash_d'), 'render_quota', '10b o 31º é recusado');
reset role;

rollback;

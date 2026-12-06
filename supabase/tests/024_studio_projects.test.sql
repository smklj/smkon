-- Content Studio PRO M2.2: projetos do Editor PRO na nuvem (RLS, papéis, concorrência, limites).
\set ON_ERROR_STOP 1
\set owner_a 'ad000000-0000-4000-8000-00000000000a'
\set analyst_a 'ad000000-0000-4000-8000-0000000000a3'
\set analyst_a2 'ad000000-0000-4000-8000-0000000000a4'
\set viewer_a 'ad000000-0000-4000-8000-0000000000a2'
\set owner_b 'bd000000-0000-4000-8000-00000000000b'
\set proj_a '5d000000-0000-4000-8000-0000000000a1'
\set proj_b '5d000000-0000-4000-8000-0000000000b1'
\set ver_1 '7d000000-0000-4000-8000-000000000001'
\set doc '{"schema":2,"kind":"image","width":1080,"height":1350,"pages":[{"id":"p1","nodes":[]}]}'
\set doc2 '{"schema":2,"kind":"image","width":1080,"height":1350,"pages":[{"id":"p1","nodes":[{"type":"group","id":"g","name":"G","children":[]}]}]}'
begin;

select tests.create_user(:'owner_a', 'owner-a24@smkon.test');
select tests.create_user(:'analyst_a', 'analyst-a24@smkon.test');
select tests.create_user(:'analyst_a2', 'analyst2-a24@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a24@smkon.test');
select tests.create_user(:'owner_b', 'owner-b24@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (:'org_a', :'analyst_a', 'analyst'), (:'org_a', :'analyst_a2', 'analyst'), (:'org_a', :'viewer_a', 'viewer');
set local role authenticated;

-- 1. Criar: base 0, autoria e tamanho pelo banco
select tests.login(:'analyst_a');
select version as v1 from public.studio_save_project(:'proj_a', :'org_a', 'Post de lançamento', :'doc'::jsonb, '[{"id":"g1","axis":"x","position":540}]'::jsonb, 0) \gset
select tests.ok(:v1 = 1, '1a analyst cria projeto na versão 1');
select tests.ok(
  (select created_by = :'analyst_a'::uuid and updated_by = :'analyst_a'::uuid and width = 1080 and height = 1350
          and jsonb_array_length(guides) = 1 and archived_at is null
   from public.studio_projects where id = :'proj_a'),
  '1b autoria, largura e altura vêm do banco'
);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''X'', %L::jsonb, ''[]''::jsonb, 0)', :'proj_a', :'org_a', :'doc'),
  'studio_version_conflict', '1c criar de novo o mesmo id é conflito (já existe na versão 1)'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', %L::jsonb, ''[]''::jsonb, 3)', :'org_a', :'doc'),
  'studio_project_not_found', '1d base > 0 para projeto inexistente é recusada'
);

-- 2. Forma mínima do documento
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', ''{"schema":1,"kind":"image","width":10,"height":10,"pages":[{}]}''::jsonb, ''[]''::jsonb, 0)', :'org_a'),
  'studio_projects_document_shape', '2a documento v1 é recusado'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', ''{"schema":2,"kind":"image","width":10,"height":10,"pages":[]}''::jsonb, ''[]''::jsonb, 0)', :'org_a'),
  'studio_projects_document_shape', '2b documento sem página é recusado'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', ''{"schema":2,"kind":"image","width":99999,"height":10,"pages":[{}]}''::jsonb, ''[]''::jsonb, 0)', :'org_a'),
  'studio_projects_document_shape', '2c largura acima de 8192 é recusada'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', jsonb_build_object(''schema'',2,''kind'',''image'',''width'',10,''height'',10,''pages'',jsonb_build_array(jsonb_build_object(''id'',repeat(''x'',400000)))), ''[]''::jsonb, 0)', :'org_a'),
  'studio_projects_document_shape', '2d documento acima do teto em bytes é recusado'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, '''', %L::jsonb, ''[]''::jsonb, 0)', :'org_a', :'doc'),
  '23514', '2e nome vazio é recusado'
);
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', %L::jsonb, ''{"a":1}''::jsonb, 0)', :'org_a', :'doc'),
  'studio_projects_guides_shape', '2f guias precisam ser lista'
);

-- 3. Concorrência otimista
select version as v2 from public.studio_save_project(:'proj_a', :'org_a', 'Post de lançamento', :'doc2'::jsonb, '[]'::jsonb, 1) \gset
select tests.ok(:v2 = 2, '3a gravar sobre a versão 1 sobe para a 2');
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''Outra aba'', %L::jsonb, ''[]''::jsonb, 1)', :'proj_a', :'org_a', :'doc'),
  'studio_version_conflict', '3b outra aba gravando sobre a versão 1 recebe conflito'
);
select tests.ok(
  (select name = 'Post de lançamento' and version = 2 and document = :'doc2'::jsonb from public.studio_projects where id = :'proj_a'),
  '3c o conflito não muda nada'
);

-- 3b. Trava de marca no banco (defesa em profundidade): analyst não muda, cria nem remove marca
\set brand_doc '{"schema":2,"kind":"image","width":1080,"height":1080,"pages":[{"id":"p1","nodes":[{"id":"logo","type":"rect","x":10,"y":10,"width":100,"height":40,"fill":"#FFFFFF","locked":"brand"},{"id":"t","type":"text","text":"Oi","x":1,"y":1}]}]}'
\set brand_moved '{"schema":2,"kind":"image","width":1080,"height":1080,"pages":[{"id":"p1","nodes":[{"id":"logo","type":"rect","x":99,"y":10,"width":100,"height":40,"fill":"#FFFFFF","locked":"brand"},{"id":"t","type":"text","text":"Oi","x":1,"y":1}]}]}'
\set brand_free_edit '{"schema":2,"kind":"image","width":1080,"height":1080,"pages":[{"id":"p1","nodes":[{"locked":"brand","fill":"#FFFFFF","height":40,"width":100,"y":10,"x":10,"type":"rect","id":"logo"},{"id":"t","type":"text","text":"Outro","x":300,"y":1}]}]}'
\set brand_group '{"schema":2,"kind":"image","width":1080,"height":1080,"pages":[{"id":"p1","nodes":[{"id":"logo","type":"rect","x":10,"y":10,"width":100,"height":40,"fill":"#FFFFFF","locked":"brand"},{"id":"g","type":"group","children":[{"id":"selo","type":"rect","locked":"brand","x":0,"y":0,"width":5,"height":5,"fill":"#F00"}]}]}]}'
\set proj_brand '5d000000-0000-4000-8000-0000000000c1'
select public.studio_save_project(:'proj_brand', :'org_a', 'Marca', :'brand_doc'::jsonb, '[]'::jsonb, 0);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''Marca'', %L::jsonb, ''[]''::jsonb, 1)', :'proj_brand', :'org_a', :'brand_moved'),
  'studio_brand_locked', '3d analyst não move camada da marca nem chamando a função direto'
);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''Marca'', %L::jsonb, ''[]''::jsonb, 1)', :'proj_brand', :'org_a', :'brand_group'),
  'studio_brand_locked', '3e nem cria marca dentro de grupo'
);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''Marca'', %L::jsonb, ''[]''::jsonb, 1)', :'proj_brand', :'org_a', :'doc'),
  'studio_brand_locked', '3f nem remove a marca'
);
select version as vbrand from public.studio_save_project(:'proj_brand', :'org_a', 'Marca', :'brand_free_edit'::jsonb, '[]'::jsonb, 1) \gset
select tests.ok(:vbrand = 2, '3g camada livre muda (ordem das chaves não importa)');
select tests.login(:'owner_a');
select version as vbrand2 from public.studio_save_project(:'proj_brand', :'org_a', 'Marca', :'brand_moved'::jsonb, '[]'::jsonb, 2) \gset
select tests.ok(:vbrand2 = 3, '3h owner altera a marca');
select tests.login(:'analyst_a');

-- 4. Papéis e isolamento
select tests.login(:'viewer_a');
select tests.ok((select count(*) = 1 from public.studio_projects where id = :'proj_a'), '4a viewer lê projetos do workspace');
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''V'', %L::jsonb, ''[]''::jsonb, 2)', :'proj_a', :'org_a', :'doc'),
  'forbidden', '4b viewer não grava'
);
select tests.throws(
  format('select public.studio_save_version(gen_random_uuid(), %L, ''manual'', ''V'', %L::jsonb)', :'proj_a', :'doc'),
  'forbidden', '4c viewer não grava versão'
);
select tests.throws(
  format('update public.studio_projects set name = ''x'' where id = %L', :'proj_a'),
  '42501', '4d ninguém atualiza a tabela direto (sem grant)'
);
select tests.throws(
  format('insert into public.studio_projects (id, organization_id, name, document, created_by, updated_by) values (gen_random_uuid(), %L, ''x'', %L::jsonb, %L, %L)', :'org_a', :'doc', :'viewer_a', :'viewer_a'),
  '42501', '4e ninguém insere direto (sem grant)'
);
select tests.throws(
  format('delete from public.studio_projects where id = %L', :'proj_a'),
  '42501', '4f ninguém apaga direto'
);
select tests.login(:'owner_b');
select tests.ok((select count(*) = 0 from public.studio_projects where id = :'proj_a'), '4g outro workspace não lê o projeto');
select tests.ok((select count(*) = 0 from public.studio_project_versions where project_id = :'proj_a'), '4h nem as versões');
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', %L::jsonb, ''[]''::jsonb, 0)', :'org_a', :'doc'),
  'forbidden', '4i não cria projeto em workspace de que não é membro'
);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''Roubo'', %L::jsonb, ''[]''::jsonb, 0)', :'proj_a', :'org_b', :'doc'),
  'studio_project_not_found', '4j id de outro workspace parece inexistente (não sobrescreve)'
);
select tests.throws(
  format('select public.studio_save_version(gen_random_uuid(), %L, ''manual'', ''X'', %L::jsonb)', :'proj_a', :'doc'),
  'studio_project_not_found', '4k não grava versão em projeto de outro workspace'
);
select tests.throws(
  format('select public.studio_archive_project(%L)', :'proj_a'),
  'studio_project_not_found', '4l não arquiva projeto de outro workspace'
);
select version as vb from public.studio_save_project(:'proj_b', :'org_b', 'Projeto B', :'doc'::jsonb, '[]'::jsonb, 0) \gset

-- 5. Versões: idempotência, organização pelo banco, limpeza por tipo
select tests.login(:'analyst_a');
select public.studio_save_version(:'ver_1', :'proj_a', 'manual', 'Aprovada pelo cliente', :'doc'::jsonb);
select public.studio_save_version(:'ver_1', :'proj_a', 'manual', 'Reenvio da fila', :'doc'::jsonb);
select tests.ok(
  (select count(*) = 1 and min(label) = 'Aprovada pelo cliente' and bool_and(organization_id = :'org_a'::uuid and created_by = :'analyst_a'::uuid)
   from public.studio_project_versions where id = :'ver_1'),
  '5a reenviar a mesma versão não duplica; organização e autor pelo banco'
);
select tests.throws(
  format('select public.studio_save_version(%L, %L, ''manual'', ''X'', %L::jsonb)', :'ver_1', :'proj_b', :'doc'),
  'studio_project_not_found', '5b id de versão não migra para projeto de outro workspace'
);
select tests.throws(
  format('select public.studio_save_version(gen_random_uuid(), %L, ''inventada'', ''X'', %L::jsonb)', :'proj_a', :'doc'),
  '23514', '5c tipo de versão fora da lista é recusado'
);
select public.studio_save_version(gen_random_uuid(), :'proj_a', 'auto', 'Automática', :'doc'::jsonb) from generate_series(1, 32);
select tests.ok(
  (select count(*) = 30 from public.studio_project_versions where project_id = :'proj_a' and kind = 'auto'),
  '5d só as 30 automáticas mais recentes ficam'
);
select tests.ok(
  (select count(*) = 1 from public.studio_project_versions where project_id = :'proj_a' and kind = 'manual'),
  '5e a limpeza das automáticas não toca nas manuais'
);
select public.studio_save_version(gen_random_uuid(), :'proj_a', 'conflito', 'Da nuvem', :'doc'::jsonb);
select tests.ok(
  (select count(*) = 1 from public.studio_project_versions where project_id = :'proj_a' and kind = 'conflito'),
  '5f versão de conflito é aceita'
);
select tests.throws(
  format('select public.studio_save_version(gen_random_uuid(), %L, ''auto'', ''X'', %L::jsonb) from generate_series(1, 90)', :'proj_a', :'doc'),
  'studio_limit_reached', '5g mais de 120 versões por hora no projeto é recusado'
);

-- 6. Taxa: 60 gravações por minuto por projeto
select public.studio_save_project(:'proj_a', :'org_a', 'Post de lançamento', :'doc'::jsonb, '[]'::jsonb, 2);
reset role;
update public.studio_projects set save_window_count = 60 where id = :'proj_a';
set local role authenticated;
select tests.login(:'analyst_a');
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''X'', %L::jsonb, ''[]''::jsonb, 3)', :'proj_a', :'org_a', :'doc'),
  'studio_rate_limited', '6a 61ª gravação no mesmo minuto é recusada'
);
reset role;
update public.studio_projects set save_window_start = now() - interval '2 minutes' where id = :'proj_a';
set local role authenticated;
select tests.login(:'analyst_a');
select version as v4 from public.studio_save_project(:'proj_a', :'org_a', 'Post de lançamento', :'doc'::jsonb, '[]'::jsonb, 3) \gset
select tests.ok(:v4 = 4 and (select save_window_count = 1 from public.studio_projects where id = :'proj_a'), '6b passado o minuto, a janela recomeça');

-- 7. Limite de projetos novos por hora
reset role;
insert into public.studio_projects (id, organization_id, name, document, created_by, updated_by)
select gen_random_uuid(), :'org_b', 'Lote ' || g, :'doc'::jsonb, :'owner_b', :'owner_b' from generate_series(1, 59) g;
set local role authenticated;
select tests.login(:'owner_b');
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', %L::jsonb, ''[]''::jsonb, 0)', :'org_b', :'doc'),
  'studio_limit_reached', '7a 61º projeto novo na mesma hora é recusado'
);

-- 8. Arquivar: analyst só o que criou; owner qualquer um; arquivado não grava; versões ficam
select tests.login(:'analyst_a2');
select tests.throws(format('select public.studio_archive_project(%L)', :'proj_a'), 'forbidden', '8a analyst não arquiva projeto de outra pessoa');
select tests.login(:'viewer_a');
select tests.throws(format('select public.studio_archive_project(%L)', :'proj_a'), 'forbidden', '8b viewer não arquiva');
select tests.login(:'analyst_a');
select public.studio_archive_project(:'proj_a');
select public.studio_archive_project(:'proj_a');
select tests.ok(
  (select archived_at is not null and archived_by = :'analyst_a'::uuid from public.studio_projects where id = :'proj_a'),
  '8c quem criou arquiva (de novo é idempotente)'
);
select tests.throws(
  format('select public.studio_save_project(%L, %L, ''X'', %L::jsonb, ''[]''::jsonb, 4)', :'proj_a', :'org_a', :'doc'),
  'studio_project_archived', '8d arquivado não recebe gravação'
);
select tests.throws(
  format('select public.studio_save_version(gen_random_uuid(), %L, ''manual'', ''X'', %L::jsonb)', :'proj_a', :'doc'),
  'studio_project_archived', '8e nem versão nova'
);
select tests.ok((select count(*) > 0 from public.studio_project_versions where project_id = :'proj_a'), '8f versões continuam guardadas');

-- 9. Anônimo não lê nem grava
reset role;
set local role anon;
select tests.throws('select count(*) from public.studio_projects', '42501', '9a anon não lê projetos');
select tests.throws(
  format('select public.studio_save_project(gen_random_uuid(), %L, ''X'', %L::jsonb, ''[]''::jsonb, 0)', :'org_a', :'doc'),
  '42501', '9b anon não chama a função'
);

-- 10. Auditoria: criação e arquivamento entram; autosave não
reset role;
select tests.ok(
  (select count(*) = 2 from public.audit_log where table_name = 'studio_projects' and record_id = :'proj_a'),
  '10a criação e arquivamento entram na auditoria; as gravações não'
);

rollback;

-- Fábrica de Reels R1: referências de outros criadores por link (só referência, nunca mídia).
\set ON_ERROR_STOP 1
\set owner_a 'ac000000-0000-4000-8000-00000000000a'
\set viewer_a 'ac000000-0000-4000-8000-0000000000a2'
\set owner_b 'bc000000-0000-4000-8000-00000000000b'
begin;

select tests.create_user(:'owner_a', 'owner-a23@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a23@smkon.test');
select tests.create_user(:'owner_b', 'owner-b23@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'viewer_a', 'viewer');

set local role authenticated;
select tests.login(:'owner_a');
insert into public.products (organization_id, name, source) values (:'org_a', 'Fone X', 'manual') returning id as prod_a \gset
select tests.login(:'owner_b');
insert into public.products (organization_id, name, source) values (:'org_b', 'Fone B', 'manual') returning id as prod_b \gset

-- 1. Inserção: autoria, datas e uso pelo banco
select tests.login(:'owner_a');
insert into public.creator_references
  (organization_id, url, platform, external_id, title, author_name, author_url, provider_name,
   metadata_source, metadata_fetched_at, product_id, hook_text, hook_tags, structure_notes)
values
  (:'org_a', 'https://www.tiktok.com/@loja/video/7300000000000000001', 'tiktok', '7300000000000000001',
   'Achado que vale cada centavo?', 'Loja', 'https://www.tiktok.com/@loja', 'TikTok',
   'oembed', now(), :'prod_a', 'Mostra o preço nos 2 primeiros segundos', array['achado', 'pergunta'],
   'Gancho com preço → teste → CTA')
returning id as ref_a \gset
select tests.ok(
  (select created_by = :'owner_a'::uuid and usage = 'reference_only' and archived_at is null and product_id = :'prod_a'::uuid
   from public.creator_references where id = :'ref_a'),
  '1a owner salva referência; autoria e uso vêm do banco'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, usage) values (%L, ''https://www.youtube.com/shorts/abcdefghijk'', ''youtube'', ''media'')', :'org_a'),
  '42501', '1b cliente não define usage (sem grant na coluna)'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, created_by) values (%L, ''https://www.youtube.com/shorts/abcdefghijk'', ''youtube'', %L)', :'org_a', :'viewer_a'),
  '42501', '1c cliente não define o autor'
);

-- 2. Integridade: host da plataforma, link único ativo, oEmbed coerente, tags fechadas
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://evil.example.com/@x/video/1'', ''tiktok'')', :'org_a'),
  'creator_references_host_matches_platform', '2a host fora da plataforma declarada é recusado'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://www.tiktok.com.evil.com/x'', ''tiktok'')', :'org_a'),
  'creator_references_host_matches_platform', '2b domínio parecido não passa'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''http://www.youtube.com/shorts/abcdefghijk'', ''youtube'')', :'org_a'),
  '23514', '2c só https'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://www.tiktok.com/@loja/video/7300000000000000001'', ''tiktok'')', :'org_a'),
  '23505', '2d o mesmo link ativo não entra duas vezes no workspace'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, metadata_source) values (%L, ''https://www.youtube.com/shorts/abcdefghij1'', ''youtube'', ''oembed'')', :'org_a'),
  'creator_references_oembed_coherent', '2e oEmbed sem data de leitura é recusado'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, hook_tags) values (%L, ''https://www.youtube.com/shorts/abcdefghij2'', ''youtube'', array[''inventada''])', :'org_a'),
  '23514', '2f tag de gancho fora da lista é recusada'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, product_id) values (%L, ''https://www.youtube.com/shorts/abcdefghij3'', ''youtube'', %L)', :'org_a', :'prod_b'),
  '23503', '2g produto de outro workspace não pode ser ligado'
);
insert into public.creator_references (organization_id, url, platform)
values (:'org_a', 'https://shopee.com.br/Fone-i.123.456', 'shopee') returning id as ref_shopee \gset
insert into public.creator_references (organization_id, url, platform)
values (:'org_a', 'https://produto.mercadolivre.com.br/MLB-123456-fone-_JM', 'mercado_livre') returning id as ref_ml \gset
insert into public.creator_references (organization_id, url, platform)
values (:'org_a', 'https://www.instagram.com/reel/Cabc123/', 'instagram') returning id as ref_ig \gset
select tests.ok(
  (select count(*) = 4 from public.creator_references where organization_id = :'org_a'),
  '2h links de Shopee, Mercado Livre e Instagram entram como referência manual'
);

select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, external_id) values (%L, ''https://www.tiktok.com/t/ZTabc123/'', ''tiktok'', ''7300000000000000001'')', :'org_a'),
  '23505', '2i o mesmo vídeo em outro formato de link (mesmo id) não duplica'
);
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform, author_url) values (%L, ''https://www.youtube.com/shorts/abcdefghij6'', ''youtube'', ''https://evil.example/@x'')', :'org_a'),
  'creator_references_author_url_official', '2j link do autor só em domínio oficial'
);

-- 3. Edição: só notas e produto; URL e metadados ficam fixos
update public.creator_references set notes = 'Usar a mesma estrutura', product_id = null where id = :'ref_a';
select tests.ok(
  (select notes = 'Usar a mesma estrutura' and product_id is null and updated_at >= created_at from public.creator_references where id = :'ref_a'),
  '3a owner edita notas e desliga o produto'
);
select tests.throws(format('update public.creator_references set url = ''https://www.tiktok.com/@outra/video/1'' where id = %L', :'ref_a'), '42501', '3b URL não muda');
select tests.throws(format('update public.creator_references set title = ''Outro'' where id = %L', :'ref_a'), '42501', '3c metadados não mudam');
select tests.throws(format('update public.creator_references set archived_at = now() where id = %L', :'ref_a'), '42501', '3d cliente não arquiva por update');
select tests.throws(format('delete from public.creator_references where id = %L', :'ref_a'), '42501', '3e cliente não apaga');

-- 4. Isolamento e papéis
select tests.login(:'viewer_a');
select tests.ok((select count(*) = 4 from public.creator_references), '4a viewer lê as referências do workspace');
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://www.youtube.com/shorts/abcdefghij4'', ''youtube'')', :'org_a'),
  'row-level security', '4b viewer não salva referência'
);
update public.creator_references set notes = 'viewer tentou' where id = :'ref_a';
select tests.ok(
  (select notes = 'Usar a mesma estrutura' from public.creator_references where id = :'ref_a'),
  '4c viewer não edita (RLS filtra o update)'
);
select tests.throws(format('select public.archive_creator_reference(%L)', :'ref_a'), 'forbidden', '4d viewer não arquiva');
select tests.login(:'owner_b');
select tests.ok((select count(*) = 0 from public.creator_references where organization_id = :'org_a'), '4e outro workspace não vê');
select tests.throws(format('select public.archive_creator_reference(%L)', :'ref_a'), 'reference_not_found', '4f outro workspace não arquiva');
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://www.youtube.com/shorts/abcdefghij5'', ''youtube'')', :'org_a'),
  'row-level security', '4g não salva em outro workspace'
);

-- 5. Arquivar: congela a linha e libera o link para ser salvo de novo
select tests.login(:'owner_a');
select public.archive_creator_reference(:'ref_a');
select tests.ok(
  (select archived_at is not null and archived_by = :'owner_a'::uuid from public.creator_references where id = :'ref_a'),
  '5a owner arquiva'
);
select public.archive_creator_reference(:'ref_a');
select tests.ok(true, '5b arquivar de novo é idempotente');
select tests.throws(format('update public.creator_references set notes = ''x'' where id = %L', :'ref_a'), 'reference_archived', '5c arquivada não muda');
insert into public.creator_references (organization_id, url, platform)
values (:'org_a', 'https://www.tiktok.com/@loja/video/7300000000000000001', 'tiktok');
select tests.ok(
  (select count(*) = 2 from public.creator_references where url = 'https://www.tiktok.com/@loja/video/7300000000000000001'),
  '5d link arquivado pode ser salvo de novo'
);

-- 6. Produto apagado: a referência (mesmo arquivada) fica, sem o vínculo
update public.creator_references set product_id = :'prod_a' where id = :'ref_shopee';
select public.archive_creator_reference(:'ref_shopee');
delete from public.products where id = :'prod_a';
select tests.ok(
  (select product_id is null and archived_at is not null from public.creator_references where id = :'ref_shopee'),
  '6a apagar o produto só desliga o vínculo'
);

-- 7. Limite de volume: 60 novas por hora por workspace
reset role;
insert into public.creator_references (organization_id, url, platform, created_by)
select :'org_b', format('https://www.youtube.com/shorts/lim%s', lpad(g::text, 8, '0')), 'youtube', :'owner_b'
from generate_series(1, 60) g;
set local role authenticated;
select tests.login(:'owner_b');
select tests.throws(
  format('insert into public.creator_references (organization_id, url, platform) values (%L, ''https://www.youtube.com/shorts/lim99999999'', ''youtube'')', :'org_b'),
  'reference_limit_reached', '7a 61ª referência na mesma hora é recusada'
);

-- 8. Auditoria
reset role;
select tests.ok(
  (select count(*) >= 2 from public.audit_log where table_name = 'creator_references' and record_id = :'ref_a'),
  '8a inserção e arquivamento entram na auditoria'
);

rollback;

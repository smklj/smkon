-- Loja L4: bucket privado dos arquivos de produto digital.
\set ON_ERROR_STOP 1
\set owner_a 'da000000-0000-4000-8000-00000000000a'
\set viewer_a 'dc000000-0000-4000-8000-0000000000a2'
\set owner_b 'db000000-0000-4000-8000-00000000000b'
begin;

select tests.create_user(:'owner_a', 'owner-a-digital@smkon.test');
select tests.create_user(:'viewer_a', 'viewer-a-digital@smkon.test');
select tests.create_user(:'owner_b', 'owner-b-digital@smkon.test');
set local role authenticated;
select tests.login(:'owner_a');
select workspace_id as org_a from public.ensure_workspace() \gset
select tests.login(:'owner_b');
select workspace_id as org_b from public.ensure_workspace() \gset
reset role;
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'viewer_a', 'viewer');

-- 1. Bucket privado, 50 MB
select tests.ok(
  (select not public and file_size_limit = 52428800 from storage.buckets where id = 'digital-products'),
  '1a bucket digital-products privado, 50 MB'
);

-- 2. Owner envia só no diretório da própria organização, com nome no padrão
set local role authenticated;
select tests.login(:'owner_a');
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values ('digital-products', :'org_a' || '/ebook v1.pdf', :'owner_a', :'owner_a', '{}');
select tests.ok(
  (select count(*) from storage.objects where bucket_id = 'digital-products' and name = :'org_a' || '/ebook v1.pdf') = 1,
  '2a owner envia e lê no próprio diretório'
);
select tests.throws(
  format('insert into storage.objects (bucket_id, name) values (''digital-products'', %L)', :'org_b' || '/x.pdf'),
  '42501', '2b owner não envia no diretório de outra organização'
);
select tests.throws(
  format('insert into storage.objects (bucket_id, name) values (''digital-products'', %L)', :'org_a' || '/../x.pdf'),
  '42501', '2c nome com travessia é recusado'
);

-- 3. Viewer da mesma organização, owner de outra e anônimo não leem
select tests.login(:'viewer_a');
select tests.ok((select count(*) from storage.objects where bucket_id = 'digital-products') = 0, '3a viewer não lê');
select tests.login(:'owner_b');
select tests.ok((select count(*) from storage.objects where bucket_id = 'digital-products') = 0, '3b outra organização não lê');
reset role;
set local role anon;
select tests.ok((select count(*) from storage.objects where bucket_id = 'digital-products') = 0, '3c anônimo não lê');
reset role;

rollback;

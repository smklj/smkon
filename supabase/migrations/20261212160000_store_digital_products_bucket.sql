-- SMKON Loja L4: bucket privado dos arquivos de produto digital.
-- - `digital-products`: privado; um diretório por organização (`<organization_id>/<arquivo>`).
-- - O comprador nunca lê o bucket direto: a rota de download confere pagamento, prazo e limite
--   (store_digital_deliveries) e gera uma URL assinada de 5 minutos com a chave de servidor.
-- - Owner/admin lê e envia arquivos só no diretório da própria organização; ninguém sobrescreve
--   nem apaga pela API (mesma regra do `content-media`).
-- - products.digital_asset_path aponta para o arquivo; a rota exige o prefixo da organização.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('digital-products', 'digital-products', false, 52428800, null)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

drop policy if exists "smkon digital: admins read" on storage.objects;
create policy "smkon digital: admins read" on storage.objects
  for select to authenticated
  using (bucket_id = 'digital-products' and public.media_folder_role(name) in ('owner', 'admin'));

drop policy if exists "smkon digital: admins upload" on storage.objects;
create policy "smkon digital: admins upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'digital-products'
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9._ -]{1,200}$'
    and public.media_folder_role(name) in ('owner', 'admin')
  );

comment on column public.products.digital_asset_path is
  'Arquivo no bucket privado digital-products, no formato <organization_id>/<arquivo>. Entregue só por URL assinada após pagamento aprovado.';

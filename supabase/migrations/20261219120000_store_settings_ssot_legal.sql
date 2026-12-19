-- SMKON Auditoria Lote 3 — Unificação idempotente de store_settings (SSOT Painel ↔ Loja) + dados legais Decreto 7.962/2013.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
--
-- Aditiva e 100% idempotente: garante que tanto bancos criados pelas migrations locais quanto
-- ambientes hospedados tenham o conjunto canônico de colunas de configuração da loja.

begin;

alter table public.store_settings
  add column if not exists store_tagline text,
  add column if not exists logo_url text,
  add column if not exists hero_banners jsonb not null default '[]'::jsonb,
  add column if not exists announcement_bar jsonb not null default '{"enabled":false,"text":""}'::jsonb,
  add column if not exists categories_nav jsonb not null default '[]'::jsonb,
  add column if not exists primary_color text not null default '#00F0FF',
  add column if not exists accent_color text not null default '#2563FF',
  add column if not exists support_email text,
  add column if not exists support_whatsapp text,
  add column if not exists social_links jsonb not null default '{}'::jsonb,
  add column if not exists shipping_origin_cep text not null default '01001000',
  add column if not exists free_shipping_min_cents integer,
  add column if not exists is_store_active boolean not null default true,
  add column if not exists legal_business_name text,
  add column if not exists legal_document text,
  add column if not exists legal_address text,
  add column if not exists support_hours_label text;

do $store_settings_ssot_checks$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_free_shipping_min_cents_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_free_shipping_min_cents_check
      check (free_shipping_min_cents is null or free_shipping_min_cents >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_shipping_origin_cep_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_shipping_origin_cep_check
      check (shipping_origin_cep ~ '^[0-9]{8}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_legal_lengths_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_legal_lengths_check
      check (
        (legal_business_name is null or char_length(legal_business_name) <= 160)
        and (legal_document is null or char_length(legal_document) <= 32)
        and (legal_address is null or char_length(legal_address) <= 300)
        and (support_hours_label is null or char_length(support_hours_label) <= 160)
      );
  end if;
end;
$store_settings_ssot_checks$;

commit;

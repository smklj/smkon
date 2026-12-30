-- SMKON Loja Virtual — Auditoria V3 (Completude Comercial, Operacional, Fiscal, Retenção e Q&A)
-- NÃO aplicar automaticamente no Supabase de produção sem autorização explícita do owner.
-- Totalmente idempotente e retrocompatível com todas as migrations anteriores.

begin;

-- ---------------------------------------------------------------------------
-- 1. Extensão de products (atributos fiscais, Google Shopping, vídeo e SEO)
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists brand text check (brand is null or char_length(brand) <= 100),
  add column if not exists gtin_ean text check (gtin_ean is null or gtin_ean ~ '^[0-9]{8,14}$'),
  add column if not exists ncm text check (ncm is null or ncm ~ '^[0-9]{8}$'),
  add column if not exists cost_cents integer check (cost_cents is null or cost_cents >= 0),
  add column if not exists video_url text check (video_url is null or char_length(video_url) <= 2048),
  add column if not exists seo_title text check (seo_title is null or char_length(seo_title) <= 120),
  add column if not exists seo_description text check (seo_description is null or char_length(seo_description) <= 320);

-- ---------------------------------------------------------------------------
-- 2. Extensão de store_settings (Desconto PIX, alertas e pixels de marketing)
-- ---------------------------------------------------------------------------
alter table public.store_settings
  add column if not exists pix_discount_percent numeric(5,2)
    check (pix_discount_percent is null or (pix_discount_percent > 0 and pix_discount_percent <= 30)),
  add column if not exists store_alert_email text check (store_alert_email is null or char_length(store_alert_email) <= 200),
  add column if not exists meta_pixel_id text check (meta_pixel_id is null or meta_pixel_id ~ '^[0-9]{5,32}$'),
  add column if not exists ga4_measurement_id text check (ga4_measurement_id is null or ga4_measurement_id ~ '^G-[A-Z0-9]{4,20}$'),
  add column if not exists google_ads_id text check (google_ads_id is null or google_ads_id ~ '^AW-[0-9]{5,20}$'),
  add column if not exists tiktok_pixel_id text check (tiktok_pixel_id is null or tiktok_pixel_id ~ '^[A-Z0-9]{6,32}$');

-- ---------------------------------------------------------------------------
-- 3. Extensão de store_coupons (Frete grátis e 1 uso por cliente)
-- ---------------------------------------------------------------------------
alter table public.store_coupons
  add column if not exists free_shipping boolean not null default false,
  add column if not exists one_per_customer boolean not null default false;

-- ---------------------------------------------------------------------------
-- 4. Extensão de store_orders (CPF/CNPJ, Desconto PIX, NF-e, Etiqueta ME e Lifecycle)
-- ---------------------------------------------------------------------------
alter table public.store_orders
  add column if not exists customer_document text check (customer_document is null or customer_document ~ '^[0-9]{11,14}$'),
  add column if not exists customer_document_type text check (customer_document_type is null or customer_document_type in ('CPF', 'CNPJ')),
  add column if not exists pix_discount_cents integer not null default 0 check (pix_discount_cents >= 0),
  add column if not exists invoice_number text check (invoice_number is null or char_length(invoice_number) <= 60),
  add column if not exists invoice_key text check (invoice_key is null or invoice_key ~ '^[0-9]{44}$'),
  add column if not exists invoice_url text check (invoice_url is null or char_length(invoice_url) <= 2048),
  add column if not exists melhor_envio_order_id text check (melhor_envio_order_id is null or char_length(melhor_envio_order_id) <= 120),
  add column if not exists melhor_envio_label_url text check (melhor_envio_label_url is null or char_length(melhor_envio_label_url) <= 2048),
  add column if not exists pix_reminded_at timestamptz,
  add column if not exists review_invited_at timestamptz;

create index if not exists store_orders_customer_email_idx
  on public.store_orders (organization_id, lower(customer_email), created_at desc);

create index if not exists store_orders_lifecycle_idx
  on public.store_orders (status, payment_method, created_at)
  where status in ('pending_payment', 'delivered');

-- ---------------------------------------------------------------------------
-- 5. Avise-me quando chegar (Back-in-stock)
-- ---------------------------------------------------------------------------
create table if not exists public.store_back_in_stock_alerts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  customer_email text not null check (char_length(trim(customer_email)) between 5 and 200),
  customer_name text check (customer_name is null or char_length(customer_name) <= 120),
  notified_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists store_back_in_stock_pending_uidx
  on public.store_back_in_stock_alerts (organization_id, product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(customer_email))
  where notified_at is null;

alter table public.store_back_in_stock_alerts enable row level security;
revoke all on public.store_back_in_stock_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.store_back_in_stock_alerts to service_role;
grant select on public.store_back_in_stock_alerts to authenticated;

create policy "members read back in stock alerts"
  on public.store_back_in_stock_alerts for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_back_in_stock_alerts.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- ---------------------------------------------------------------------------
-- 6. Carrinhos Abandonados (Recuperação automática)
-- ---------------------------------------------------------------------------
create table if not exists public.store_abandoned_carts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_email text not null check (char_length(trim(customer_email)) between 5 and 200),
  customer_name text check (customer_name is null or char_length(customer_name) <= 140),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 32),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  recovered_order_id uuid references public.store_orders(id) on delete set null,
  reminder_count integer not null default 0 check (reminder_count >= 0),
  last_reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists store_abandoned_carts_org_pending_idx
  on public.store_abandoned_carts (organization_id, updated_at desc)
  where recovered_order_id is null;

alter table public.store_abandoned_carts enable row level security;
revoke all on public.store_abandoned_carts from public, anon, authenticated;
grant select, insert, update, delete on public.store_abandoned_carts to service_role;
grant select on public.store_abandoned_carts to authenticated;

create policy "owners admins read abandoned carts"
  on public.store_abandoned_carts for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_abandoned_carts.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- ---------------------------------------------------------------------------
-- 7. Newsletter (LGPD com opt-in e token de descadastro)
-- ---------------------------------------------------------------------------
create table if not exists public.store_newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (char_length(trim(email)) between 5 and 200),
  name text check (name is null or char_length(name) <= 120),
  source text not null default 'footer' check (char_length(source) <= 60),
  consent_at timestamptz not null default now(),
  unsubscribed_at timestamptz,
  unsubscribe_token_hash text not null check (unsubscribe_token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);

create unique index if not exists store_newsletter_org_email_uidx
  on public.store_newsletter_subscribers (organization_id, lower(email));

alter table public.store_newsletter_subscribers enable row level security;
revoke all on public.store_newsletter_subscribers from public, anon, authenticated;
grant select, insert, update, delete on public.store_newsletter_subscribers to service_role;
grant select on public.store_newsletter_subscribers to authenticated;

create policy "owners admins read newsletter"
  on public.store_newsletter_subscribers for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_newsletter_subscribers.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- ---------------------------------------------------------------------------
-- 8. Perguntas & Respostas na PDP (Q&A com moderação)
-- ---------------------------------------------------------------------------
create table if not exists public.store_product_questions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  author_name text not null check (char_length(trim(author_name)) between 2 and 100),
  author_email text not null check (char_length(trim(author_email)) between 5 and 200),
  question text not null check (char_length(trim(question)) between 8 and 800),
  answer text check (answer is null or char_length(trim(answer)) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'answered', 'rejected')),
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists store_product_questions_product_idx
  on public.store_product_questions (product_id, status, created_at desc);

alter table public.store_product_questions enable row level security;
revoke all on public.store_product_questions from public, anon, authenticated;
grant select, insert, update, delete on public.store_product_questions to service_role;
grant select, update on public.store_product_questions to authenticated;

create policy "owners admins support manage product questions"
  on public.store_product_questions for all to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_product_questions.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'support')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_product_questions.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'support')
  ));

-- ---------------------------------------------------------------------------
-- 9. Solicitações de Troca e Devolução (RMA — CDC 7 dias / garantia)
-- ---------------------------------------------------------------------------
create table if not exists public.store_return_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid not null references public.store_orders(id) on delete cascade,
  order_code text not null,
  customer_email text not null,
  reason text not null check (reason in ('regret_7d', 'defect', 'damaged_in_transit', 'wrong_item', 'other')),
  details text not null check (char_length(trim(details)) between 10 and 2000),
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'label_sent', 'received', 'refunded', 'rejected')),
  reverse_tracking_code text,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists store_return_requests_org_idx
  on public.store_return_requests (organization_id, status, created_at desc);

alter table public.store_return_requests enable row level security;
revoke all on public.store_return_requests from public, anon, authenticated;
grant select, insert, update, delete on public.store_return_requests to service_role;
grant select, update on public.store_return_requests to authenticated;

create policy "owners admins support manage returns"
  on public.store_return_requests for all to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_return_requests.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'support')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_return_requests.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'support')
  ));

-- ---------------------------------------------------------------------------
-- 10. Pool de Chaves de Licença Únicas (infoprodutos/PDV)
-- ---------------------------------------------------------------------------
create table if not exists public.store_license_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  license_key text not null check (char_length(trim(license_key)) between 4 and 200),
  status text not null default 'available' check (status in ('available', 'assigned', 'revoked')),
  order_id uuid references public.store_orders(id) on delete set null,
  order_item_id uuid references public.store_order_items(id) on delete set null,
  assigned_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, product_id, license_key)
);

create index if not exists store_license_keys_available_idx
  on public.store_license_keys (product_id, created_at asc)
  where status = 'available';

alter table public.store_license_keys enable row level security;
revoke all on public.store_license_keys from public, anon, authenticated;
grant select, insert, update, delete on public.store_license_keys to service_role;
grant select, insert, update, delete on public.store_license_keys to authenticated;

create policy "owners admins manage license keys"
  on public.store_license_keys for all to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_license_keys.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = store_license_keys.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- ---------------------------------------------------------------------------
-- 11. OTP para Portal do Cliente (Meus Pedidos sem senha)
-- ---------------------------------------------------------------------------
create table if not exists public.store_customer_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null check (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists store_customer_otps_email_idx
  on public.store_customer_otps (lower(email), created_at desc);

alter table public.store_customer_otps enable row level security;
revoke all on public.store_customer_otps from public, anon, authenticated;
grant select, insert, update, delete on public.store_customer_otps to service_role;

-- ---------------------------------------------------------------------------
-- 12. Atualização retrocompatível de store_create_order
--     (suporta CPF/CNPJ, observações, desconto PIX real e cupom 1x/cliente + frete grátis)
-- ---------------------------------------------------------------------------
create or replace function public.store_create_order(
  p_organization_id uuid,
  p_order_code text,
  p_access_token_hash text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_items jsonb,
  p_coupon_code text default null,
  p_shipping_cents integer default 0,
  p_shipping_provider text default null,
  p_shipping_service_id text default null,
  p_shipping_service_name text default null,
  p_shipping_carrier text default null,
  p_shipping_delivery_days integer default null,
  p_payment_provider text default 'none',
  p_payment_method text default null,
  p_customer_document text default null,
  p_customer_document_type text default null,
  p_notes text default null,
  p_pix_discount_cents integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_prod record;
  v_var record;
  v_variant_id uuid;
  v_unit integer;
  v_label text;
  v_sku text;
  v_qty integer;
  v_subtotal integer := 0;
  v_discount integer := 0;
  v_pix_discount integer := 0;
  v_shipping integer := greatest(coalesce(p_shipping_cents, 0), 0);
  v_total integer;
  v_has_physical boolean := false;
  v_has_digital boolean := false;
  v_coupon record;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_clean_coupon text := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');
  v_clean_doc text := nullif(regexp_replace(coalesce(p_customer_document, ''), '[^0-9]', '', 'g'), '');
  v_doc_type text := case
    when upper(coalesce(p_customer_document_type, '')) in ('CPF', 'CNPJ') then upper(p_customer_document_type)
    when v_clean_doc is not null and length(v_clean_doc) = 14 then 'CNPJ'
    when v_clean_doc is not null and length(v_clean_doc) = 11 then 'CPF'
    else null
  end;
  v_clean_notes text := nullif(left(trim(coalesce(p_notes, '')), 1000), '');
  v_pix_pct numeric := 0;
  v_prev_uses integer := 0;
begin
  if p_organization_id is null or p_order_code is null or p_access_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_order_parameters' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'invalid_order_items' using errcode = '22023';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items)
    order by (value->>'product_id'), coalesce(value->>'variant_id', '')
  loop
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty <= 0 or v_qty > 100 then
      raise exception 'invalid_item_quantity' using errcode = '22023';
    end if;
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;

    select p.id, p.name, p.price_cents, p.status, p.is_published_in_store, p.fulfillment_mode,
           p.stock_quantity, p.track_inventory, p.sku, p.variant_option_names
      into v_prod
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.organization_id = p_organization_id
    for update;

    if v_prod.id is null or not v_prod.is_published_in_store or v_prod.status <> 'active' then
      raise exception 'product_unavailable' using errcode = 'P0002';
    end if;

    if v_prod.fulfillment_mode = 'external_affiliate' then
      raise exception 'external_product_cannot_checkout' using errcode = '22023';
    end if;

    if cardinality(v_prod.variant_option_names) > 0 and v_variant_id is null then
      raise exception 'variant_required' using errcode = '22023';
    end if;
    if cardinality(v_prod.variant_option_names) = 0 and v_variant_id is not null then
      raise exception 'variant_unavailable' using errcode = 'P0002';
    end if;

    if v_variant_id is not null then
      select v.id, v.option_values, v.sku, v.price_cents, v.stock_quantity, v.is_active
        into v_var
      from public.product_variants v
      where v.id = v_variant_id
        and v.product_id = v_prod.id
        and v.organization_id = p_organization_id
      for update;

      if v_var.id is null or not v_var.is_active then
        raise exception 'variant_unavailable' using errcode = 'P0002';
      end if;

      v_unit := coalesce(v_var.price_cents, v_prod.price_cents);
      v_sku := coalesce(v_var.sku, v_prod.sku);
      select string_agg(t.n || ': ' || t.val, ' · ' order by t.i)
        into v_label
      from unnest(v_prod.variant_option_names, v_var.option_values) with ordinality as t(n, val, i);
    else
      v_unit := v_prod.price_cents;
      v_sku := v_prod.sku;
      v_label := null;
    end if;

    if v_unit is null or v_unit <= 0 then
      raise exception 'product_price_unavailable' using errcode = '22023';
    end if;

    if v_prod.fulfillment_mode = 'internal_physical' then
      v_has_physical := true;
      if v_prod.track_inventory then
        if v_variant_id is not null then
          if v_var.stock_quantity < v_qty then
            raise exception 'insufficient_stock' using errcode = 'P0001';
          end if;
          update public.product_variants
          set stock_quantity = stock_quantity - v_qty, updated_at = now()
          where id = v_variant_id;
        else
          if v_prod.stock_quantity < v_qty then
            raise exception 'insufficient_stock' using errcode = 'P0001';
          end if;
          update public.products
          set stock_quantity = stock_quantity - v_qty,
              updated_at = now()
          where id = v_prod.id;
        end if;
      end if;
    else
      v_has_digital := true;
    end if;

    v_subtotal := v_subtotal + v_unit * v_qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_prod.id,
      'product_name', v_prod.name,
      'fulfillment_mode', v_prod.fulfillment_mode,
      'variant_id', v_variant_id,
      'variant_label', v_label,
      'sku', v_sku,
      'unit_price_cents', v_unit,
      'quantity', v_qty
    ));
  end loop;

  if not v_has_physical then
    v_shipping := 0;
  elsif p_shipping_address is null or jsonb_typeof(p_shipping_address) <> 'object' then
    raise exception 'shipping_address_required' using errcode = '22023';
  end if;

  if v_clean_coupon is not null then
    select * into v_coupon
    from public.store_coupons c
    where c.organization_id = p_organization_id
      and c.code = v_clean_coupon
      and c.active = true
      and (c.expires_at is null or c.expires_at > now())
    for update;

    if v_coupon.id is null then
      raise exception 'coupon_invalid' using errcode = 'P0001';
    end if;
    if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
      raise exception 'coupon_limit_reached' using errcode = 'P0001';
    end if;
    if v_subtotal < v_coupon.min_order_cents then
      raise exception 'coupon_min_order_not_met' using errcode = 'P0001';
    end if;

    if coalesce(v_coupon.one_per_customer, false) then
      select count(*) into v_prev_uses
      from public.store_orders o
      where o.organization_id = p_organization_id
        and o.coupon_code = v_clean_coupon
        and o.status not in ('cancelled', 'refunded')
        and (
          lower(o.customer_email) = lower(trim(p_customer_email))
          or (v_clean_doc is not null and o.customer_document = v_clean_doc)
        );
      if v_prev_uses > 0 then
        raise exception 'coupon_already_used_by_customer' using errcode = 'P0001';
      end if;
    end if;

    if v_coupon.discount_type = 'percent' then
      v_discount := round((v_subtotal::numeric * v_coupon.discount_value) / 100.0)::integer;
    else
      v_discount := least(v_coupon.discount_value, v_subtotal);
    end if;

    if coalesce(v_coupon.free_shipping, false) then
      v_shipping := 0;
    end if;

    update public.store_coupons
    set used_count = used_count + 1, updated_at = now()
    where id = v_coupon.id;
  end if;

  -- Desconto PIX real (calculado autoritativamente pela configuração da loja)
  if p_payment_method = 'pix' then
    select coalesce(s.pix_discount_percent, 0) into v_pix_pct
    from public.store_settings s
    where s.organization_id = p_organization_id;

    if v_pix_pct > 0 and v_pix_pct <= 30 then
      v_pix_discount := floor(((greatest(v_subtotal - v_discount, 0))::numeric * v_pix_pct) / 100.0)::integer;
    elsif coalesce(p_pix_discount_cents, 0) > 0 then
      v_pix_discount := least(p_pix_discount_cents, greatest(v_subtotal - v_discount, 0));
    end if;
  end if;

  v_discount := v_discount + v_pix_discount;
  v_total := greatest(v_subtotal - v_discount + v_shipping, 0);

  insert into public.store_orders (
    organization_id, order_code, access_token_hash,
    customer_name, customer_email, customer_phone,
    customer_document, customer_document_type,
    shipping_address, has_physical_items, has_digital_items,
    status, payment_status, payment_provider, payment_method,
    coupon_code, subtotal_cents, discount_cents, pix_discount_cents, shipping_cents, total_cents,
    shipping_provider, shipping_service_id, shipping_service_name,
    shipping_carrier, shipping_delivery_days,
    shipping_status, notes
  )
  values (
    p_organization_id, p_order_code, p_access_token_hash,
    trim(p_customer_name), lower(trim(p_customer_email)), trim(p_customer_phone),
    v_clean_doc, v_doc_type,
    case when v_has_physical then p_shipping_address else null end,
    v_has_physical, v_has_digital,
    'pending_payment', 'pending', coalesce(p_payment_provider, 'none'), p_payment_method,
    v_clean_coupon, v_subtotal, v_discount, v_pix_discount, v_shipping, v_total,
    case when v_has_physical then p_shipping_provider else 'digital' end,
    case when v_has_physical then p_shipping_service_id else null end,
    case when v_has_physical then p_shipping_service_name else 'Entrega Digital' end,
    case when v_has_physical then p_shipping_carrier else 'SMKON Digital' end,
    case when v_has_physical then p_shipping_delivery_days else 0 end,
    case when v_has_physical then 'awaiting_payment' else 'not_required' end,
    v_clean_notes
  )
  returning id into v_order_id;

  insert into public.store_order_items (
    organization_id, order_id, product_id, variant_id, variant_label, sku,
    product_name, fulfillment_mode, unit_price_cents, quantity, total_cents
  )
  select
    p_organization_id,
    v_order_id,
    (l->>'product_id')::uuid,
    nullif(l->>'variant_id', '')::uuid,
    nullif(l->>'variant_label', ''),
    nullif(l->>'sku', ''),
    l->>'product_name',
    l->>'fulfillment_mode',
    (l->>'unit_price_cents')::integer,
    (l->>'quantity')::integer,
    ((l->>'unit_price_cents')::integer * (l->>'quantity')::integer)
  from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_code', p_order_code,
    'subtotal_cents', v_subtotal,
    'discount_cents', v_discount,
    'pix_discount_cents', v_pix_discount,
    'shipping_cents', v_shipping,
    'total_cents', v_total,
    'has_physical_items', v_has_physical,
    'has_digital_items', v_has_digital
  );
end;
$$;

revoke all on function public.store_create_order(
  uuid, text, text, text, text, text, jsonb, jsonb,
  text, integer, text, text, text, text, integer, text, text,
  text, text, text, integer
) from public, anon, authenticated;

grant execute on function public.store_create_order(
  uuid, text, text, text, text, text, jsonb, jsonb,
  text, integer, text, text, text, text, integer, text, text,
  text, text, text, integer
) to service_role;

-- 13. Inclui customer_document na redação recursiva de auditoria
create or replace function public.audit_redact(payload jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when payload is null then null
    when jsonb_typeof(payload) = 'array' then (
      select coalesce(jsonb_agg(public.audit_redact(elem)), '[]'::jsonb)
      from jsonb_array_elements(payload) as elem
    )
    when jsonb_typeof(payload) = 'object' then (
      select coalesce(
        jsonb_object_agg(
          e.key,
          case
            when e.key <> 'content_hash'
             and e.key ~* '(token|secret|password|hash|key|email|phone|cpf|cnpj|address|whatsapp|client_ip|shareToken|customer_name|customer_email|customer_phone|customer_document)'
              then to_jsonb('[oculto]'::text)
            when jsonb_typeof(e.value) in ('object', 'array')
              then public.audit_redact(e.value)
            else e.value
          end
        ),
        '{}'::jsonb
      )
      from jsonb_each(payload) as e
    )
    else payload
  end;
$$;

commit;

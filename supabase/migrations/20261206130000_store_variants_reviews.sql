-- Loja L1b — variações de produto e avaliações de compra verificada.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita (skill smkon-migration).
--
-- O que entra (tudo aditivo, sem apagar dado):
--   1. products.variant_option_names: nomes dos eixos da variação ("Cor", "Tamanho"), até 3.
--   2. product_variants: combinação de valores, SKU, preço, estoque e foto próprios.
--      products.stock_quantity passa a ser a soma das variações ativas (gatilho), para card e
--      listagem continuarem lendo um único número.
--   3. store_order_items: variant_id, variant_label e sku (retrato do que foi comprado).
--   4. store_create_order: mesmo contrato (p_items jsonb), agora com variant_id opcional por item.
--      Produto com variação exige variant_id; preço e estoque vêm da variação, travada com FOR UPDATE.
--   5. store_confirm_payment: cancelamento/reembolso devolve o estoque à variação certa.
--   6. product_reviews: só de item de pedido pago (order_item_id obrigatório e único), moderação
--      pending/approved/rejected. Envio só por store_submit_review (service_role), que confere o
--      token de acesso do pedido e se o item já pode ser avaliado.

begin;

-- ---------------------------------------------------------------------------
-- 1. Eixos de variação no produto
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists variant_option_names text[] not null default '{}'::text[];

do $store_variants_products$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass and conname = 'products_variant_option_names_check'
  ) then
    alter table public.products
      add constraint products_variant_option_names_check check (
        cardinality(variant_option_names) <= 3
        and array_position(variant_option_names, null) is null
      );
  end if;
end;
$store_variants_products$;

comment on column public.products.variant_option_names is
  'Eixos de variação na ordem de exibição (ex.: {Cor,Tamanho}). Vazio = produto sem variação.';

-- ---------------------------------------------------------------------------
-- 2. Variações
-- ---------------------------------------------------------------------------
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  option_values text[] not null check (
    cardinality(option_values) between 1 and 3 and array_position(option_values, null) is null
  ),
  sku text check (sku is null or char_length(sku) between 1 and 80),
  price_cents integer check (price_cents is null or price_cents > 0),
  compare_at_price_cents integer check (compare_at_price_cents is null or compare_at_price_cents >= 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_url text check (image_url is null or char_length(image_url) between 1 and 2048),
  position smallint not null default 0 check (position between 0 and 999),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_variants_product_options_key unique (product_id, option_values)
);

create index if not exists product_variants_org_fk_idx on public.product_variants (organization_id);
create index if not exists product_variants_product_position_idx on public.product_variants (product_id, position);
create unique index if not exists product_variants_org_sku_uidx
  on public.product_variants (organization_id, sku) where sku is not null;

-- Valores coerentes com os eixos do produto e produto da mesma organização.
create or replace function public.product_variants_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_names text[];
  v_org uuid;
  v_value text;
begin
  select p.variant_option_names, p.organization_id into v_names, v_org
  from public.products p where p.id = new.product_id;

  if v_org is null or v_org <> new.organization_id then
    raise exception 'variant_product_mismatch' using errcode = '23514';
  end if;
  if cardinality(v_names) = 0 or cardinality(new.option_values) <> cardinality(v_names) then
    raise exception 'variant_options_mismatch' using errcode = '23514';
  end if;
  foreach v_value in array new.option_values loop
    if char_length(trim(v_value)) not between 1 and 60 or v_value <> trim(v_value) then
      raise exception 'variant_option_value_invalid' using errcode = '23514';
    end if;
  end loop;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists product_variants_validate on public.product_variants;
create trigger product_variants_validate
  before insert or update on public.product_variants
  for each row execute function public.product_variants_validate();

-- products.stock_quantity = soma das variações ativas (só para produto com variação).
create or replace function public.product_variants_sync_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product uuid := coalesce(new.product_id, old.product_id);
begin
  update public.products p
  set stock_quantity = coalesce((
        select sum(v.stock_quantity)::integer
        from public.product_variants v
        where v.product_id = v_product and v.is_active
      ), 0),
      updated_at = now()
  where p.id = v_product
    and cardinality(p.variant_option_names) > 0;

  if tg_op = 'UPDATE' and old.product_id <> new.product_id then
    update public.products p
    set stock_quantity = coalesce((
          select sum(v.stock_quantity)::integer
          from public.product_variants v
          where v.product_id = old.product_id and v.is_active
        ), 0),
        updated_at = now()
    where p.id = old.product_id
      and cardinality(p.variant_option_names) > 0;
  end if;
  return null;
end;
$$;

revoke all on function public.product_variants_sync_stock() from public, anon, authenticated;

drop trigger if exists product_variants_sync_stock on public.product_variants;
create trigger product_variants_sync_stock
  after insert or update or delete on public.product_variants
  for each row execute function public.product_variants_sync_stock();

-- Mudar a quantidade de eixos com variações cadastradas deixaria combinações sem sentido.
create or replace function public.products_lock_variant_axes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.variant_option_names) <> cardinality(old.variant_option_names)
     and exists (select 1 from public.product_variants v where v.product_id = new.id) then
    raise exception 'variant_axes_locked' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists products_lock_variant_axes on public.products;
create trigger products_lock_variant_axes
  before update of variant_option_names on public.products
  for each row execute function public.products_lock_variant_axes();

alter table public.product_variants enable row level security;
revoke all on public.product_variants from public, anon, authenticated;
grant select, insert, update, delete on public.product_variants to authenticated;
grant select, insert, update on public.product_variants to service_role;

drop policy if exists "members read product variants" on public.product_variants;
create policy "members read product variants"
  on public.product_variants for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_variants.organization_id
      and m.user_id = (select auth.uid())
  ));

drop policy if exists "owners admins insert product variants" on public.product_variants;
create policy "owners admins insert product variants"
  on public.product_variants for insert to authenticated
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_variants.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

drop policy if exists "owners admins update product variants" on public.product_variants;
create policy "owners admins update product variants"
  on public.product_variants for update to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_variants.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_variants.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

drop policy if exists "owners admins delete product variants" on public.product_variants;
create policy "owners admins delete product variants"
  on public.product_variants for delete to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_variants.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- ---------------------------------------------------------------------------
-- 3. Retrato da variação no item do pedido
-- ---------------------------------------------------------------------------
alter table public.store_order_items
  add column if not exists variant_id uuid references public.product_variants(id) on delete set null,
  add column if not exists variant_label text check (variant_label is null or char_length(variant_label) <= 200),
  add column if not exists sku text check (sku is null or char_length(sku) <= 80);

create index if not exists store_order_items_variant_fk_idx on public.store_order_items (variant_id);

-- ---------------------------------------------------------------------------
-- 4. Criação de pedido com variação (mesma assinatura; p_items aceita variant_id)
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
  p_payment_method text default null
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
  v_shipping integer := greatest(coalesce(p_shipping_cents, 0), 0);
  v_total integer;
  v_has_physical boolean := false;
  v_has_digital boolean := false;
  v_coupon record;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_clean_coupon text := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');
begin
  if p_organization_id is null or p_order_code is null or p_access_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_order_parameters' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'invalid_order_items' using errcode = '22023';
  end if;

  -- Trava produto e variação em ordem determinística (produto, variação) para evitar deadlock.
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
          -- O gatilho product_variants_sync_stock recalcula o total do produto.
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

    if v_coupon.discount_type = 'percent' then
      v_discount := round((v_subtotal::numeric * v_coupon.discount_value) / 100.0)::integer;
    else
      v_discount := least(v_coupon.discount_value, v_subtotal);
    end if;

    update public.store_coupons
    set used_count = used_count + 1, updated_at = now()
    where id = v_coupon.id;
  end if;

  v_total := greatest(v_subtotal - v_discount + v_shipping, 0);

  insert into public.store_orders (
    organization_id, order_code, access_token_hash,
    customer_name, customer_email, customer_phone, shipping_address,
    has_physical_items, has_digital_items,
    status, payment_status, payment_provider, payment_method,
    coupon_code, subtotal_cents, discount_cents, shipping_cents, total_cents,
    shipping_provider, shipping_service_id, shipping_service_name, shipping_carrier, shipping_delivery_days,
    shipping_status
  ) values (
    p_organization_id, p_order_code, p_access_token_hash,
    trim(p_customer_name), lower(trim(p_customer_email)), trim(p_customer_phone), p_shipping_address,
    v_has_physical, v_has_digital,
    'pending_payment', 'pending', coalesce(p_payment_provider, 'none'), p_payment_method,
    v_clean_coupon, v_subtotal, v_discount, v_shipping, v_total,
    case when v_has_physical then p_shipping_provider else 'digital' end,
    p_shipping_service_id, p_shipping_service_name, p_shipping_carrier, p_shipping_delivery_days,
    case when v_has_physical then 'awaiting_payment' else 'not_required' end
  ) returning id into v_order_id;

  -- Retrato imutável de cada linha, com o preço efetivamente cobrado (da variação, quando houver).
  insert into public.store_order_items (
    organization_id, order_id, product_id, product_name, fulfillment_mode,
    variant_id, variant_label, sku, unit_price_cents, quantity, total_cents
  )
  select
    p_organization_id,
    v_order_id,
    (l.value->>'product_id')::uuid,
    l.value->>'product_name',
    l.value->>'fulfillment_mode',
    (l.value->>'variant_id')::uuid,
    l.value->>'variant_label',
    l.value->>'sku',
    (l.value->>'unit_price_cents')::integer,
    (l.value->>'quantity')::integer,
    (l.value->>'unit_price_cents')::integer * (l.value->>'quantity')::integer
  from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_code', p_order_code,
    'subtotal_cents', v_subtotal,
    'discount_cents', v_discount,
    'shipping_cents', v_shipping,
    'total_cents', v_total,
    'has_physical_items', v_has_physical,
    'has_digital_items', v_has_digital
  );
end;
$$;

revoke all on function public.store_create_order(uuid, text, text, text, text, text, jsonb, jsonb, text, integer, text, text, text, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.store_create_order(uuid, text, text, text, text, text, jsonb, jsonb, text, integer, text, text, text, text, integer, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. Confirmação de pagamento: igual a 20261125120000, com devolução de estoque por variação
-- ---------------------------------------------------------------------------
create or replace function public.store_confirm_payment(
  p_order_id uuid,
  p_provider text,
  p_external_payment_id text,
  p_payment_status text,
  p_payment_method text default null,
  p_amount_cents integer default null,
  p_fee_cents integer default 0,
  p_payload_hash text default null,
  p_delivery_tokens jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_prev_payment_status text;
  v_conn_id uuid;
  v_sales_order_id uuid;
  v_item record;
  v_tok jsonb;
  v_hash text := coalesce(p_payload_hash, encode(sha256(convert_to(p_provider || ':' || p_external_payment_id || ':' || p_payment_status, 'UTF8')), 'hex'));
  v_order_status_mapped text;
begin
  if p_payment_status not in ('pending', 'approved', 'rejected', 'refunded', 'cancelled') then
    raise exception 'invalid_payment_status' using errcode = '22023';
  end if;

  select * into v_order from public.store_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  v_prev_payment_status := v_order.payment_status;

  -- Registro idempotente da transação de pagamento
  insert into public.store_payments (
    organization_id, order_id, provider, external_payment_id, payment_method,
    status, amount_cents, fee_cents, currency, payload_hash, occurred_at
  ) values (
    v_order.organization_id, v_order.id, p_provider, p_external_payment_id, p_payment_method,
    p_payment_status, coalesce(p_amount_cents, v_order.total_cents), greatest(coalesce(p_fee_cents, 0), 0),
    v_order.currency, v_hash, now()
  )
  on conflict (provider, external_payment_id)
  do update set
    status = excluded.status,
    payment_method = coalesce(excluded.payment_method, public.store_payments.payment_method),
    fee_cents = greatest(excluded.fee_cents, public.store_payments.fee_cents),
    payload_hash = excluded.payload_hash,
    occurred_at = now();

  -- Se já estava aprovado e chega confirmação duplicada, não regride nem gera estoque/ledger duplo
  if v_prev_payment_status = 'approved' and p_payment_status in ('pending', 'approved') then
    return jsonb_build_object('ok', true, 'idempotent', true, 'payment_status', v_prev_payment_status);
  end if;

  if p_payment_status = 'approved' then
    update public.store_orders
    set payment_status = 'approved',
        status = case when status = 'pending_payment' then 'paid' else status end,
        shipping_status = case when has_physical_items and shipping_status = 'awaiting_payment' then 'pending_dispatch' else shipping_status end,
        payment_provider = p_provider,
        payment_method = coalesce(p_payment_method, payment_method),
        external_payment_id = p_external_payment_id,
        updated_at = now()
    where id = v_order.id;

    -- Gera tokens de entrega digital apenas após aprovação confirmada
    if v_order.has_digital_items and jsonb_typeof(p_delivery_tokens) = 'array' then
      for v_tok in select value from jsonb_array_elements(p_delivery_tokens)
      loop
        insert into public.store_digital_deliveries (
          organization_id, order_id, order_item_id, product_id,
          delivery_token_hash, delivery_token_hint, max_downloads
        )
        select
          v_order.organization_id,
          v_order.id,
          oi.id,
          oi.product_id,
          v_tok->>'token_hash',
          v_tok->>'token_hint',
          10
        from public.store_order_items oi
        where oi.id = (v_tok->>'order_item_id')::uuid
          and oi.order_id = v_order.id
          and oi.fulfillment_mode = 'internal_digital'
        on conflict (order_item_id) do nothing;
      end loop;
    end if;

    -- Garante conexão canônica smkon_store para sincronizar financeiro/ledger sem PII
    insert into public.source_connections (
      organization_id, domain, provider, external_account_id, display_name, status
    ) values (
      v_order.organization_id, 'owned_sales', 'smkon_store', 'smkon-loja-virtual', 'SMKON Loja Virtual', 'connected'
    )
    on conflict (organization_id, provider, external_account_id)
    do update set status = 'connected', last_synced_at = now(), updated_at = now()
    returning id into v_conn_id;

    v_order_status_mapped := case when v_order.has_physical_items then 'paid' else 'fulfilled' end;

    insert into public.sales_orders (
      organization_id, connection_id, domain, provider, external_order_id,
      order_status, currency, gross_amount, discount_amount, fee_amount, shipping_amount, refund_amount,
      occurred_at, settled_at
    ) values (
      v_order.organization_id, v_conn_id, 'owned_sales', 'smkon_store', v_order.order_code,
      v_order_status_mapped, v_order.currency,
      (v_order.subtotal_cents::numeric / 100.0),
      (v_order.discount_cents::numeric / 100.0),
      (coalesce(p_fee_cents, 0)::numeric / 100.0),
      (v_order.shipping_cents::numeric / 100.0),
      0,
      v_order.created_at,
      now()
    )
    on conflict (organization_id, provider, external_order_id)
    do update set
      order_status = excluded.order_status,
      fee_amount = excluded.fee_amount,
      settled_at = coalesce(public.sales_orders.settled_at, now())
    returning id into v_sales_order_id;

    update public.store_orders set sales_order_id = v_sales_order_id where id = v_order.id;

    insert into public.financial_ledger_entries (
      organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
    ) values (
      v_order.organization_id, 'owned_sales', 'sales_gross', 'sales_orders', v_sales_order_id,
      v_order.currency, (v_order.total_cents::numeric / 100.0), now()
    ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;

    if coalesce(p_fee_cents, 0) > 0 then
      insert into public.financial_ledger_entries (
        organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
      ) values (
        v_order.organization_id, 'owned_sales', 'sales_fee', 'sales_orders', v_sales_order_id,
        v_order.currency, -(p_fee_cents::numeric / 100.0), now()
      ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;
    end if;

  elsif p_payment_status in ('cancelled', 'rejected', 'refunded') then
    -- Restaura estoque se ainda não tinha sido cancelado/reembolsado
    if v_prev_payment_status not in ('cancelled', 'rejected', 'refunded') then
      -- L1b: item com variação devolve o estoque à variação (o total do produto é recalculado
      -- pelo gatilho product_variants_sync_stock); item sem variação, ao produto, como antes.
      for v_item in
        select oi.product_id, oi.variant_id, oi.quantity
        from public.store_order_items oi
        join public.products p on p.id = oi.product_id
        where oi.order_id = v_order.id
          and oi.fulfillment_mode = 'internal_physical'
          and p.track_inventory = true
        order by oi.product_id, oi.variant_id
      loop
        if v_item.variant_id is not null then
          update public.product_variants
          set stock_quantity = stock_quantity + v_item.quantity, updated_at = now()
          where id = v_item.variant_id;
        else
          update public.products
          set stock_quantity = stock_quantity + v_item.quantity, updated_at = now()
          where id = v_item.product_id;
        end if;
      end loop;
    end if;

    update public.store_orders
    set payment_status = p_payment_status,
        status = case when p_payment_status = 'refunded' then 'refunded' else 'cancelled' end,
        shipping_status = case when has_physical_items then 'cancelled' else shipping_status end,
        external_payment_id = coalesce(external_payment_id, p_external_payment_id),
        updated_at = now()
    where id = v_order.id;

    if v_order.sales_order_id is not null and p_payment_status = 'refunded' then
      update public.sales_orders
      set order_status = 'refunded', refund_amount = (v_order.total_cents::numeric / 100.0)
      where id = v_order.sales_order_id;

      insert into public.financial_ledger_entries (
        organization_id, domain, entry_type, source_table, source_id, currency, amount, effective_at
      ) values (
        v_order.organization_id, 'owned_sales', 'sales_refund', 'sales_orders', v_order.sales_order_id,
        v_order.currency, -(v_order.total_cents::numeric / 100.0), now()
      ) on conflict (organization_id, source_table, source_id, entry_type) do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'order_id', v_order.id,
    'payment_status', p_payment_status
  );
end;
$$;

revoke all on function public.store_confirm_payment(uuid, text, text, text, text, integer, integer, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.store_confirm_payment(uuid, text, text, text, text, integer, integer, text, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. Avaliações de compra verificada
-- ---------------------------------------------------------------------------
create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  order_item_id uuid not null unique references public.store_order_items(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  title text check (title is null or char_length(trim(title)) between 1 and 120),
  body text not null check (char_length(trim(body)) between 10 and 2000),
  author_display_name text not null check (char_length(trim(author_display_name)) between 2 and 60),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 500),
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_reviews_org_fk_idx on public.product_reviews (organization_id);
create index if not exists product_reviews_product_status_idx
  on public.product_reviews (product_id, status, created_at desc);
create index if not exists product_reviews_moderated_by_fk_idx on public.product_reviews (moderated_by);

-- Moderação registra quem e quando; o conteúdo da avaliação não muda depois de enviado.
create or replace function public.product_reviews_moderation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.rating is distinct from old.rating
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.author_display_name is distinct from old.author_display_name
     or new.product_id is distinct from old.product_id
     or new.order_item_id is distinct from old.order_item_id
     or new.organization_id is distinct from old.organization_id then
    raise exception 'review_content_immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.moderated_by := (select auth.uid());
    new.moderated_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists product_reviews_moderation on public.product_reviews;
create trigger product_reviews_moderation
  before update on public.product_reviews
  for each row execute function public.product_reviews_moderation();

alter table public.product_reviews enable row level security;
revoke all on public.product_reviews from public, anon, authenticated;
grant select on public.product_reviews to authenticated;
grant update (status, moderation_note) on public.product_reviews to authenticated;
grant select, insert, update on public.product_reviews to service_role;

drop policy if exists "members read product reviews" on public.product_reviews;
create policy "members read product reviews"
  on public.product_reviews for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_reviews.organization_id
      and m.user_id = (select auth.uid())
  ));

drop policy if exists "owners admins moderate product reviews" on public.product_reviews;
create policy "owners admins moderate product reviews"
  on public.product_reviews for update to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_reviews.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_members m
    where m.organization_id = product_reviews.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- Envio pelo comprador: confere o token do pedido (o mesmo do link "acompanhar pedido") e se o
-- item já pode ser avaliado. Físico: depois de entregue. Digital: depois do pagamento aprovado.
create or replace function public.store_submit_review(
  p_order_code text,
  p_access_token_hash text,
  p_order_item_id uuid,
  p_rating integer,
  p_title text,
  p_body text,
  p_author_display_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item record;
  v_review_id uuid;
  v_title text := nullif(trim(coalesce(p_title, '')), '');
begin
  if p_access_token_hash is null or p_access_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  select o.id, o.organization_id, o.access_token_hash, o.status, o.payment_status, o.shipping_status
    into v_order
  from public.store_orders o
  where o.order_code = p_order_code;

  -- Mesmo erro para pedido inexistente e token errado: não revela se o código existe.
  if v_order.id is null or v_order.access_token_hash <> p_access_token_hash then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  select oi.id, oi.product_id, oi.fulfillment_mode
    into v_item
  from public.store_order_items oi
  where oi.id = p_order_item_id and oi.order_id = v_order.id;

  if v_item.id is null then
    raise exception 'order_item_not_found' using errcode = 'P0002';
  end if;

  if v_order.payment_status <> 'approved'
     or v_order.status in ('cancelled', 'refunded')
     or (v_item.fulfillment_mode = 'internal_physical'
         and v_order.status <> 'delivered' and v_order.shipping_status <> 'delivered') then
    raise exception 'review_not_allowed_yet' using errcode = 'P0001';
  end if;

  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'review_invalid' using errcode = '22023';
  end if;

  begin
    insert into public.product_reviews (
      organization_id, product_id, order_item_id, rating, title, body, author_display_name
    ) values (
      v_order.organization_id, v_item.product_id, v_item.id, p_rating::smallint,
      v_title, trim(coalesce(p_body, '')), trim(coalesce(p_author_display_name, ''))
    ) returning id into v_review_id;
  exception
    when unique_violation then
      raise exception 'review_already_submitted' using errcode = 'P0001';
    when check_violation then
      raise exception 'review_invalid' using errcode = '22023';
  end;

  return jsonb_build_object('review_id', v_review_id, 'status', 'pending');
end;
$$;

revoke all on function public.store_submit_review(text, text, uuid, integer, text, text, text)
  from public, anon, authenticated;
grant execute on function public.store_submit_review(text, text, uuid, integer, text, text, text)
  to service_role;

commit;

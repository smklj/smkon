-- SMKON Painel · Marco A3 — busca, filtros, ordenação e paginação de pedidos no banco.
-- Revisado em Git. NÃO aplicar no Supabase hospedado sem autorização explícita do owner.
-- Depende de 20261212234700_admin_roles_audit.sql (public.member_can).
--
-- Antes: a aba Pedidos do painel listava só os 100 mais recentes (store_admin_list_orders),
-- sem busca nem filtro; quem tinha mais pedidos não achava os antigos.
--
-- Agora: public.store_admin_search_orders devolve uma página (jsonb {total, rows}) com
--   - busca por código do pedido; por nome e e-mail do cliente SÓ para quem tem
--     store.customers.read (o Financeiro não pode descobrir se um e-mail comprou buscando por ele);
--     sem diferenciar acento nem maiúscula e por palavras em qualquer ordem ("silva joao" acha
--     "João da Silva"), a mesma regra das tabelas do painel (src/lib/admin/table.ts);
--   - filtros por status, status de pagamento, tipo (com envio físico / só digital) e período;
--   - ordenação por data, total, código ou status (ordem do ciclo de vida), com desempate por id;
--   - total de linhas do filtro (para "1–25 de 163"), mesmo quando a página pedida está vazia.
-- Mesmas checagens de store_admin_list_orders (que continua existindo, sem mudança).
-- Somente leitura: nenhuma tabela, coluna ou policy muda.

begin;

-- Texto para busca: minúsculo e sem acento (sem depender da extensão unaccent).
create or replace function public.admin_search_fold(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(translate(
    coalesce(p_text, ''),
    'áàâãäåéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ',
    'aaaaaaeeeeiiiiooooouuuucnyyAAAAAAEEEEIIIIOOOOOUUUUCNY'
  ));
$$;
revoke all on function public.admin_search_fold(text) from public, anon;
grant execute on function public.admin_search_fold(text) to authenticated;

create or replace function public.store_admin_search_orders(
  p_organization_id uuid,
  p_query text default null,
  p_status text default null,
  p_payment_status text default null,
  p_fulfillment text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_sort text default 'created_at',
  p_direction text default 'desc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customers boolean;
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_terms text[];
  v_sort text := coalesce(nullif(p_sort, ''), 'created_at');
  v_dir text := coalesce(nullif(p_direction, ''), 'desc');
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_total bigint;
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.member_can(p_organization_id, 'store.orders.read') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Entradas fora do contrato são recusadas (o servidor já valida antes; isto é a segunda porta).
  if v_query is not null and char_length(v_query) > 100 then
    raise exception 'invalid_query' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in
    ('pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  if p_payment_status is not null and p_payment_status not in
    ('pending', 'approved', 'rejected', 'refunded', 'cancelled') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  if p_fulfillment is not null and p_fulfillment not in ('physical', 'digital') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  if p_from is not null and p_to is not null and p_from >= p_to then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  if v_sort not in ('created_at', 'total_cents', 'order_code', 'status') or v_dir not in ('asc', 'desc') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  if v_limit < 1 or v_limit > 100 or v_offset < 0 or v_offset > 1000000 then
    raise exception 'invalid_page' using errcode = '22023';
  end if;

  v_customers := public.member_can(p_organization_id, 'store.customers.read');
  -- Uma palavra por termo, todas obrigatórias. Busca literal: %, _ e \ digitados não viram curinga.
  if v_query is not null then
    v_terms := array(
      select '%' || replace(replace(replace(t.term, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      from unnest(regexp_split_to_array(public.admin_search_fold(v_query), '\s+')) as t(term)
      where t.term <> ''
    );
  end if;

  with filtered as (
    select o.*
    from public.store_orders o
    where o.organization_id = p_organization_id
      and (p_status is null or o.status = p_status)
      and (p_payment_status is null or o.payment_status = p_payment_status)
      and (
        p_fulfillment is null
        or (p_fulfillment = 'physical' and o.has_physical_items)
        or (p_fulfillment = 'digital' and not o.has_physical_items)
      )
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at < p_to)
      and (
        v_terms is null
        or not exists (
          select 1
          from unnest(v_terms) as q(pattern)
          where not (
            public.admin_search_fold(o.order_code) like q.pattern escape '\'
            or (
              v_customers
              and (
                public.admin_search_fold(o.customer_name) like q.pattern escape '\'
                or public.admin_search_fold(o.customer_email) like q.pattern escape '\'
              )
            )
          )
        )
      )
  ),
  counted as (
    select count(*) as n from filtered
  ),
  page as (
    select f.*
    from filtered f
    order by
      case when v_sort = 'created_at' and v_dir = 'asc' then f.created_at end asc,
      case when v_sort = 'created_at' and v_dir = 'desc' then f.created_at end desc,
      case when v_sort = 'total_cents' and v_dir = 'asc' then f.total_cents end asc,
      case when v_sort = 'total_cents' and v_dir = 'desc' then f.total_cents end desc,
      case when v_sort = 'order_code' and v_dir = 'asc' then f.order_code end asc,
      case when v_sort = 'order_code' and v_dir = 'desc' then f.order_code end desc,
      case when v_sort = 'status' and v_dir = 'asc' then array_position(
        array['pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded']::text[], f.status) end asc,
      case when v_sort = 'status' and v_dir = 'desc' then array_position(
        array['pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded']::text[], f.status) end desc,
      f.created_at desc,
      f.id desc
    limit v_limit
    offset v_offset
  )
  select
    (select n from counted),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'order_code', p.order_code,
            'status', p.status,
            'payment_status', p.payment_status,
            'payment_method', p.payment_method,
            'has_physical_items', p.has_physical_items,
            'has_digital_items', p.has_digital_items,
            'customer_name', case when v_customers then p.customer_name end,
            'customer_email', case when v_customers then p.customer_email end,
            'total_cents', p.total_cents,
            'currency', p.currency,
            'tracking_code', p.tracking_code,
            'tracking_url', p.tracking_url,
            'shipping_carrier', p.shipping_carrier,
            'shipping_service_name', p.shipping_service_name,
            'shipping_status', p.shipping_status,
            'refund_due_at', p.refund_due_at,
            'created_at', p.created_at,
            'updated_at', p.updated_at
          )
          -- jsonb_agg não garante a ordem do subselect: repete a mesma ordenação.
          order by
            case when v_sort = 'created_at' and v_dir = 'asc' then p.created_at end asc,
            case when v_sort = 'created_at' and v_dir = 'desc' then p.created_at end desc,
            case when v_sort = 'total_cents' and v_dir = 'asc' then p.total_cents end asc,
            case when v_sort = 'total_cents' and v_dir = 'desc' then p.total_cents end desc,
            case when v_sort = 'order_code' and v_dir = 'asc' then p.order_code end asc,
            case when v_sort = 'order_code' and v_dir = 'desc' then p.order_code end desc,
            case when v_sort = 'status' and v_dir = 'asc' then array_position(
              array['pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded']::text[], p.status) end asc,
            case when v_sort = 'status' and v_dir = 'desc' then array_position(
              array['pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded']::text[], p.status) end desc,
            p.created_at desc,
            p.id desc
        )
        from page p
      ),
      '[]'::jsonb
    )
  into v_total, v_rows;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;

revoke all on function public.store_admin_search_orders(uuid, text, text, text, text, timestamptz, timestamptz, text, text, integer, integer)
  from public, anon;
grant execute on function public.store_admin_search_orders(uuid, text, text, text, text, timestamptz, timestamptz, text, text, integer, integer)
  to authenticated;

comment on function public.store_admin_search_orders(uuid, text, text, text, text, timestamptz, timestamptz, text, text, integer, integer) is
  'Painel A3: página de pedidos com busca, filtros, ordenação e total. store.orders.read; nome/e-mail (e busca por eles) só com store.customers.read.';

commit;

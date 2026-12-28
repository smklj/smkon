-- SMKON: rate limit atômico persistente no Postgres para endpoints públicos críticos da loja.
-- Executável SOMENTE por `service_role` (o servidor envia apenas o SHA-256 hex do sujeito).
-- Revisado em Git. Aplicar no Supabase hospedado apenas mediante autorização explícita do owner.

create or replace function public.rate_limit_consume_store(
  p_scope text,
  p_subject text,
  p_limit integer default 15,
  p_window integer default 300
)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_scope not in ('store_checkout', 'store_order_verify', 'store_support_ticket') then
    raise exception 'invalid_rate_limit_scope' using errcode = 'P0001';
  end if;
  if coalesce(p_subject, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_rate_limit_subject' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'invalid_rate_limit_value' using errcode = 'P0001';
  end if;
  if p_window is null or p_window < 10 or p_window > 86400 then
    raise exception 'invalid_rate_limit_window' using errcode = 'P0001';
  end if;

  return query select * from public.rate_limit_hit(p_scope, p_subject, p_limit, p_window);
end;
$$;

revoke all on function public.rate_limit_consume_store(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_consume_store(text, text, integer, integer) to service_role;

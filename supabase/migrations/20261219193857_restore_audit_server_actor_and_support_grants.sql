-- Espelho no Git da migration aplicada em produção (versão 20261219193857).
-- Restaura `public.audit_server_actor()` em `audit_row_change()` e ajusta grants/policies de suporte.

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_org text;
  v_record text;
  v_actor_raw text := nullif(current_setting('app.actor_id', true), '');
  v_actor uuid;
begin
  v_org := coalesce(
    v_row ->> 'organization_id',
    case when tg_table_name = 'organizations' then v_row ->> 'id' end
  );
  v_record := coalesce(
    v_row ->> 'id',
    case when tg_table_name = 'organization_members'
      then (v_row ->> 'organization_id') || ':' || (v_row ->> 'user_id') end,
    v_row ->> 'organization_id'
  );

  v_actor := coalesce(auth.uid(), public.audit_server_actor());
  if v_actor is null and v_actor_raw is not null and v_actor_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_actor := v_actor_raw::uuid;
  end if;

  if v_org is not null then
    insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (v_org::uuid, v_actor, tg_op, tg_table_name, coalesce(v_record, 'unknown'), v_old, v_new);
  end if;

  return null;
end;
$$;

revoke all on function public.audit_row_change() from public, anon, authenticated;

drop policy if exists "members read support_categories" on public.support_categories;
drop policy if exists "members read support_agents" on public.support_agents;
drop policy if exists "members read support_incidents" on public.support_incidents;
drop policy if exists "members read support_tickets" on public.support_tickets;
drop policy if exists "members read support_ticket_events" on public.support_ticket_events;

grant select, insert, update, delete on public.support_categories, public.support_agents, public.support_incidents, public.support_tickets to authenticated;
grant select, insert on public.support_ticket_events to authenticated;

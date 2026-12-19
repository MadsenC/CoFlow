-- Show views and duplication.
-- 1. guest_rundown() also returns the project's name and time zone, so guest views show times correctly.
-- 2. duplicate_rundown() / duplicate_project() copy content atomically. They run as the caller
--    (security invoker), so RLS decides: only owners and editors of the workspace can duplicate.

create or replace function public.guest_rundown(link_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare link public.guest_links;
begin
  select * into link from public.guest_links
  where token = link_token and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then return null; end if;
  return jsonb_build_object(
    'view', link.view,
    'rundown', (select to_jsonb(r) - 'workspace_id' from public.rundowns r where r.id = link.rundown_id),
    'project', (select jsonb_build_object('name', p.name, 'time_zone', p.time_zone)
                from public.projects p join public.rundowns r on r.project_id = p.id where r.id = link.rundown_id),
    'columns', coalesce((select jsonb_agg(to_jsonb(c) - 'workspace_id' order by c.position)
                         from public.rundown_columns c where c.rundown_id = link.rundown_id and not c.hidden), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'workspace_id' - 'updated_by' order by i.position)
                       from public.rundown_items i where i.rundown_id = link.rundown_id), '[]'::jsonb),
    'live', (select to_jsonb(l) - 'workspace_id' - 'caller_id' from public.rundown_live_state l where l.rundown_id = link.rundown_id)
  );
end $$;

-- Copy a rundown with its columns and items (custom cell values are remapped to the new column ids).
-- Live state starts fresh and the copy is a draft. Returns the new rundown id.
create or replace function public.duplicate_rundown(src uuid, new_name text default null, target_project uuid default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  r public.rundowns;
  new_id uuid;
  col_map jsonb;
begin
  select * into r from public.rundowns where id = src;
  if not found then
    raise exception 'Rundown not found' using errcode = 'P0002';
  end if;

  insert into public.rundowns (project_id, name, scheduled_start, target_end)
  values (coalesce(target_project, r.project_id),
          coalesce(nullif(btrim(new_name), ''), r.name || ' (copy)'),
          r.scheduled_start, r.target_end)
  returning id into new_id;

  -- The insert trigger adds default columns; replace them with the source's columns.
  delete from public.rundown_columns where rundown_id = new_id;

  with src_cols as materialized (
    select c.*, gen_random_uuid() as new_col_id from public.rundown_columns c where c.rundown_id = src
  ), ins as (
    insert into public.rundown_columns (id, rundown_id, name, type, options, width, position, hidden)
    select new_col_id, new_id, name, type, options, width, position, hidden from src_cols
  )
  select coalesce(jsonb_object_agg(id::text, new_col_id::text), '{}'::jsonb) into col_map from src_cols;

  insert into public.rundown_items (rundown_id, position, kind, title, duration_seconds, notes, cells)
  select new_id, i.position, i.kind, i.title, i.duration_seconds, i.notes,
         coalesce((select jsonb_object_agg(col_map ->> e.key, e.value)
                   from jsonb_each(i.cells) e where col_map ? e.key), '{}'::jsonb)
  from public.rundown_items i where i.rundown_id = src;

  return new_id;
end $$;

-- Copy a project and every rundown in it. Returns the new project id.
create or replace function public.duplicate_project(src uuid, new_name text default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  p public.projects;
  new_id uuid;
  rd record;
begin
  select * into p from public.projects where id = src;
  if not found then
    raise exception 'Project not found' using errcode = 'P0002';
  end if;

  insert into public.projects (workspace_id, name, event_date, venue, notes, time_zone)
  values (p.workspace_id, coalesce(nullif(btrim(new_name), ''), p.name || ' (copy)'),
          p.event_date, p.venue, p.notes, p.time_zone)
  returning id into new_id;

  for rd in select id, name from public.rundowns where project_id = src order by created_at loop
    perform public.duplicate_rundown(rd.id, rd.name, new_id);
  end loop;

  return new_id;
end $$;

revoke execute on function public.duplicate_rundown(uuid, text, uuid) from public, anon;
revoke execute on function public.duplicate_project(uuid, text) from public, anon;
grant execute on function public.duplicate_rundown(uuid, text, uuid) to authenticated;
grant execute on function public.duplicate_project(uuid, text) to authenticated;

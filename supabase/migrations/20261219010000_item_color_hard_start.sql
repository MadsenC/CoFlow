-- Row highlight colors and fixed ("hard") start times on rundown items.
alter table public.rundown_items
  add column color text check (color in ('red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray')),
  add column hard_start timestamptz;

comment on column public.rundown_items.color is 'Row highlight color name; null for none.';
comment on column public.rundown_items.hard_start is 'Fixed start time. Null means the item starts when the previous one ends.';

-- Copy the new fields when duplicating a rundown.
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

  insert into public.rundown_items (rundown_id, position, kind, title, duration_seconds, notes, cells, color, hard_start)
  select new_id, i.position, i.kind, i.title, i.duration_seconds, i.notes,
         coalesce((select jsonb_object_agg(col_map ->> e.key, e.value)
                   from jsonb_each(i.cells) e where col_map ? e.key), '{}'::jsonb),
         i.color, i.hard_start
  from public.rundown_items i where i.rundown_id = src;

  return new_id;
end $$;

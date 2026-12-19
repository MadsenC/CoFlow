-- Batch 4 (editor side):
--   * rundown_items.cell_styles: per-cell fill color and alignment, keyed by "title", "notes" or a column id.
--   * rundowns.is_template: marks a rundown as a template that new rundowns can start from.

alter table public.rundown_items
  add column cell_styles jsonb not null default '{}'
    check (jsonb_typeof(cell_styles) = 'object' and pg_column_size(cell_styles) < 20000);

alter table public.rundowns
  add column is_template boolean not null default false;

-- Copies keep cell styles (column ids remapped) and are never templates themselves.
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

  insert into public.rundowns (project_id, name, scheduled_start, target_end, settings)
  values (coalesce(target_project, r.project_id),
          coalesce(nullif(btrim(new_name), ''), r.name || ' (copy)'),
          r.scheduled_start, r.target_end, r.settings)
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

  insert into public.rundown_items
    (rundown_id, position, kind, title, duration_seconds, notes, cells, color, hard_start, title_row, floated, locked, hidden, target_seconds, hide_time, cell_styles)
  select new_id, i.position, i.kind, i.title, i.duration_seconds, i.notes,
         coalesce((select jsonb_object_agg(col_map ->> e.key, e.value)
                   from jsonb_each(i.cells) e where col_map ? e.key), '{}'::jsonb),
         i.color, i.hard_start, i.title_row, i.floated, i.locked, i.hidden, i.target_seconds, i.hide_time,
         coalesce((select jsonb_object_agg(coalesce(col_map ->> e.key, e.key), e.value)
                   from jsonb_each(i.cell_styles) e where col_map ? e.key or e.key in ('title', 'notes')), '{}'::jsonb)
  from public.rundown_items i where i.rundown_id = src;

  return new_id;
end $$;

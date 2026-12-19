-- Phase 3, batch 1:
--   * Segment target durations and "hide start time" on rows.
--   * Per-rundown display settings (header clocks, row numbers).
--   * Archive: archived rows and columns move into rundown_archive as a JSON snapshot and can be
--     restored. Keeping them out of rundown_items means every existing query, view and live RPC
--     ignores them without changes.
--   * Private notes: one note per person per row, visible only to its author.

alter table public.rundown_items
  add column target_seconds integer check (target_seconds is null or (target_seconds >= 0 and target_seconds <= 604800)),
  add column hide_time boolean not null default false;

alter table public.rundowns
  add column settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object');

-- Archive -------------------------------------------------------------------------------------

create table public.rundown_archive (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rundown_id uuid not null references public.rundowns (id) on delete cascade,
  kind text not null check (kind in ('items', 'column')),
  -- 'items': a JSON array of rundown_items rows; 'column': one rundown_columns row.
  payload jsonb not null,
  label text not null default '',
  archived_by uuid references auth.users (id) on delete set null default auth.uid(),
  archived_at timestamptz not null default now()
);
create index rundown_archive_rundown on public.rundown_archive (rundown_id, archived_at desc);

create trigger rundown_archive_ws before insert or update of rundown_id on public.rundown_archive
  for each row execute function public.inherit_workspace_from_rundown();

alter table public.rundown_archive enable row level security;
create policy rundown_archive_select on public.rundown_archive for select to authenticated using (public.is_member(workspace_id));
create policy rundown_archive_insert on public.rundown_archive for insert to authenticated with check (public.can_edit(workspace_id));
create policy rundown_archive_delete on public.rundown_archive for delete to authenticated using (public.can_edit(workspace_id));

-- Archive rows (a segment's rows are passed along with it by the client). Runs as the caller, so
-- RLS decides who may archive. Returns the archive entry id.
create or replace function public.archive_items(rid uuid, item_ids uuid[], entry_label text default '')
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  rows jsonb;
  entry uuid;
begin
  select jsonb_agg(to_jsonb(i) order by i.position collate "C") into rows
  from public.rundown_items i where i.rundown_id = rid and i.id = any (item_ids);
  if rows is null then
    raise exception 'Nothing to archive' using errcode = 'P0002';
  end if;
  insert into public.rundown_archive (rundown_id, kind, payload, label)
  values (rid, 'items', rows, coalesce(entry_label, '')) returning id into entry;
  delete from public.rundown_items where rundown_id = rid and id = any (item_ids);
  return entry;
end $$;

create or replace function public.archive_column(cid uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  col public.rundown_columns;
  entry uuid;
begin
  select * into col from public.rundown_columns where id = cid;
  if not found then
    raise exception 'Column not found' using errcode = 'P0002';
  end if;
  -- Cell values stay in rundown_items.cells under the column id, so restoring brings them back.
  insert into public.rundown_archive (rundown_id, kind, payload, label)
  values (col.rundown_id, 'column', to_jsonb(col), col.name) returning id into entry;
  delete from public.rundown_columns where id = cid;
  return entry;
end $$;

-- Put an archived entry back and return what was restored (the payload).
create or replace function public.restore_archive(aid uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  a public.rundown_archive;
begin
  select * into a from public.rundown_archive where id = aid;
  if not found then
    raise exception 'Archived entry not found' using errcode = 'P0002';
  end if;
  if a.kind = 'items' then
    insert into public.rundown_items
    select * from jsonb_populate_recordset(null::public.rundown_items, a.payload)
    on conflict (id) do nothing;
  else
    insert into public.rundown_columns
    select * from jsonb_populate_record(null::public.rundown_columns, a.payload)
    on conflict (id) do nothing;
  end if;
  delete from public.rundown_archive where id = aid;
  return a.payload;
end $$;

grant execute on function public.archive_items(uuid, uuid[], text) to authenticated;
grant execute on function public.archive_column(uuid) to authenticated;
grant execute on function public.restore_archive(uuid) to authenticated;

-- Private notes -------------------------------------------------------------------------------

create table public.item_private_notes (
  item_id uuid not null references public.rundown_items (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 20000),
  updated_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create or replace function public.inherit_workspace_from_item()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select workspace_id into new.workspace_id from public.rundown_items where id = new.item_id;
  if new.workspace_id is null then
    raise exception 'Row not found' using errcode = 'P0002';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger item_private_notes_ws before insert or update on public.item_private_notes
  for each row execute function public.inherit_workspace_from_item();

alter table public.item_private_notes enable row level security;
create policy item_private_notes_select on public.item_private_notes for select to authenticated
  using (user_id = auth.uid() and public.is_member(workspace_id));
create policy item_private_notes_insert on public.item_private_notes for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(workspace_id));
create policy item_private_notes_update on public.item_private_notes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(workspace_id));
create policy item_private_notes_delete on public.item_private_notes for delete to authenticated
  using (user_id = auth.uid());

-- Duplicate copies the new fields too ---------------------------------------------------------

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
    (rundown_id, position, kind, title, duration_seconds, notes, cells, color, hard_start, title_row, floated, locked, hidden, target_seconds, hide_time)
  select new_id, i.position, i.kind, i.title, i.duration_seconds, i.notes,
         coalesce((select jsonb_object_agg(col_map ->> e.key, e.value)
                   from jsonb_each(i.cells) e where col_map ? e.key), '{}'::jsonb),
         i.color, i.hard_start, i.title_row, i.floated, i.locked, i.hidden, i.target_seconds, i.hide_time
  from public.rundown_items i where i.rundown_id = src;

  return new_id;
end $$;

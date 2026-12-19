-- Batch 3 of the Shoflo gap list:
--   * column types: timestamp (stamp the clock time) and over_under (logged actual vs planned).
--     The existing 'time' type is shown as "Preset time".
--   * logged actual durations: live_cue records how long each item really ran.
--   * edit history: a trigger logs every row and column change.

alter type public.column_type add value if not exists 'timestamp';
alter type public.column_type add value if not exists 'over_under';

alter table public.rundown_items
  add column actual_seconds integer check (actual_seconds between 0 and 604800),
  add column actual_started_at timestamptz;

-- ---------------------------------------------------------------------------
-- Logged actuals: same as before, plus writing the finished item's actual run time.
-- ---------------------------------------------------------------------------
create or replace function public.live_cue(rid uuid, target uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare
  st public.rundown_live_state;
  planned integer;
  ran integer;
  delta integer := 0;
begin
  st := public.live_lock_for_caller(rid);
  if target is not distinct from st.current_item_id then
    if st.caller_id is null then
      update public.rundown_live_state set caller_id = auth.uid() where rundown_id = rid returning * into st;
    end if;
    return st;
  end if;
  if target is not null and not exists (
    select 1 from public.rundown_items where id = target and rundown_id = rid and kind = 'item'
  ) then
    raise exception 'That item is not in this rundown';
  end if;

  if st.current_item_id is not null and st.item_started_at is not null then
    select duration_seconds into planned from public.rundown_items where id = st.current_item_id;
    ran := greatest(0, floor(extract(epoch from (now() - st.item_started_at)))::integer);
    delta := ran - coalesce(planned, 0);
    update public.rundown_items
      set actual_seconds = least(ran, 604800), actual_started_at = st.item_started_at
      where id = st.current_item_id;
  end if;

  update public.rundown_live_state set
    undo_state = jsonb_build_object(
      'current_item_id', st.current_item_id,
      'item_started_at', st.item_started_at,
      'show_started_at', st.show_started_at,
      'accumulated_offset_seconds', st.accumulated_offset_seconds),
    current_item_id = target,
    item_started_at = case when target is null then null else now() end,
    show_started_at = coalesce(st.show_started_at, now()),
    caller_id = auth.uid(),
    accumulated_offset_seconds = st.accumulated_offset_seconds + delta
  where rundown_id = rid
  returning * into st;

  update public.rundowns set status = public.live_status_for(st.current_item_id, st.show_started_at)
  where id = rid and status is distinct from public.live_status_for(st.current_item_id, st.show_started_at);
  return st;
end $$;

-- Editors clear logged actuals before a new run. Security invoker: RLS decides.
create or replace function public.clear_actuals(rid uuid)
returns integer language sql security invoker set search_path = public as $$
  with done as (
    update public.rundown_items set actual_seconds = null, actual_started_at = null
    where rundown_id = rid and (actual_seconds is not null or actual_started_at is not null)
    returning 1
  )
  select count(*)::integer from done;
$$;
revoke execute on function public.clear_actuals(uuid) from public, anon;
grant execute on function public.clear_actuals(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Edit history
-- ---------------------------------------------------------------------------
create table public.rundown_history (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rundown_id uuid not null references public.rundowns (id) on delete cascade,
  entity text not null check (entity in ('item', 'column')),
  entity_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  label text,
  kind text,
  -- For updates: { field: [old, new] } for each changed field.
  changes jsonb not null default '{}',
  actor uuid default auth.uid(),
  at timestamptz not null default now()
);
create index rundown_history_rundown_at on public.rundown_history (rundown_id, at desc);
alter table public.rundown_history enable row level security;
create policy rundown_history_select on public.rundown_history for select to authenticated
  using (public.is_member(workspace_id));
-- No insert/update/delete policies: only the trigger below writes, as the table owner.

create or replace function public.log_rundown_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  diff jsonb := '{}';
  k text;
  skip text[] := array['id', 'workspace_id', 'rundown_id', 'created_at', 'updated_at', 'updated_by', 'actual_seconds', 'actual_started_at'];
begin
  -- A cascade from a deleted rundown: nothing to log against.
  if not exists (select 1 from public.rundowns where id = (r->>'rundown_id')::uuid) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if k <> all (skip) and (o->k) is distinct from (n->k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(o->k, n->k));
      end if;
    end loop;
    if diff = '{}' then return null; end if;
  end if;
  insert into public.rundown_history (workspace_id, rundown_id, entity, entity_id, action, label, kind, changes)
  values (
    (r->>'workspace_id')::uuid, (r->>'rundown_id')::uuid, tg_argv[0], (r->>'id')::uuid, lower(tg_op),
    left(case when tg_argv[0] = 'item' then r->>'title' else r->>'name' end, 200),
    case when tg_argv[0] = 'item' then r->>'kind' else r->>'type' end,
    diff
  );
  return null;
end $$;
revoke execute on function public.log_rundown_change() from public, anon, authenticated;

create trigger rundown_items_history after insert or update or delete on public.rundown_items
  for each row execute function public.log_rundown_change('item');
create trigger rundown_columns_history after insert or update or delete on public.rundown_columns
  for each row execute function public.log_rundown_change('column');

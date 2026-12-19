-- Live show calling: server-timed cue RPCs, caller control, clock sync, and guest change pings.
-- Owned by the real-time + show caller workstream.

-- Snapshot of the live state before the last cue, so Back can undo a mis-press exactly.
alter table public.rundown_live_state add column undo_state jsonb;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Locks and returns a rundown's live state after checking the caller may call the show.
-- Editors may call when nobody holds control or they hold it; otherwise they must take control first.
create or replace function public.live_lock_for_caller(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare st public.rundown_live_state;
begin
  select * into st from public.rundown_live_state where rundown_id = rid for update;
  if not found or not public.is_member(st.workspace_id) then raise exception 'Rundown not found'; end if;
  if not public.can_edit(st.workspace_id) then raise exception 'Only editors can call the show'; end if;
  if st.caller_id is not null and st.caller_id <> auth.uid() then
    raise exception 'Someone else is calling this show. Take control first.';
  end if;
  return st;
end $$;

-- Status that matches a live state: live while an item runs, done after it ends, draft before it starts.
create or replace function public.live_status_for(current_item uuid, show_started timestamptz)
returns public.rundown_status language sql immutable as $$
  select case when current_item is not null then 'live'::public.rundown_status
              when show_started is not null then 'done'::public.rundown_status
              else 'draft'::public.rundown_status end
$$;

-- ---------------------------------------------------------------------------
-- RPCs (all times come from the database clock)
-- ---------------------------------------------------------------------------

-- Server time, for client clock-offset correction. Guests use it too.
create or replace function public.server_now()
returns timestamptz language sql volatile as $$ select clock_timestamp() $$;

-- Make the current user the show caller.
create or replace function public.live_take_control(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare st public.rundown_live_state;
begin
  select * into st from public.rundown_live_state where rundown_id = rid for update;
  if not found or not public.can_edit(st.workspace_id) then raise exception 'Only editors can call the show'; end if;
  update public.rundown_live_state set caller_id = auth.uid() where rundown_id = rid returning * into st;
  return st;
end $$;

-- Give up control (only the current caller can).
create or replace function public.live_release_control(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare st public.rundown_live_state;
begin
  st := public.live_lock_for_caller(rid);
  update public.rundown_live_state set caller_id = null where rundown_id = rid returning * into st;
  return st;
end $$;

-- Make `target` the current item (null ends the show). Adds the finished item's
-- (actual - planned) seconds to the running over/under. Cueing the current item does nothing.
create or replace function public.live_cue(rid uuid, target uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare
  st public.rundown_live_state;
  planned integer;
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
    delta := floor(extract(epoch from (now() - st.item_started_at)))::integer - coalesce(planned, 0);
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

-- Advance to the next item (skipping headers). On the last item this ends the show.
create or replace function public.live_next(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare
  st public.rundown_live_state;
  cur_pos text;
  target uuid;
begin
  st := public.live_lock_for_caller(rid);
  if st.current_item_id is null and st.show_started_at is not null then
    raise exception 'The show has ended. Reset it or pick an item to cue.';
  end if;
  select position into cur_pos from public.rundown_items where id = st.current_item_id;
  -- Fractional-index keys compare byte-wise, so sort with the C collation.
  select id into target from public.rundown_items
  where rundown_id = rid and kind = 'item'
    and (cur_pos is null or position collate "C" > cur_pos collate "C")
  order by position collate "C"
  limit 1;
  if target is null and st.current_item_id is null then raise exception 'This rundown has no items to cue'; end if;
  return public.live_cue(rid, target);
end $$;

-- Back: undo the last cue if possible (restoring its original start time and over/under),
-- otherwise cue the previous item.
create or replace function public.live_back(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare
  st public.rundown_live_state;
  u jsonb;
  cur_pos text;
  target uuid;
begin
  st := public.live_lock_for_caller(rid);
  u := st.undo_state;
  if u is not null and (u->>'current_item_id' is null
       or exists (select 1 from public.rundown_items where id = (u->>'current_item_id')::uuid and rundown_id = rid)) then
    update public.rundown_live_state set
      current_item_id = (u->>'current_item_id')::uuid,
      item_started_at = (u->>'item_started_at')::timestamptz,
      show_started_at = (u->>'show_started_at')::timestamptz,
      accumulated_offset_seconds = coalesce((u->>'accumulated_offset_seconds')::integer, 0),
      caller_id = auth.uid(),
      undo_state = null
    where rundown_id = rid
    returning * into st;
    update public.rundowns set status = public.live_status_for(st.current_item_id, st.show_started_at)
    where id = rid and status is distinct from public.live_status_for(st.current_item_id, st.show_started_at);
    return st;
  end if;

  select position into cur_pos from public.rundown_items where id = st.current_item_id;
  if cur_pos is null then return st; end if;
  select id into target from public.rundown_items
  where rundown_id = rid and kind = 'item' and position collate "C" < cur_pos collate "C"
  order by position collate "C" desc
  limit 1;
  if target is null then return st; end if;
  return public.live_cue(rid, target);
end $$;

-- Clear the live state so the show can run again. Keeps the current caller.
create or replace function public.live_reset(rid uuid)
returns public.rundown_live_state language plpgsql security definer set search_path = public as $$
declare st public.rundown_live_state;
begin
  st := public.live_lock_for_caller(rid);
  update public.rundown_live_state set
    current_item_id = null, item_started_at = null, show_started_at = null,
    accumulated_offset_seconds = 0, undo_state = null, caller_id = auth.uid()
  where rundown_id = rid
  returning * into st;
  update public.rundowns set status = 'draft' where id = rid and status <> 'draft';
  return st;
end $$;

-- ---------------------------------------------------------------------------
-- Guest change pings
-- ---------------------------------------------------------------------------
-- Guests can't receive postgres_changes (RLS hides the tables from them), so any change to a
-- rundown sends a data-free "changed" broadcast on topic rundown-changes:<rundown_id>. Clients then
-- refetch (guests via guest_rundown(token), which re-checks the link). Failure to send never blocks a write.
create or replace function public.notify_rundown_guests()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  rid text := coalesce(r->>'rundown_id', r->>'id');
begin
  begin
    perform realtime.send(jsonb_build_object('table', tg_table_name), 'changed', 'rundown-changes:' || rid, false);
  exception when others then
    null;
  end;
  return null;
end $$;

create trigger rundowns_notify_guests after insert or update or delete on public.rundowns
  for each row execute function public.notify_rundown_guests();
create trigger rundown_columns_notify_guests after insert or update or delete on public.rundown_columns
  for each row execute function public.notify_rundown_guests();
create trigger rundown_items_notify_guests after insert or update or delete on public.rundown_items
  for each row execute function public.notify_rundown_guests();
create trigger live_state_notify_guests after update on public.rundown_live_state
  for each row execute function public.notify_rundown_guests();
create trigger guest_links_notify_guests after update or delete on public.guest_links
  for each row execute function public.notify_rundown_guests();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.live_lock_for_caller(uuid) from public, anon, authenticated;
revoke execute on function public.notify_rundown_guests() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['live_take_control(uuid)', 'live_release_control(uuid)', 'live_cue(uuid, uuid)',
                           'live_next(uuid)', 'live_back(uuid)', 'live_reset(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
grant execute on function public.server_now() to anon, authenticated;

-- Set or clear one custom-column cell on a rundown item without overwriting the
-- row's other cells, so two people editing different cells of one row don't clobber
-- each other. Runs as the caller, so RLS decides who may write. Returns false when
-- no row was updated (unknown item or no edit rights).
create or replace function public.set_item_cell(item_id uuid, column_id uuid, cell_value jsonb)
returns boolean
language sql
security invoker
set search_path = public
as $$
  with updated as (
    update public.rundown_items
    set cells = case
          when cell_value is null or cell_value = 'null'::jsonb then cells - column_id::text
          else cells || jsonb_build_object(column_id::text, cell_value)
        end,
        updated_by = auth.uid()
    where id = item_id
    returning 1
  )
  select exists (select 1 from updated)
$$;

revoke execute on function public.set_item_cell(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_item_cell(uuid, uuid, jsonb) to authenticated;

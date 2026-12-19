-- Phase 3, batch 2:
--   * Guest links can be limited to chosen columns (and can leave out notes). The guest RPC only
--     returns those columns and strips every other cell value, so nothing else reaches the guest.
--   * A prompter guest view.

alter type public.guest_view add value if not exists 'prompter';

alter table public.guest_links
  add column column_ids uuid[],            -- null = every visible column
  add column show_notes boolean not null default true,
  -- Prompter links: the column whose text scrolls (null = notes).
  add column prompter_column uuid;

create or replace function public.guest_rundown(link_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  link public.guest_links;
  allowed text[];
begin
  select * into link from public.guest_links
  where token = link_token and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then return null; end if;

  select coalesce(array_agg(c.id::text), '{}') into allowed
  from public.rundown_columns c
  where c.rundown_id = link.rundown_id and not c.hidden
    and (link.column_ids is null or c.id = any (link.column_ids));

  return jsonb_build_object(
    'view', link.view,
    'prompter_column', link.prompter_column,
    'rundown', (select to_jsonb(r) - 'workspace_id' - 'settings' from public.rundowns r where r.id = link.rundown_id),
    'project', (select jsonb_build_object('name', p.name, 'time_zone', p.time_zone)
                from public.projects p join public.rundowns r on r.project_id = p.id where r.id = link.rundown_id),
    'columns', coalesce((select jsonb_agg(to_jsonb(c) - 'workspace_id' order by c.position collate "C")
                         from public.rundown_columns c
                         where c.rundown_id = link.rundown_id and c.id::text = any (allowed)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(
                         (to_jsonb(i) - 'workspace_id' - 'updated_by')
                         || jsonb_build_object(
                              'cells', coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(i.cells) e
                                                 where e.key = any (allowed)
                                                    or (link.view = 'prompter' and e.key = link.prompter_column::text)), '{}'::jsonb),
                              'notes', case when link.show_notes then i.notes else '' end)
                         order by i.position collate "C")
                       from public.rundown_items i where i.rundown_id = link.rundown_id), '[]'::jsonb),
    'live', (select to_jsonb(l) - 'workspace_id' - 'caller_id' - 'undo_state' from public.rundown_live_state l where l.rundown_id = link.rundown_id)
  );
end $$;

-- Events can be one show or a whole season:
--   1. rundowns.game_name + rundowns.show_date group an event's rundowns by game or session
--      (e.g. "vs. Baylor" on 2027-10-16). Both are optional; ungrouped rundowns work as before.
--   2. Crew and file storage are removed for now (storage costs). The event-files bucket stays,
--      for event logos only: images up to 1 MB.

alter table public.rundowns
  add column game_name text check (game_name is null or char_length(game_name) between 1 and 120),
  add column show_date date;
create index rundowns_project_game_idx on public.rundowns (project_id, show_date, game_name);

drop table if exists public.event_files;
drop table if exists public.event_folders;
drop table if exists public.event_crew;
drop function if exists public.check_event_file();

update storage.buckets
set file_size_limit = 1048576,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']
where id = 'event-files';

-- Event-level resources, matching Shoflo's event pages:
--   1. projects.logo_path: an event logo, stored in the event-files bucket.
--   2. rundowns.is_template: any rundown can be marked as a template and used to start new rundowns.
--   3. event_crew: the crew list for an event.
--   4. event_folders + event_files: files uploaded to an event, optionally grouped in folders.
--   5. The private `event-files` storage bucket. Object paths are `<workspace_id>/<project_id>/<file>`,
--      so storage policies can check membership from the first path segment.

alter table public.projects add column logo_path text;
-- 20261219070000_cell_styles_templates (rundown editor) adds the same column; keep both safe in either order.
alter table public.rundowns add column if not exists is_template boolean not null default false;
create index if not exists rundowns_templates_idx on public.rundowns (workspace_id) where is_template;

create table public.event_crew (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  role text not null default '' check (char_length(role) <= 120),
  email text not null default '' check (char_length(email) <= 200),
  phone text not null default '' check (char_length(phone) <= 60),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);
create index event_crew_project_idx on public.event_crew (project_id, created_at);

create table public.event_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index event_folders_project_idx on public.event_folders (project_id, name);

create table public.event_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Deleting a folder keeps its files; they move back to the top level.
  folder_id uuid references public.event_folders (id) on delete set null,
  name text not null check (char_length(name) between 1 and 255),
  storage_path text not null unique,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  mime_type text not null default '',
  uploaded_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index event_files_project_idx on public.event_files (project_id, created_at desc);

-- A file must live under its own event's path, and a folder must belong to the same event.
create or replace function public.check_event_file()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.storage_path not like new.workspace_id::text || '/' || new.project_id::text || '/%' then
    raise exception 'File path must be inside its event' using errcode = '22023';
  end if;
  if new.folder_id is not null and not exists (
    select 1 from public.event_folders f where f.id = new.folder_id and f.project_id = new.project_id
  ) then
    raise exception 'Folder belongs to another event' using errcode = '22023';
  end if;
  return new;
end $$;

-- Triggers fire in name order: *_ws (workspace_id) runs before *_zcheck.
create trigger event_crew_ws before insert or update of project_id on public.event_crew
  for each row execute function public.inherit_workspace_from_project();
create trigger event_folders_ws before insert or update of project_id on public.event_folders
  for each row execute function public.inherit_workspace_from_project();
create trigger event_files_ws before insert or update of project_id on public.event_files
  for each row execute function public.inherit_workspace_from_project();
create trigger event_files_zcheck before insert or update on public.event_files
  for each row execute function public.check_event_file();

alter table public.event_crew enable row level security;
alter table public.event_folders enable row level security;
alter table public.event_files enable row level security;

-- Members read, owners and editors write (same rule as other content tables).
do $$
declare t text;
begin
  foreach t in array array['event_crew', 'event_folders', 'event_files'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(workspace_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.can_edit(workspace_id))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (public.can_edit(workspace_id))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('event-files', 'event-files', false, 52428800)
on conflict (id) do nothing;

-- Workspace id from an object path's first segment, or null if it isn't a uuid.
create or replace function public.storage_path_workspace(object_name text)
returns uuid language plpgsql immutable set search_path = public as $$
begin
  return split_part(object_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end $$;

create policy event_files_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'event-files' and public.is_member(public.storage_path_workspace(name)));
create policy event_files_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'event-files' and public.can_edit(public.storage_path_workspace(name)));
create policy event_files_objects_update on storage.objects for update to authenticated
  using (bucket_id = 'event-files' and public.can_edit(public.storage_path_workspace(name)))
  with check (bucket_id = 'event-files' and public.can_edit(public.storage_path_workspace(name)));
create policy event_files_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'event-files' and public.can_edit(public.storage_path_workspace(name)));

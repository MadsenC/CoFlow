-- CoFlow initial schema.
-- Tenancy: every row belongs to a workspace (directly or through its parent).
-- Access is enforced here with row-level security; the UI is never the only check.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.workspace_role as enum ('owner', 'editor', 'viewer');
create type public.rundown_status as enum ('draft', 'live', 'done');
create type public.column_type as enum ('text', 'number', 'time', 'person', 'dropdown');
create type public.item_kind as enum ('item', 'header');
create type public.guest_view as enum ('follow', 'timer', 'display');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  plan text not null default 'internal',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.workspace_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  role public.workspace_role not null default 'editor' check (role <> 'owner'),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  event_date date,
  venue text,
  notes text,
  time_zone text not null default 'America/Chicago',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_workspace_idx on public.projects (workspace_id);

create table public.rundowns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  scheduled_start timestamptz,
  target_end timestamptz,
  status public.rundown_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rundowns_project_idx on public.rundowns (project_id);

create table public.rundown_columns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rundown_id uuid not null references public.rundowns (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  type public.column_type not null default 'text',
  options jsonb not null default '[]'::jsonb, -- dropdown choices
  width integer not null default 160 check (width between 40 and 1200),
  position text not null, -- fractional index
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index rundown_columns_rundown_idx on public.rundown_columns (rundown_id, position);

create table public.rundown_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rundown_id uuid not null references public.rundowns (id) on delete cascade,
  position text not null, -- fractional index
  kind public.item_kind not null default 'item',
  title text not null default '',
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  notes text not null default '',
  cells jsonb not null default '{}'::jsonb, -- { [column_id]: value }
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rundown_items_rundown_idx on public.rundown_items (rundown_id, position);

create table public.rundown_live_state (
  rundown_id uuid primary key references public.rundowns (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  current_item_id uuid references public.rundown_items (id) on delete set null,
  item_started_at timestamptz,
  show_started_at timestamptz,
  caller_id uuid references auth.users (id) on delete set null,
  -- seconds over (+) or under (-) accumulated from items already run
  accumulated_offset_seconds integer not null default 0,
  updated_at timestamptz not null default now()
);

create table public.guest_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rundown_id uuid not null references public.rundowns (id) on delete cascade,
  token text not null unique default translate(encode(gen_random_bytes(18), 'base64'), '+/', '-_'),
  view public.guest_view not null default 'follow',
  label text,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index guest_links_rundown_idx on public.guest_links (rundown_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------
create or replace function public.workspace_role_of(ws uuid)
returns public.workspace_role
language sql stable security definer set search_path = public
as $$
  select role from public.workspace_members
  where workspace_id = ws and user_id = auth.uid()
$$;

create or replace function public.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.workspace_role_of(ws) is not null $$;

create or replace function public.can_edit(ws uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.workspace_role_of(ws) in ('owner', 'editor') $$;

create or replace function public.is_owner(ws uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.workspace_role_of(ws) = 'owner' $$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();
create trigger rundowns_touch before update on public.rundowns
  for each row execute function public.touch_updated_at();
create trigger rundown_items_touch before update on public.rundown_items
  for each row execute function public.touch_updated_at();
create trigger live_state_touch before update on public.rundown_live_state
  for each row execute function public.touch_updated_at();

-- Child rows copy workspace_id from their parent so clients can't spoof it.
create or replace function public.inherit_workspace_from_project()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select workspace_id into new.workspace_id from public.projects where id = new.project_id;
  return new;
end $$;

create or replace function public.inherit_workspace_from_rundown()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select workspace_id into new.workspace_id from public.rundowns where id = new.rundown_id;
  return new;
end $$;

create trigger rundowns_ws before insert or update of project_id on public.rundowns
  for each row execute function public.inherit_workspace_from_project();
create trigger rundown_columns_ws before insert or update of rundown_id on public.rundown_columns
  for each row execute function public.inherit_workspace_from_rundown();
create trigger rundown_items_ws before insert or update of rundown_id on public.rundown_items
  for each row execute function public.inherit_workspace_from_rundown();
create trigger live_state_ws before insert or update of rundown_id on public.rundown_live_state
  for each row execute function public.inherit_workspace_from_rundown();
create trigger guest_links_ws before insert or update of rundown_id on public.guest_links
  for each row execute function public.inherit_workspace_from_rundown();

-- New rundowns get a live-state row and the built-in extra columns.
create or replace function public.init_rundown()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.rundown_live_state (rundown_id, workspace_id)
  values (new.id, new.workspace_id);
  insert into public.rundown_columns (rundown_id, workspace_id, name, type, position) values
    (new.id, new.workspace_id, 'Audio', 'text', 'a0'),
    (new.id, new.workspace_id, 'Video', 'text', 'a1'),
    (new.id, new.workspace_id, 'Lighting', 'text', 'a2');
  return new;
end $$;

create trigger rundowns_init after insert on public.rundowns
  for each row execute function public.init_rundown();

-- Profile row for every auth user; accept any invites addressed to them.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  insert into public.workspace_members (workspace_id, user_id, role)
    select workspace_id, new.id, role from public.workspace_invites
    where lower(email) = lower(new.email)
  on conflict do nothing;
  delete from public.workspace_invites where lower(email) = lower(new.email);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep at least one owner per workspace.
create or replace function public.protect_last_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.workspaces where id = old.workspace_id)
     and not exists (
       select 1 from public.workspace_members
       where workspace_id = old.workspace_id and role = 'owner' and user_id <> old.user_id
     ) then
    raise exception 'A workspace needs at least one owner';
  end if;
  return coalesce(new, old);
end $$;

create trigger workspace_members_last_owner before update or delete on public.workspace_members
  for each row execute function public.protect_last_owner();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.create_workspace(ws_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into public.workspaces (name, created_by) values (ws_name, auth.uid()) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  return ws;
end $$;

-- Invite by email: adds the member now if they already have an account.
create or replace function public.invite_member(ws uuid, invite_email text, invite_role public.workspace_role)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_owner(ws) then raise exception 'Only owners can invite'; end if;
  if invite_role = 'owner' then raise exception 'Invite as editor or viewer, then promote'; end if;
  select id into uid from public.profiles where lower(email) = lower(invite_email);
  if uid is not null then
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, uid, invite_role)
    on conflict (workspace_id, user_id) do update set role = excluded.role;
  else
    insert into public.workspace_invites (workspace_id, email, role, invited_by)
    values (ws, lower(invite_email), invite_role, auth.uid())
    on conflict (workspace_id, email) do update set role = excluded.role;
  end if;
end $$;

-- Read-only data for a guest link. Returns null if the link is unknown, expired or revoked.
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
    'columns', coalesce((select jsonb_agg(to_jsonb(c) - 'workspace_id' order by c.position)
                         from public.rundown_columns c where c.rundown_id = link.rundown_id and not c.hidden), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'workspace_id' - 'updated_by' order by i.position)
                       from public.rundown_items i where i.rundown_id = link.rundown_id), '[]'::jsonb),
    'live', (select to_jsonb(l) - 'workspace_id' - 'caller_id' from public.rundown_live_state l where l.rundown_id = link.rundown_id)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.projects enable row level security;
alter table public.rundowns enable row level security;
alter table public.rundown_columns enable row level security;
alter table public.rundown_items enable row level security;
alter table public.rundown_live_state enable row level security;
alter table public.guest_links enable row level security;

-- Profiles: yourself, and people who share a workspace with you.
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = auth.uid() and b.user_id = profiles.id)
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Workspaces: created through create_workspace().
create policy workspaces_select on public.workspaces for select to authenticated using (public.is_member(id));
create policy workspaces_update on public.workspaces for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));
create policy workspaces_delete on public.workspaces for delete to authenticated using (public.is_owner(id));

-- Members: anyone in the workspace can see the list; owners manage it; anyone can leave.
create policy members_select on public.workspace_members for select to authenticated using (public.is_member(workspace_id));
create policy members_update on public.workspace_members for update to authenticated
  using (public.is_owner(workspace_id)) with check (public.is_owner(workspace_id));
create policy members_delete on public.workspace_members for delete to authenticated
  using (public.is_owner(workspace_id) or user_id = auth.uid());

create policy invites_select on public.workspace_invites for select to authenticated using (public.is_owner(workspace_id));
create policy invites_delete on public.workspace_invites for delete to authenticated using (public.is_owner(workspace_id));

-- Content tables: members read, owners/editors write.
do $$
declare t text;
begin
  foreach t in array array['projects', 'rundowns', 'rundown_columns', 'rundown_items', 'rundown_live_state'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(workspace_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.can_edit(workspace_id))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (public.can_edit(workspace_id))', t);
  end loop;
end $$;

-- Guest links: editors manage; guests never read this table, they call guest_rundown().
create policy guest_links_select on public.guest_links for select to authenticated using (public.can_edit(workspace_id));
create policy guest_links_insert on public.guest_links for insert to authenticated with check (public.can_edit(workspace_id));
create policy guest_links_update on public.guest_links for update to authenticated
  using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id));
create policy guest_links_delete on public.guest_links for delete to authenticated using (public.can_edit(workspace_id));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.create_workspace(text) from public, anon;
revoke execute on function public.invite_member(uuid, text, public.workspace_role) from public, anon;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.invite_member(uuid, text, public.workspace_role) to authenticated;
grant execute on function public.guest_rundown(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: broadcast row changes for the live editor and follow views.
-- ---------------------------------------------------------------------------
alter table public.rundown_items replica identity full;
alter table public.rundown_columns replica identity full;
alter publication supabase_realtime add table
  public.rundowns, public.rundown_columns, public.rundown_items, public.rundown_live_state;

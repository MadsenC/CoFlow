-- Platform admins (CoFlow staff) create customer workspaces and assign their users.
-- Customers can no longer create workspaces themselves; inside their workspace they
-- create projects and rundowns as before.

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
-- Only your own row is visible; nobody writes through the API.
-- Grant the first admin in SQL: insert into public.platform_admins (user_id)
--   select id from auth.users where email = '<you@example.com>';
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

-- Admins can make someone the owner of a new workspace before they have signed up.
alter table public.workspace_invites drop constraint if exists workspace_invites_role_check;

-- Self-serve workspace creation is admin-only now.
create or replace function public.create_workspace(ws_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if not public.is_platform_admin() then raise exception 'Only CoFlow admins can create workspaces'; end if;
  insert into public.workspaces (name, created_by) values (ws_name, auth.uid()) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  return ws;
end $$;

-- Add (or re-role) a user by email. Members now if they have an account, else an invite
-- that becomes a membership when they sign up.
create or replace function public.admin_set_member(ws uuid, member_email text, member_role public.workspace_role)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  member_email := lower(trim(member_email));
  if member_email !~ '^[^@\s]+@[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  select id into uid from public.profiles where lower(email) = member_email;
  if uid is not null then
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, uid, member_role)
    on conflict (workspace_id, user_id) do update set role = excluded.role;
  else
    insert into public.workspace_invites (workspace_id, email, role, invited_by)
    values (ws, member_email, member_role, auth.uid())
    on conflict (workspace_id, email) do update set role = excluded.role;
  end if;
end $$;

-- New customer workspace with its first owner. The admin is not made a member.
create or replace function public.admin_create_workspace(ws_name text, owner_email text, ws_plan text default 'standard')
returns uuid language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  insert into public.workspaces (name, plan, created_by)
  values (trim(ws_name), coalesce(nullif(trim(ws_plan), ''), 'standard'), auth.uid()) returning id into ws;
  perform public.admin_set_member(ws, owner_email, 'owner');
  return ws;
end $$;

create or replace function public.admin_update_workspace(ws uuid, ws_name text, ws_plan text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  update public.workspaces set name = trim(ws_name), plan = coalesce(nullif(trim(ws_plan), ''), plan) where id = ws;
end $$;

-- Removes a member (the last-owner rule still applies) or a pending invite.
create or replace function public.admin_remove_member(ws uuid, member_user uuid, member_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  if member_user is not null then
    delete from public.workspace_members where workspace_id = ws and user_id = member_user;
  end if;
  if member_email is not null then
    delete from public.workspace_invites where workspace_id = ws and email = lower(member_email);
  end if;
end $$;

-- All workspaces with counts, newest first.
create or replace function public.admin_workspaces()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'plan', w.plan, 'created_at', w.created_at,
      'members', (select count(*) from public.workspace_members m where m.workspace_id = w.id),
      'invites', (select count(*) from public.workspace_invites i where i.workspace_id = w.id),
      'projects', (select count(*) from public.projects p where p.workspace_id = w.id)
    ) order by w.created_at desc)
    from public.workspaces w), '[]'::jsonb);
end $$;

-- One workspace with its members (and emails) and pending invites.
create or replace function public.admin_workspace(ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  return (
    select jsonb_build_object(
      'id', w.id, 'name', w.name, 'plan', w.plan, 'created_at', w.created_at,
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', p.email,
          'display_name', p.display_name, 'role', m.role) order by m.created_at)
        from public.workspace_members m join public.profiles p on p.id = m.user_id
        where m.workspace_id = w.id), '[]'::jsonb),
      'invites', coalesce((
        select jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role) order by i.created_at)
        from public.workspace_invites i where i.workspace_id = w.id), '[]'::jsonb)
    )
    from public.workspaces w where w.id = ws);
end $$;

revoke execute on function public.is_platform_admin() from public, anon;
revoke execute on function public.admin_set_member(uuid, text, public.workspace_role) from public, anon;
revoke execute on function public.admin_create_workspace(text, text, text) from public, anon;
revoke execute on function public.admin_update_workspace(uuid, text, text) from public, anon;
revoke execute on function public.admin_remove_member(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_workspaces() from public, anon;
revoke execute on function public.admin_workspace(uuid) from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.admin_set_member(uuid, text, public.workspace_role) to authenticated;
grant execute on function public.admin_create_workspace(text, text, text) to authenticated;
grant execute on function public.admin_update_workspace(uuid, text, text) to authenticated;
grant execute on function public.admin_remove_member(uuid, uuid, text) to authenticated;
grant execute on function public.admin_workspaces() to authenticated;
grant execute on function public.admin_workspace(uuid) to authenticated;

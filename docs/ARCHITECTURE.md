# Architecture

## Overview

```
Browser (Next.js pages + client components)
   │  server components / server actions ──► Supabase Postgres (RLS as the signed-in user)
   │  client components ──────────────────► Supabase Realtime (row changes, broadcast, presence)
   └─ guest links /g/[token] ─────────────► guest_rundown(token) RPC (no account)
```

There is no separate API server. Server components and server actions use the server Supabase client, which carries the user's session cookie, so row-level security decides what each request can see or change.

## Data model

Defined in `supabase/migrations/`. Types for supabase-js are in `src/lib/database.types.ts`.

| Table | Purpose |
| --- | --- |
| `profiles` | One per auth user (email, display name). Created by trigger on sign-up. |
| `workspaces` | The tenant (one per customer organization) and billing unit. Created only by platform admins via `admin_create_workspace(name, owner_email, plan)`. |
| `platform_admins` | CoFlow staff who manage customer organizations at `/admin`. Granted in SQL only. |
| `workspace_members` | User + role (`owner`, `editor`, `viewer`). A workspace always keeps one owner. |
| `workspace_invites` | Pending invites by email; turned into memberships when that email signs up. Use `invite_member()`. |
| `projects` | One per event or show. |
| `rundowns` | A run of show in a project: `scheduled_start`, `target_end`, `status`. |
| `rundown_columns` | User-defined columns (`text`, `number`, `time`, `person`, `dropdown`), ordered by `position`. New rundowns get Audio, Video, Lighting. |
| `rundown_items` | Rows, ordered by `position`. `kind` is `item` or `header`. Built-in fields: `title`, `duration_seconds`, `notes`. Custom column values live in `cells` as `{ [column_id]: value }`. |
| `rundown_live_state` | One row per rundown (created by trigger): current item, when it started, the caller, and accumulated over/under. Drives every follow view. |
| `guest_links` | Revocable read-only links with a `view` of `follow`, `timer`, or `display`. |

An event (`projects` row) is either one show or a season. Rundowns with `game_name` and/or `show_date` are grouped into games or sessions on the event page (`src/lib/event-games.ts`); rundowns with neither are a plain list. `projects.logo_path` points at the event logo in the private `event-files` storage bucket (images up to 1 MB; storage policies check membership from the first path segment, `<workspace_id>/<project_id>/<file>`). `rundowns.is_template` marks a rundown as a starting point: new rundowns can copy any template in the workspace (via `duplicate_rundown`, with times cleared). Pages hand out short-lived signed URLs for logos. Crew lists and file uploads were removed in 20261219100000 to avoid storage costs.

Every content row has `workspace_id`. On child tables a trigger copies it from the parent, so clients never set it themselves.

## Access rules

- Members of a workspace can read everything in it. Owners and editors can write. Owners manage members and the workspace.
- Policies call `is_member(ws)`, `can_edit(ws)`, `is_owner(ws)` (security definer, so they don't recurse through RLS).
- Guests never read tables directly. `/g/[token]` calls `guest_rundown(token)`, which returns the rundown, visible columns, items, and live state, or null if the link is unknown, expired, or revoked.
- Platform admins (`is_platform_admin()`) create workspaces and assign their users through `admin_*` RPCs, which check the role themselves. Admins are not members of customer workspaces, so table policies don't change for them. `create_workspace` is admin-only; customers never create workspaces.
- The UI hiding a button is never the only check. If something must be prevented, add or tighten a policy and a test for it.

## Ordering

Rows and columns use fractional indexes (`src/lib/ordering.ts`). Moving a row writes one `position` value. Always sort with `byPosition`, never `localeCompare`.

## Timing

`src/lib/timing.ts` holds all timing math as pure functions: planned starts, totals, over/under, projected starts in live mode, elapsed and remaining time, and duration parsing and formatting. Every view uses it, so fix timing bugs there and add a test in `timing.test.ts`.

Rules: headers have no duration. Planned start = scheduled start + durations above. When the caller advances, add (actual − planned) of the finished item to `accumulated_offset_seconds`.

## Rundown editor

`/r/[id]` loads the rundown on the server and renders `src/components/editor/rundown-editor.tsx`. Editor state lives in a pure reducer (`src/components/editor/rundown-state.ts`). Each edit is dispatched optimistically, saved by a single-row server action in `src/app/r/[rundownId]/actions.ts`, and rolled back if the save fails. Custom cells are written with the `set_item_cell` RPC, which merges one key into `cells` so concurrent edits to other cells of the same row survive. Deleting a column leaves its values in `cells`, so Undo can restore them.

For Realtime, dispatch the same reducer actions for remote changes: `item/upsert`, `item/delete`, `column/upsert`, `column/delete`, `rundown/patch`. Upserts replace by id, so the echo of a local edit is harmless.

## Real-time

`rundowns`, `rundown_columns`, `rundown_items`, and `rundown_live_state` are in the `supabase_realtime` publication, so clients can subscribe to `postgres_changes` filtered by `rundown_id`. Realtime respects RLS. Use a channel named `rundown:<id>` for broadcast and presence. Timers must compute from `item_started_at` (server time) and correct for the device's clock offset.

Live code lives in `src/lib/realtime/` (hooks and pure helpers) and `src/components/live/`:

- `useRundownSync(snapshot, me)`: members' live rundown. Applies `postgres_changes` for items, columns, the rundown and live state, tracks presence (who is viewing and their selected item/field via `setFocus`), reloads everything on every (re)connect, and reports `connecting` / `live` / `reconnecting`. `onItemChange` lets the editor flash a cell someone else overwrote.
- `useRundownPings(rundownId, onChange)`: a trigger sends a data-free `changed` broadcast on topic `rundown-changes:<id>` for any change to a rundown. Guests (who can't receive `postgres_changes`) and simple views refetch on each ping. `useGuestSync(token, data)` wraps it for guest links.
- `useServerClock()` + `useNow(clock)`: device time corrected to the database clock via the `server_now()` RPC.
- Show calling goes through RPCs that stamp times with the database clock and lock the live-state row: `live_next`, `live_back` (undoes the last cue exactly, else cues the previous item), `live_cue(rid, target)` (jump; `null` ends the show), `live_reset`, `live_take_control`, `live_release_control`. Only the current caller may cue; any editor can take control.
- Pages: `/r/[id]/call` (show caller and live follow for members) and `/r/[id]/share` (guest links). `LiveNav` links editor, call and share pages.

## Duplication

`duplicate_rundown(src, new_name?, target_project?)` and `duplicate_project(src, new_name?)` copy content in one transaction, remapping custom cell values to the new column ids. They run as the caller, so RLS limits them to owners and editors.

## Code layout

| Path | What lives there |
| --- | --- |
| `src/app/` | `/admin` customer organizations (platform admins), `/app` workspaces, `/w/[id]` projects, `/w/[id]/members`, `/p/[id]` rundowns, `/r/[id]` rundown, `/g/[token]` guest view, `/login`, `/auth/*` |
| `src/lib/supabase/` | `server.ts` (server components/actions), `client.ts` (browser, Realtime), `proxy.ts` (session refresh) |
| `src/proxy.ts` | Next.js proxy (formerly middleware): refreshes the session, redirects signed-out users to `/login` |
| `src/lib/auth.ts` | `requireUser()`, `getRole()`, `canEdit()` |
| `src/lib/timing.ts`, `ordering.ts` | Shared pure logic |
| `src/components/ui.tsx` | Minimal shared UI primitives |
| `src/components/views/` | Show views (follow, timer, display, print) shared by `/r/[id]/(follow\|timer\|display\|print)` and `/g/[token]`. `useLiveView` refetches on `useRundownPings` and ticks `useServerClock` time; `data.ts` loads members' and guests' data into one `ViewData` shape. |
| `src/lib/show-views.ts` | Pure helpers for the views: clock offset, now/next, timer colours, time-zone formatting |

Next.js 16 note: this version has breaking changes from older Next.js (proxy instead of middleware, async `params`/`cookies`, Cache Components on). Read `node_modules/next/dist/docs/` before using an unfamiliar API.

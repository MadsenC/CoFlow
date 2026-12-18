# Contributing

## Workflow

1. Branch from `main`: `feat/<area>-<short-name>` or `fix/...`.
2. Keep pull requests small and focused on one workstream. Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` before pushing.
3. CI must be green before merging. Squash-merge.

## Database changes

- Never edit a migration that is on `main`. Add a new file: `pnpm exec supabase migration new <name>`.
- Every new table gets `workspace_id`, RLS enabled, and policies using `is_member` / `can_edit` / `is_owner`.
- Update `src/lib/database.types.ts` in the same PR (or regenerate with `pnpm db:types` and copy over).
- Coordinate before changing an existing table's columns, since other workstreams read them.

## Workstreams and ownership

Parallel work is split by folder to avoid conflicts. Touch another stream's files only with a small, clearly described change.

| Workstream | Owns |
| --- | --- |
| Rundown editor + timing | `src/app/r/[rundownId]/` (editor UI), `src/components/editor/`, `src/lib/timing.ts` |
| Real-time + show caller + sharing | `src/lib/realtime/`, `src/components/live/`, guest-link management UI, presence |
| Show views + output | `src/app/g/[token]/`, `src/app/r/[rundownId]/(views)/` (timer, display, follow, print), `src/components/views/`, duplicate rundown |

Shared and owned by whoever needs a change (keep changes small): `src/lib/database.types.ts`, `src/lib/ordering.ts`, `src/components/ui.tsx`, `supabase/migrations/`.

## Conventions

- Server components and server actions for reads and writes; client components only where interaction or Realtime needs them.
- Use `requireUser()` at the top of every authenticated page and action.
- Pure logic goes in `src/lib/` with Vitest tests next to it.
- Times are stored in UTC; display in the project's `time_zone`. Durations are whole seconds.

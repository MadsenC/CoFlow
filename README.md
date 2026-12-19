# CoFlow

A live run of show for event and broadcast crews. Build the rundown, call the show, and every crew device follows along in real time.

Stack: Next.js 16 (App Router, TypeScript, Tailwind 4) and Supabase (Postgres with row-level security, Auth, Realtime).

## Run it locally

Needs Node 22+, pnpm 10+, and Docker (for the local Supabase stack).

```bash
pnpm install
pnpm db:start                 # starts local Supabase and applies supabase/migrations
cp .env.example .env.local    # paste the API URL and publishable (or anon) key printed by db:start
pnpm dev                      # open http://127.0.0.1:3000
```

Sign-in emails go to the local mail catcher that `db:start` prints (Mailpit, usually http://127.0.0.1:54324).

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

CI runs the same on every pull request.

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): data model, access rules, real-time, and where code goes
- [docs/DEPLOY.md](docs/DEPLOY.md): putting it live on Supabase and Vercel
- [CONTRIBUTING.md](CONTRIBUTING.md): workflow and conventions, including how parallel workstreams split the code

# Deploying CoFlow

Production runs on Supabase (database, auth, realtime) and Vercel (the Next.js app). Both have free tiers that are enough for internal testing.

## 1. Supabase project

1. Create a project at [supabase.com/dashboard](https://supabase.com/dashboard). Save the database password.
2. Apply the migrations. Either:
   - CLI: `pnpm exec supabase link --project-ref <ref>` then `pnpm exec supabase db push`, or
   - Dashboard: run each file in `supabase/migrations/` in name order in the SQL Editor.
3. **Authentication → URL Configuration**
   - Site URL: your production URL, e.g. `https://coflow.vercel.app`
   - Redirect URLs: `https://coflow.vercel.app/**` and, for Vercel previews, `https://*-<your-vercel-team>.vercel.app/**`
4. **Authentication → Emails → SMTP**: the built-in mailer is rate-limited (a few emails an hour). Before inviting more than a handful of testers, add custom SMTP (for example Resend or Postmark).
5. **Authentication → Emails → Templates** (needs custom SMTP on the free plan): paste `supabase/templates/magic_link.html` into both **Magic link** and **Confirm signup**, subject "Your CoFlow sign-in link", and set **Email OTP length** to 6. Sign-in works with the default emails too (the app uses the implicit flow, so links work in any browser); the custom template adds a code people can type on the sign-in page and skips the extra redirect.
6. **Project Settings → API Keys**: copy the project URL and the publishable key (or the legacy anon key).

## 2. Vercel project

1. At [vercel.com/new](https://vercel.com/new), import the `MadsenC/CoFlow` GitHub repo. The defaults detect Next.js and pnpm.
2. Environment variables (Production and Preview):
   - `NEXT_PUBLIC_SUPABASE_URL` = the Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the publishable (or anon) key
   - `NEXT_PUBLIC_SITE_URL` = the production URL (fallback for sign-in links)
3. Deploy. Every push to `main` redeploys production; every pull request gets a preview URL.

## 3. Smoke test

1. Open the production URL, sign in with your email, and click the link.
2. Make yourself a platform admin (once per database) in the SQL Editor:
   `insert into public.platform_admins (user_id) select id from auth.users where email = '<your email>';`
3. Open `/admin`, create an organization with yourself (or a tester) as owner, then create a project and rundown in it; add a few items with durations.
4. Open the call page on one device and the follow view on another; press Next and check the second device follows within a second.
5. Create a guest link and open it in a private window.

## Later migrations

Add a new file with `pnpm exec supabase migration new <name>`, merge it, then run `pnpm exec supabase db push` against production (or run it in the SQL Editor). The app deploy does not apply migrations.

import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Input, Logo } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { sendMagicLink, verifyCode } from "./actions";
import { safeNext } from "@/lib/auth-messages";
import { SubmitButton } from "./submit-button";

const str = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : "";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const sent = str(params.sent);
  const error = str(params.error);
  const next = safeNext(params.next);

  // Already signed in (for example, the link was opened twice): go straight in.
  await io(); // getClaims reads the clock, which must not run during a prerender
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims) redirect(next);

  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-surface px-6 py-24">
      <Link href="/" className="mb-8">
        <Logo className="text-xl" />
      </Link>
      <div className="w-full max-w-sm rounded-xl border border-line bg-bg p-8 shadow-xl shadow-black/5">
        <h1 className="text-xl font-semibold">
          {sent ? "Check your email" : "Sign in"}
        </h1>
        {sent ? (
          <>
            <p className="mt-4 text-muted">
              We emailed a sign-in link to{" "}
              <span className="font-medium text-fg">{sent}</span>. Open it on
              any device to sign in. It works once and expires in an hour.
            </p>
            {error && <p className="mt-4 text-sm text-live">{error}</p>}
            <details
              className="mt-6 rounded-md border border-line px-3 py-2"
              open={Boolean(error)}
            >
              <summary className="cursor-pointer text-sm text-muted">
                The email has a code instead?
              </summary>
              <form
                action={verifyCode}
                className="mt-3 flex flex-col gap-3 pb-1"
              >
                <input type="hidden" name="email" value={sent} />
                <input type="hidden" name="next" value={next} />
                <Input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  placeholder="Code from the email"
                  aria-label="Code from the email"
                  className="text-center text-lg tracking-widest"
                  required
                />
                <SubmitButton pendingText="Signing in…">
                  Sign in with code
                </SubmitButton>
              </form>
            </details>
            <div className="mt-6 flex items-center justify-between text-sm">
              <form action={sendMagicLink}>
                <input type="hidden" name="email" value={sent} />
                <input type="hidden" name="next" value={next} />
                <button
                  type="submit"
                  className="text-muted underline-offset-2 hover:text-fg hover:underline"
                >
                  Send a new email
                </button>
              </form>
              <Link
                href={`/login?${new URLSearchParams({ next })}`}
                className="text-muted underline-offset-2 hover:text-fg hover:underline"
              >
                Use a different email
              </Link>
            </div>
          </>
        ) : (
          <form action={sendMagicLink} className="mt-6 flex flex-col gap-3">
            <input type="hidden" name="next" value={next} />
            <Input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              defaultValue={str(params.email)}
              required
              autoFocus
            />
            <SubmitButton pendingText="Sending…">
              Email me a sign-in link
            </SubmitButton>
            {error && <p className="text-sm text-live">{error}</p>}
          </form>
        )}
      </div>
    </main>
  );
}

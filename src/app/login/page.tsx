import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Input } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { sendMagicLink, verifyCode } from "./actions";
import { safeNext } from "@/lib/auth-messages";
import { SubmitButton } from "./submit-button";

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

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
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-24">
      <h1 className="text-2xl font-semibold">Sign in to CoFlow</h1>
      {sent ? (
        <>
          <p className="mt-4 text-neutral-600">
            We emailed a sign-in link to <span className="font-medium text-neutral-900">{sent}</span>. Open it on this
            device, or enter the code from the email here.
          </p>
          <form action={verifyCode} className="mt-6 flex flex-col gap-3">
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
              autoFocus
            />
            <SubmitButton pendingText="Signing in…">Sign in with code</SubmitButton>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </form>
          <div className="mt-6 flex items-center justify-between text-sm">
            <form action={sendMagicLink}>
              <input type="hidden" name="email" value={sent} />
              <input type="hidden" name="next" value={next} />
              <button type="submit" className="text-neutral-600 underline-offset-2 hover:text-neutral-900 hover:underline">
                Send a new email
              </button>
            </form>
            <Link
              href={`/login?${new URLSearchParams({ next })}`}
              className="text-neutral-600 underline-offset-2 hover:text-neutral-900 hover:underline"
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
          <SubmitButton pendingText="Sending…">Email me a sign-in link</SubmitButton>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </form>
      )}
    </main>
  );
}

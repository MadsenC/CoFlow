import Link from "next/link";
import { Card, Input, Logo } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { sendMagicLink } from "./actions";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { sent, error, next } = await searchParams;
  const safeNext = typeof next === "string" && next.startsWith("/") ? next : "/app";
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center px-6 py-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(45,212,191,0.14),transparent_70%)]" />
      <Link href="/" className="relative mb-8">
        <Logo className="text-xl" />
      </Link>
      <Card className="relative w-full max-w-sm p-8 shadow-2xl shadow-black/40">
        {sent ? (
          <div className="text-center">
            <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-accent/15 text-2xl text-accent" aria-hidden>
              ✉
            </div>
            <h1 className="text-xl font-semibold">Check your email</h1>
            <p className="mt-2 text-sm text-muted">
              We sent a sign-in link to <span className="text-fg">{String(sent)}</span>. Open it on this device to continue.
            </p>
            <Link href={`/login?next=${encodeURIComponent(safeNext)}`} className="mt-6 inline-block text-sm text-accent hover:underline">
              Use a different email
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Sign in</h1>
            <p className="mt-1 text-sm text-muted">We&apos;ll email you a link. No password needed.</p>
            <form action={sendMagicLink} className="mt-6 flex flex-col gap-3">
              <input type="hidden" name="next" value={safeNext} />
              <label className="text-xs font-medium text-muted" htmlFor="email">
                Work email
              </label>
              <Input id="email" name="email" type="email" placeholder="you@example.com" required autoFocus autoComplete="email" />
              <SubmitButton pendingLabel="Sending link…" className="mt-2 py-2.5">
                Email me a sign-in link
              </SubmitButton>
              {error && <p className="rounded-md bg-live/10 px-3 py-2 text-sm text-live">{String(error)}</p>}
            </form>
          </>
        )}
      </Card>
    </main>
  );
}

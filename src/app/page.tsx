import Link from "next/link";
import { Logo, buttonStyles } from "@/components/ui";

const features = [
  ["Build the rundown", "A fast, spreadsheet-style editor with segments, custom columns and automatic timing."],
  ["Call the show", "One caller drives the live cue. Everyone sees what's on now, what's next and how far over or under you are."],
  ["Every device follows", "Share role-based links for crew, talent and confidence monitors. Changes sync instantly."],
] as const;

export default function Home() {
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-40 h-[480px] bg-[radial-gradient(ellipse_at_center,rgba(45,212,191,0.18),transparent_65%)]" />
      <header className="relative mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-lg" />
        <Link href="/login" className={buttonStyles.ghost}>
          Sign in
        </Link>
      </header>
      <main className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-20">
        <p className="text-sm font-medium tracking-wider text-accent uppercase">Live run of show</p>
        <h1 className="mt-4 max-w-3xl text-5xl font-semibold tracking-tight sm:text-6xl">
          Keep every crew member on the same cue.
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-muted">
          Build the rundown, call the show, and every device in the building follows along in real time.
        </p>
        <div className="mt-10 flex gap-3">
          <Link href="/app" className={`${buttonStyles.primary} px-5 py-3 text-base`}>
            Open CoFlow
          </Link>
        </div>
        <div className="mt-20 grid gap-4 sm:grid-cols-3">
          {features.map(([title, body]) => (
            <div key={title} className="rounded-xl border border-line bg-surface/70 p-5">
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-2 text-sm text-muted">{body}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

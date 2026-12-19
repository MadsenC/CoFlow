import Link from "next/link";

const VIEWS = [
  ["follow", "Follow"],
  ["timer", "Timer"],
  ["display", "Display"],
  ["print", "Print"],
] as const;

/** Links to a rundown's show views. Drop into the editor header or anywhere a rundown is listed. */
export function ViewLinks({ rundownId, current, className = "" }: { rundownId: string; current?: string; className?: string }) {
  return (
    <nav className={`flex gap-3 text-sm ${className}`}>
      {VIEWS.map(([slug, label]) =>
        slug === current ? (
          <span key={slug} className="font-medium">{label}</span>
        ) : (
          <Link key={slug} href={`/r/${rundownId}/${slug}`} className="text-neutral-500 hover:text-neutral-900">
            {label}
          </Link>
        ),
      )}
    </nav>
  );
}

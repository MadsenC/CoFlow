import Link from "next/link";

/** Links between a rundown's editor, show-caller and sharing pages. Drop into any rundown header. */
export function LiveNav({ rundownId, current }: { rundownId: string; current?: "edit" | "call" | "share" }) {
  const links = [
    { key: "edit", href: `/r/${rundownId}`, label: "Edit" },
    { key: "call", href: `/r/${rundownId}/call`, label: "Call show" },
    { key: "share", href: `/r/${rundownId}/share`, label: "Share" },
  ] as const;
  return (
    <nav className="flex gap-1 rounded-lg border border-line bg-surface-2 p-0.5 text-sm">
      {links.map((l) => (
        <Link
          key={l.key}
          href={l.href}
          aria-current={current === l.key ? "page" : undefined}
          className={`rounded-md px-3 py-1 ${current === l.key ? "bg-surface-3 font-medium text-fg shadow-sm" : "text-muted hover:text-fg"}`}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

import Link from "next/link";

/** Links between a rundown's editor, show-caller and sharing pages. Drop into any rundown header. */
export function LiveNav({ rundownId, current }: { rundownId: string; current?: "edit" | "call" | "share" }) {
  const links = [
    { key: "edit", href: `/r/${rundownId}`, label: "Edit" },
    { key: "call", href: `/r/${rundownId}/call`, label: "Call show" },
    { key: "share", href: `/r/${rundownId}/share`, label: "Share" },
  ] as const;
  return (
    <nav className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm">
      {links.map((l) => (
        <Link
          key={l.key}
          href={l.href}
          aria-current={current === l.key ? "page" : undefined}
          className={`rounded-md px-3 py-1 ${current === l.key ? "bg-white font-medium shadow-sm" : "text-neutral-600 hover:text-neutral-900"}`}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

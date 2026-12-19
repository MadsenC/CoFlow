import type { ReactNode } from "react";

/**
 * Collapsible section in the rundown editor's segment-card style: a band header with a chevron,
 * title and count chip, over a rounded card body. Uses native <details>, so it needs no client JS.
 */
export function Section({
  title,
  count,
  meta,
  defaultOpen = true,
  children,
}: {
  title: string;
  count?: number;
  /** Extra chips after the count, e.g. a game date. */
  meta?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    // No overflow-hidden here: it would clip row menus that open past the card's edge. The header and
    // the last row round their own corners instead.
    <details open={defaultOpen} className="group/section mb-6 rounded-2xl border border-line bg-bg">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-2xl bg-surface-2/70 px-5 py-3 select-none group-open/section:rounded-b-none hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 16 16" className="size-3.5 text-muted transition-transform duration-200 group-open/section:rotate-0 -rotate-90" aria-hidden>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="font-semibold">{title}</span>
        {count != null && <Chip>{count}</Chip>}
        {meta}
      </summary>
      <div className="rounded-b-2xl border-t border-line [&>:last-child]:rounded-b-2xl [&>ul:last-child>li:last-child]:rounded-b-2xl">{children}</div>
    </details>
  );
}

/** Small mono chip with an optional uppercase label, like the editor's TOTAL / START → END chips. */
export function Chip({ label, children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full bg-surface-3/80 px-2 py-0.5 font-mono text-xs text-muted tabular-nums ${className}`}>
      {label && <span className="font-sans text-[10px] font-semibold tracking-wider text-faint uppercase">{label}</span>}
      {children}
    </span>
  );
}

/** Calendar tile for an event date ("2027-01-21" → JAN / 21). */
export function DateTile({ date }: { date: string | null }) {
  const valid = date && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const d = valid ? new Date(`${date}T12:00:00Z`) : null;
  return (
    <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl border border-line bg-surface leading-none">
      {d ? (
        <>
          <span className="text-[10px] font-semibold tracking-wider text-live uppercase">{d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}</span>
          <span className="mt-0.5 text-base font-semibold tabular-nums">{d.getUTCDate()}</span>
        </>
      ) : (
        <span className="text-faint">—</span>
      )}
    </span>
  );
}

/** "+ New …" pill that opens a small form panel below it. Native <details>, no client JS. */
export function CreatePopover({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group/create relative">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full bg-fg px-3.5 py-2 text-sm font-medium text-bg transition-colors select-none hover:bg-fg/85 [&::-webkit-details-marker]:hidden">
        <span className="transition-transform duration-200 group-open/create:rotate-45" aria-hidden>
          +
        </span>
        {label}
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-[min(28rem,calc(100vw-3rem))] animate-pop-in rounded-2xl border border-line bg-bg p-4 shadow-2xl shadow-black/15">{children}</div>
    </details>
  );
}

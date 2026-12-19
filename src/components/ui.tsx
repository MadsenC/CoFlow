// Shared UI primitives in CoFlow's "Studio" look (light and dark). Keep the names stable; other workstreams import them.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
        <rect width="24" height="24" rx="6" className="fill-fg" />
        <path d="M6 8h8M6 12h12M6 16h6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="text-bg" />
      </svg>
      CoFlow
    </span>
  );
}

/** Top bar for signed-in pages: logo, optional breadcrumb trail, and a right-hand slot. */
export function AppBar({ crumbs = [], right }: { crumbs?: { href: string; label: string }[]; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-6 text-sm">
        <Link href="/app" className="shrink-0">
          <Logo />
        </Link>
        {crumbs.map((c) => (
          <span key={c.href} className="flex min-w-0 items-center gap-3">
            <span className="text-faint">/</span>
            <Link href={c.href} className="truncate text-muted hover:text-fg">
              {c.label}
            </Link>
          </span>
        ))}
        <div className="ml-auto flex items-center gap-3">
          {right}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

export function Page({
  title,
  leading,
  eyebrow,
  subtitle,
  back,
  crumbs,
  actions,
  barRight,
  children,
}: {
  title: string;
  /** Shown left of the title, e.g. an event logo. */
  leading?: ReactNode;
  /** Small uppercase label above the title, e.g. "Workspace". */
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  crumbs?: { href: string; label: string }[];
  actions?: ReactNode;
  barRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <AppBar crumbs={crumbs ?? (back ? [back] : [])} right={barRight} />
      <div className="flex-1 bg-surface">
        <main className="mx-auto w-full max-w-6xl animate-fade-in px-6 py-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              {leading}
              <div className="min-w-0">
              {eyebrow && <div className="mb-1.5 text-[11px] font-semibold tracking-widest text-faint uppercase">{eyebrow}</div>}
              <h1 className="truncate text-3xl font-semibold tracking-tight">{title}</h1>
              {subtitle && <div className="mt-1.5 text-sm text-muted">{subtitle}</div>}
              </div>
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
          {children}
        </main>
      </div>
    </>
  );
}

const base = "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50";
export const buttonStyles = {
  primary: `${base} bg-fg text-bg hover:bg-fg/85`,
  secondary: `${base} border border-line-strong bg-surface-2 text-fg hover:bg-surface-3`,
  ghost: `${base} text-muted hover:bg-surface-2 hover:text-fg`,
  danger: `${base} text-live hover:bg-live/10`,
};
/** Rounded "pill" buttons, as used across the rundown editor's toolbar. */
const pill = base.replace("rounded-md px-3", "rounded-full px-3.5");
export const pillStyles = {
  primary: `${pill} bg-fg text-bg hover:bg-fg/85`,
  secondary: `${pill} border border-line bg-bg text-fg hover:bg-surface-2`,
  ghost: `${pill} text-muted hover:bg-surface-2 hover:text-fg`,
};

export function Button({ className = "", variant = "primary", ...props }: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return <button className={`${buttonStyles[variant]} ${className}`} {...props} />;
}

const field = "rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25";

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`${field} ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${field} px-2 ${className}`} {...props} />;
}

export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return <div className={`rounded-2xl border border-line bg-bg ${className}`} {...props} />;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-[11px] font-semibold tracking-widest text-muted uppercase">{children}</h2>
      {right}
    </div>
  );
}

export function List({ children, empty }: { children: ReactNode[]; empty: string }) {
  if (children.length === 0)
    return <EmptyState>{empty}</EmptyState>;
  return <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-bg">{children}</ul>;
}

export function ListLink({ href, title, meta, icon }: { href: string; title: string; meta?: ReactNode; icon?: ReactNode }) {
  return (
    <li>
      <Link href={href} className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2">
        {icon}
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        {meta && <span className="text-sm text-muted">{meta}</span>}
        <span className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent">→</span>
      </Link>
    </li>
  );
}

/** Dashed placeholder box for empty lists. */
export function EmptyState({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted ${className}`}>{children}</div>;
}

/** Two-letter badge used as an icon for workspaces, events and people. */
export function Initials({ name, className = "" }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-xs font-semibold text-fg ${className}`}>
      {letters || "?"}
    </span>
  );
}

export function SignOut({ email }: { email?: string | null }) {
  return (
    <form action="/auth/signout" method="post" className="flex items-center gap-3 text-sm">
      {email && <span className="hidden text-muted sm:inline">{email}</span>}
      <button className={pillStyles.ghost}>Sign out</button>
    </form>
  );
}

// Minimal shared UI primitives. Replace or extend freely; keep the names stable.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function Page({ title, back, actions, children }: { title: string; back?: { href: string; label: string }; actions?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      {back && (
        <Link href={back.href} className="text-sm text-neutral-500 hover:text-neutral-900">
          ← {back.label}
        </Link>
      )}
      <div className="mt-2 mb-8 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {actions}
      </div>
      {children}
    </main>
  );
}

export function Button({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      className={`rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`rounded-md border border-neutral-300 px-3 py-2 text-sm ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`rounded-md border border-neutral-300 px-2 py-2 text-sm ${className}`} {...props} />;
}

export function List({ children, empty }: { children: ReactNode[]; empty: string }) {
  if (children.length === 0) return <p className="text-sm text-neutral-500">{empty}</p>;
  return <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">{children}</ul>;
}

export function ListLink({ href, title, meta }: { href: string; title: string; meta?: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between px-4 py-3 hover:bg-neutral-50">
        <span className="font-medium">{title}</span>
        {meta && <span className="text-sm text-neutral-500">{meta}</span>}
      </Link>
    </li>
  );
}

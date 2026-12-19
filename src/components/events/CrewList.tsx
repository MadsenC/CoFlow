"use client";

import { useRef, useState, useTransition } from "react";
import type { EventCrew } from "@/lib/database.types";
import { addCrew, deleteCrew, updateCrew } from "@/app/p/[projectId]/actions";

type Field = "name" | "role" | "email" | "phone";
const FIELDS: { key: Field; label: string; placeholder: string; type?: string }[] = [
  { key: "name", label: "Name", placeholder: "Name" },
  { key: "role", label: "Role", placeholder: "Role, e.g. Director" },
  { key: "email", label: "Email", placeholder: "Email", type: "email" },
  { key: "phone", label: "Phone", placeholder: "Phone", type: "tel" },
];

// Same look as the rundown editor's cells: plain text until hovered or focused.
const cell =
  "block w-full min-w-0 rounded-md bg-transparent px-2 py-1.5 text-sm outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-faint hover:bg-black/[0.03] focus:bg-bg focus:shadow-[inset_0_0_0_2px_var(--accent)] dark:hover:bg-white/[0.04]";
const grid = "grid grid-cols-[minmax(10rem,1.2fr)_minmax(8rem,1fr)_minmax(10rem,1.2fr)_minmax(7rem,0.8fr)_2rem] items-center gap-2";

/** The event's crew list. Editors edit cells in place (saved on blur), add people and remove them. */
export function CrewList({ projectId, crew, editable }: { projectId: string; crew: EventCrew[]; editable: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);

  const save = (member: EventCrew, field: Field, value: string) => {
    if (value.trim() === member[field]) return;
    startTransition(async () => {
      const res = await updateCrew(projectId, member.id, field, value);
      setError(res.error ?? null);
    });
  };

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[44rem]">
        <div className={`${grid} border-b border-line px-5 py-2 text-[11px] font-semibold tracking-widest text-faint uppercase`}>
          {FIELDS.map((f) => (
            <span key={f.key} className="px-2">
              {f.label}
            </span>
          ))}
          <span className="sr-only">Actions</span>
        </div>
        {crew.length === 0 && <p className="px-7 py-5 text-sm text-muted">No crew yet.{editable && " Add the people working this event below."}</p>}
        <ul className="divide-y divide-line">
          {crew.map((m) => (
            <li key={m.id} className={`group ${grid} animate-row-in px-5 py-1.5 transition-colors hover:bg-surface`}>
              {FIELDS.map((f) =>
                editable ? (
                  <input
                    key={f.key}
                    type={f.type ?? "text"}
                    defaultValue={m[f.key]}
                    placeholder={f.key === "name" ? f.placeholder : "—"}
                    aria-label={`${f.label} for ${m.name}`}
                    onBlur={(e) => save(m, f.key, e.currentTarget.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className={`${cell} ${f.key === "name" ? "font-medium" : "text-muted"}`}
                  />
                ) : (
                  <ReadCell key={f.key} field={f.key} value={m[f.key]} />
                ),
              )}
              {editable ? (
                <button
                  type="button"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => startTransition(async () => setError((await deleteCrew(projectId, m.id)).error ?? null))}
                  className="flex size-7 items-center justify-center rounded-full text-faint opacity-0 transition group-hover:opacity-100 hover:bg-live/10 hover:text-live focus:opacity-100"
                >
                  ×
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
        {editable && (
          <form
            ref={form}
            action={(fd) =>
              startTransition(async () => {
                const res = await addCrew(projectId, fd);
                setError(res.error ?? null);
                if (!res.error) {
                  form.current?.reset();
                  form.current?.querySelector<HTMLInputElement>("input[name=name]")?.focus();
                }
              })
            }
            className={`${grid} border-t border-dashed border-line px-5 py-2`}
          >
            {FIELDS.map((f) => (
              <input key={f.key} name={f.key} type={f.type ?? "text"} placeholder={f.key === "name" ? "+ Add a person" : f.placeholder} required={f.key === "name"} aria-label={`New crew ${f.label.toLowerCase()}`} className={cell} />
            ))}
            <button type="submit" disabled={pending} aria-label="Add crew member" className="flex size-7 items-center justify-center rounded-full bg-fg text-bg transition hover:bg-fg/85 disabled:opacity-50">
              +
            </button>
          </form>
        )}
        {error && <p role="alert" className="mx-5 mb-3 rounded-lg bg-live/10 px-3 py-2 text-sm text-live">{error}</p>}
      </div>
    </div>
  );
}

function ReadCell({ field, value }: { field: Field; value: string }) {
  if (!value) return <span className="px-2 text-sm text-faint">—</span>;
  const href = field === "email" ? `mailto:${value}` : field === "phone" ? `tel:${value.replace(/[^\d+]/g, "")}` : null;
  return href ? (
    <a href={href} className="truncate px-2 text-sm text-muted hover:text-accent">
      {value}
    </a>
  ) : (
    <span className={`truncate px-2 text-sm ${field === "name" ? "font-medium" : "text-muted"}`}>{value}</span>
  );
}

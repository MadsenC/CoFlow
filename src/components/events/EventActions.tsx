"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Input, Select, buttonStyles, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { duplicateProject } from "@/components/views/actions";
import { updateProject } from "@/app/p/[projectId]/actions";
import type { EventFields } from "@/lib/event-form";

export type EventSummary = EventFields & { id: string };

type Open = "edit" | "duplicate" | null;

/**
 * Edit (rename) and Duplicate for one event. `layout="buttons"` shows two buttons, for the event's own page;
 * `layout="menu"` shows a "⋯" menu, for a row in the events list.
 */
export function EventActions({ event, layout }: { event: EventSummary; layout: "buttons" | "menu" }) {
  const [open, setOpen] = useState<Open>(null);
  return (
    <>
      {layout === "buttons" ? (
        <>
          <button type="button" className={pillStyles.secondary} onClick={() => setOpen("edit")}>
            Edit event
          </button>
          <button type="button" className={pillStyles.secondary} onClick={() => setOpen("duplicate")}>
            Duplicate event
          </button>
        </>
      ) : (
        <RowMenu name={event.name} onPick={setOpen} />
      )}
      {open === "edit" && <EditEventDialog event={event} onClose={() => setOpen(null)} />}
      {open === "duplicate" && <DuplicateEventDialog event={event} onClose={() => setOpen(null)} />}
    </>
  );
}

function RowMenu({ name, onPick }: { name: string; onPick: (o: Open) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const pick = (o: Open) => {
    setOpen(false);
    onPick(o);
  };
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${pillStyles.ghost} size-8 px-0!`}>
        ⋯
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1 w-44 animate-pop-in rounded-xl border border-line-strong bg-surface-2 p-1.5 shadow-2xl shadow-black/20">
          <button type="button" role="menuitem" onClick={() => pick("edit")} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-3">
            Rename or edit…
          </button>
          <button type="button" role="menuitem" onClick={() => pick("duplicate")} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-3">
            Duplicate…
          </button>
        </div>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // No close() in a cleanup: in dev, React re-runs effects, and the async "close" event would
    // fire onClose and shut the dialog right after it opens. Unmounting removes it anyway.
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-full max-w-lg animate-pop-in rounded-2xl border border-line bg-bg p-0 text-fg shadow-2xl backdrop:bg-black/40"
    >
      <div className="p-6">
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

function timeZones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return Array.from(new Set(["UTC", current, ...all]));
}

function EditEventDialog({ event, onClose }: { event: EventSummary; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function save(form: FormData) {
    const result = await updateProject(event.id, form);
    if (result.error) setError(result.error);
    else onClose();
  }
  return (
    <Modal title="Edit event" onClose={onClose}>
      <form action={save} className="grid gap-3">
        <Field label="Name">
          <Input name="name" defaultValue={event.name} required maxLength={200} autoFocus />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date">
            <Input name="event_date" type="date" defaultValue={event.event_date ?? ""} className="w-full min-w-0" />
          </Field>
          <Field label="Venue">
            <Input name="venue" defaultValue={event.venue ?? ""} placeholder="Optional" className="w-full min-w-0" />
          </Field>
        </div>
        <Field label="Time zone (rundown times show in this zone)">
          <Select name="time_zone" defaultValue={event.time_zone}>
            {timeZones(event.time_zone).map((tz) => (
              <option key={tz} value={tz}>
                {tz.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notes">
          <textarea
            name="notes"
            defaultValue={event.notes ?? ""}
            rows={3}
            className="rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none"
          />
        </Field>
        {error && <p role="alert" className="rounded-md bg-live/10 px-3 py-2 text-sm text-live">{error}</p>}
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className={buttonStyles.ghost} onClick={onClose}>
            Cancel
          </button>
          <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function DuplicateEventDialog({ event, onClose }: { event: EventSummary; onClose: () => void }) {
  return (
    <Modal title="Duplicate event" onClose={onClose}>
      <form action={duplicateProject.bind(null, event.id)} className="grid gap-3">
        <p className="text-sm text-muted">Copies the event and every rundown in it, with their columns, rows and cell values. Live state and guest links are not copied.</p>
        <Field label="Name of the copy">
          <Input name="name" defaultValue={`${event.name} (copy)`} required maxLength={200} autoFocus />
        </Field>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className={buttonStyles.ghost} onClick={onClose}>
            Cancel
          </button>
          <SubmitButton pendingLabel="Duplicating…">Duplicate</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

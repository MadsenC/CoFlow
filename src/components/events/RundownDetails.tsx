"use client";

import { useState } from "react";
import { Input, buttonStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { updateRundownDetails } from "@/app/p/[projectId]/actions";
import { Field, Modal } from "./EventActions";

type Props = {
  projectId: string;
  rundown: { id: string; name: string; game_name: string | null; show_date: string | null };
  /** Game names already used in this event, offered as suggestions. */
  games: string[];
};

/** Menu item that opens a dialog to rename a rundown or move it to a game or session. */
export function RundownDetailsButton({ projectId, rundown, games }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listId = `games-${rundown.id}`;
  async function save(form: FormData) {
    const res = await updateRundownDetails(projectId, rundown.id, form);
    if (res.error) setError(res.error);
    else setOpen(false);
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-3">
        Rename or move to game…
      </button>
      {open && (
        <Modal title="Rundown details" onClose={() => setOpen(false)}>
          <form action={save} className="grid gap-3">
            <Field label="Name">
              <Input name="name" defaultValue={rundown.name} required maxLength={200} autoFocus />
            </Field>
            <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
              <Field label="Game or session (optional)">
                <Input name="game_name" defaultValue={rundown.game_name ?? ""} list={listId} placeholder="e.g. vs. Baylor" maxLength={120} className="w-full min-w-0" />
                <datalist id={listId}>
                  {games.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </Field>
              <Field label="Date">
                <Input name="show_date" type="date" defaultValue={rundown.show_date ?? ""} className="w-full min-w-0" />
              </Field>
            </div>
            <p className="text-xs text-faint">Rundowns with the same game and date are grouped together. Leave both blank for a single show.</p>
            {error && <p role="alert" className="rounded-md bg-live/10 px-3 py-2 text-sm text-live">{error}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className={buttonStyles.ghost} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

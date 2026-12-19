"use server";

// Single-row writes for the rundown editor. The client applies each change optimistically
// and rolls back if the result has an error. RLS decides who may write; these actions only
// whitelist fields and turn "0 rows updated" (no edit rights) into an error.
import { requireUser } from "@/lib/auth";
import { ROW_COLORS, type ColumnType, type Json, type RowColor } from "@/lib/database.types";
import type { ColumnPatch, ItemPatch, RundownPatch } from "@/components/editor/rundown-state";

export type ActionResult = { error?: string };

const NO_ACCESS = "You don't have permission to edit this rundown.";
const COLUMN_TYPES: ColumnType[] = ["text", "number", "time", "person", "dropdown"];

function pick<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function validItemExtras(row: { color?: unknown; hard_start?: unknown; title_row?: unknown; floated?: unknown; locked?: unknown; hidden?: unknown }) {
  for (const flag of [row.title_row, row.floated, row.locked, row.hidden]) if (flag !== undefined && typeof flag !== "boolean") return false;
  if (row.color != null && !(ROW_COLORS as readonly unknown[]).includes(row.color)) return false;
  if (row.hard_start != null && (typeof row.hard_start !== "string" || Number.isNaN(Date.parse(row.hard_start)))) return false;
  return true;
}

function validDuration(n: unknown) {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 7 * 24 * 3600;
}

function validTimestamp(v: unknown) {
  return v === null || (typeof v === "string" && !Number.isNaN(Date.parse(v)));
}

async function done(q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<ActionResult> {
  const { data, error } = await q;
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: NO_ACCESS };
  return {};
}

export async function updateRundown(id: string, input: RundownPatch): Promise<ActionResult> {
  const patch = pick(input, ["name", "scheduled_start", "target_end"] as const);
  if (patch.name !== undefined && !(patch.name = patch.name.trim())) return { error: "Name can't be empty." };
  if (!validTimestamp(patch.scheduled_start ?? null) || !validTimestamp(patch.target_end ?? null)) return { error: "Invalid time." };
  const { supabase } = await requireUser();
  return done(supabase.from("rundowns").update(patch).eq("id", id).select("id"));
}

export async function insertItem(
  rundownId: string,
  input: {
    id: string;
    position: string;
    kind: "item" | "header";
    title?: string;
    duration_seconds?: number;
    notes?: string;
    cells?: Json;
    color?: RowColor | null;
    hard_start?: string | null;
    title_row?: boolean;
    floated?: boolean;
    locked?: boolean;
    hidden?: boolean;
  },
): Promise<ActionResult> {
  const row = pick(input, ["id", "position", "kind", "title", "duration_seconds", "notes", "cells", "color", "hard_start", "title_row", "floated", "locked", "hidden"] as const);
  if (!validItemExtras(row)) return { error: "Invalid row color or start time." };
  if (row.duration_seconds !== undefined && !validDuration(row.duration_seconds)) return { error: "Invalid duration." };
  const { supabase, userId } = await requireUser();
  return done(supabase.from("rundown_items").insert({ ...row, rundown_id: rundownId, updated_by: userId }).select("id"));
}

export async function updateItem(id: string, input: ItemPatch): Promise<ActionResult> {
  const patch = pick(input, ["position", "kind", "title", "duration_seconds", "notes", "color", "hard_start", "title_row", "floated", "locked", "hidden"] as const);
  if (!validItemExtras(patch)) return { error: "Invalid row color or start time." };
  if (patch.duration_seconds !== undefined && !validDuration(patch.duration_seconds)) return { error: "Invalid duration." };
  const { supabase, userId } = await requireUser();
  return done(supabase.from("rundown_items").update({ ...patch, updated_by: userId }).eq("id", id).select("id"));
}

export async function setCell(itemId: string, columnId: string, value: Json | null): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("set_item_cell", { item_id: itemId, column_id: columnId, cell_value: value });
  if (error) return { error: error.message };
  return data ? {} : { error: NO_ACCESS };
}

export async function deleteItem(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  return done(supabase.from("rundown_items").delete().eq("id", id).select("id"));
}

export async function insertColumn(
  rundownId: string,
  input: { id: string; name: string; type: ColumnType; position: string; options?: Json; hidden?: boolean; width?: number },
): Promise<ActionResult> {
  // options/hidden/width let "undo delete" restore a column exactly. Cell values keyed by a
  // deleted column's id stay in items.cells, so restoring the same id brings them back.
  const row = pick(input, ["id", "name", "type", "position", "options", "hidden", "width"] as const);
  row.name = row.name.trim();
  if (!row.name || row.name.length > 80) return { error: "Column names need 1 to 80 characters." };
  if (!COLUMN_TYPES.includes(row.type)) return { error: "Unknown column type." };
  const { supabase } = await requireUser();
  return done(supabase.from("rundown_columns").insert({ ...row, rundown_id: rundownId }).select("id"));
}

export async function updateColumn(id: string, input: ColumnPatch): Promise<ActionResult> {
  const patch = pick(input, ["name", "type", "options", "width", "position", "hidden"] as const);
  if (patch.name !== undefined) {
    patch.name = patch.name.trim();
    if (!patch.name || patch.name.length > 80) return { error: "Column names need 1 to 80 characters." };
  }
  if (patch.type !== undefined && !COLUMN_TYPES.includes(patch.type)) return { error: "Unknown column type." };
  if (patch.options !== undefined && !(Array.isArray(patch.options) && patch.options.every((o) => typeof o === "string")))
    return { error: "Dropdown options must be a list of text." };
  const { supabase } = await requireUser();
  return done(supabase.from("rundown_columns").update(patch).eq("id", id).select("id"));
}

export async function deleteColumn(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  return done(supabase.from("rundown_columns").delete().eq("id", id).select("id"));
}

"use server";

// Single-row writes for the rundown editor. The client applies each change optimistically
// and rolls back if the result has an error. RLS decides who may write; these actions only
// whitelist fields and turn "0 rows updated" (no edit rights) into an error.
import { requireUser } from "@/lib/auth";
import { ROW_COLORS, type ColumnType, type Json, type RowColor, type RundownArchiveEntry, type RundownHistoryEntry, type RundownSettings } from "@/lib/database.types";
import type { ColumnPatch, ItemPatch, RundownPatch } from "@/components/editor/rundown-state";

export type ActionResult = { error?: string };

const NO_ACCESS = "You don't have permission to edit this rundown.";
const COLUMN_TYPES: ColumnType[] = ["text", "number", "time", "person", "dropdown", "timestamp", "over_under"];

function pick<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function validItemExtras(row: { color?: unknown; hard_start?: unknown; title_row?: unknown; floated?: unknown; locked?: unknown; hidden?: unknown; hide_time?: unknown; target_seconds?: unknown }) {
  for (const flag of [row.title_row, row.floated, row.locked, row.hidden, row.hide_time]) if (flag !== undefined && typeof flag !== "boolean") return false;
  if (row.target_seconds != null && !validDuration(row.target_seconds)) return false;
  if (row.color != null && !(ROW_COLORS as readonly unknown[]).includes(row.color)) return false;
  if (row.hard_start != null && (typeof row.hard_start !== "string" || Number.isNaN(Date.parse(row.hard_start)))) return false;
  return true;
}

const CELL_KEY = /^(title|notes|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** cell_styles: { key: { fill?: RowColor, align?: left|center|right } }. */
function validCellStyles(v: unknown) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > 100) return false;
  for (const [k, style] of entries) {
    if (!CELL_KEY.test(k) || !style || typeof style !== "object" || Array.isArray(style)) return false;
    for (const [prop, val] of Object.entries(style as Record<string, unknown>)) {
      if (prop === "fill" && (ROW_COLORS as readonly unknown[]).includes(val)) continue;
      if (prop === "align" && ["left", "center", "right"].includes(val as string)) continue;
      return false;
    }
  }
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

const SETTING_FLAGS = ["showPlanned", "showOverUnder", "showTimeOfDay", "rowNumbers"] as const;

function cleanSettings(input: unknown): RundownSettings | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const s = input as Record<string, unknown>;
  const out: RundownSettings = {};
  for (const k of SETTING_FLAGS) {
    if (s[k] === undefined) continue;
    if (typeof s[k] !== "boolean") return null;
    out[k] = s[k] as boolean;
  }
  if (s.startNumber !== undefined) {
    if (typeof s.startNumber !== "number" || !Number.isInteger(s.startNumber) || s.startNumber < 0 || s.startNumber > 9999) return null;
    out.startNumber = s.startNumber;
  }
  return out;
}

export async function updateRundown(id: string, input: RundownPatch): Promise<ActionResult> {
  const patch = pick(input, ["name", "scheduled_start", "target_end", "settings", "is_template"] as const);
  if (patch.is_template !== undefined && typeof patch.is_template !== "boolean") return { error: "Invalid template flag." };
  if (patch.settings !== undefined) {
    const settings = cleanSettings(patch.settings);
    if (!settings) return { error: "Invalid settings." };
    patch.settings = settings as Json;
  }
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
    target_seconds?: number | null;
    hide_time?: boolean;
    cell_styles?: Json;
  },
): Promise<ActionResult> {
  const row = pick(input, ["id", "position", "kind", "title", "duration_seconds", "notes", "cells", "color", "hard_start", "title_row", "floated", "locked", "hidden", "target_seconds", "hide_time", "cell_styles"] as const);
  if (!validItemExtras(row)) return { error: "Invalid row color or start time." };
  if (!validCellStyles(row.cell_styles)) return { error: "Invalid cell style." };
  if (row.duration_seconds !== undefined && !validDuration(row.duration_seconds)) return { error: "Invalid duration." };
  const { supabase, userId } = await requireUser();
  return done(supabase.from("rundown_items").insert({ ...row, rundown_id: rundownId, updated_by: userId }).select("id"));
}

export async function updateItem(id: string, input: ItemPatch): Promise<ActionResult> {
  const patch = pick(input, ["position", "kind", "title", "duration_seconds", "notes", "color", "hard_start", "title_row", "floated", "locked", "hidden", "target_seconds", "hide_time", "cell_styles"] as const);
  if (!validItemExtras(patch)) return { error: "Invalid row color or start time." };
  if (!validCellStyles(patch.cell_styles)) return { error: "Invalid cell style." };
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

// --- Archive -----------------------------------------------------------------------------------

export async function archiveItems(rundownId: string, ids: string[], label: string): Promise<ActionResult & { entryId?: string }> {
  if (ids.length === 0) return { error: "Nothing to archive." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("archive_items", { rid: rundownId, item_ids: ids, entry_label: label.slice(0, 200) });
  if (error) return { error: error.message };
  return { entryId: data as string };
}

export async function archiveColumn(id: string): Promise<ActionResult & { entryId?: string }> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("archive_column", { cid: id });
  if (error) return { error: error.message };
  return { entryId: data as string };
}

/** Restores an archived entry and returns its rows (items) or column. */
export async function restoreArchive(entryId: string): Promise<ActionResult & { payload?: Json }> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("restore_archive", { aid: entryId });
  if (error) return { error: error.message };
  return { payload: data as Json };
}

export async function listArchive(rundownId: string): Promise<ActionResult & { entries?: RundownArchiveEntry[] }> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("rundown_archive")
    .select("id, rundown_id, kind, payload, label, archived_by, archived_at")
    .eq("rundown_id", rundownId)
    .order("archived_at", { ascending: false })
    .limit(200);
  if (error) return { error: error.message };
  return { entries: (data ?? []) as RundownArchiveEntry[] };
}

/** Permanently deletes an archived entry. */
export async function deleteArchive(entryId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  return done(supabase.from("rundown_archive").delete().eq("id", entryId).select("id"));
}

// --- Private notes -----------------------------------------------------------------------------

export async function setPrivateNote(itemId: string, body: string): Promise<ActionResult> {
  if (body.length > 20000) return { error: "That note is too long." };
  const { supabase, userId } = await requireUser();
  if (!body.trim()) {
    const { error } = await supabase.from("item_private_notes").delete().eq("item_id", itemId).eq("user_id", userId);
    return error ? { error: error.message } : {};
  }
  return done(supabase.from("item_private_notes").upsert({ item_id: itemId, user_id: userId, body }).select("item_id"));
}

/** Bulk insert rows (and any new text columns) from a CSV import, in one request each. */
export async function importRows(
  rundownId: string,
  input: {
    columns: { id: string; name: string; position: string }[];
    items: { id: string; position: string; kind: "item" | "header"; title: string; duration_seconds: number; notes: string; cells: Json }[];
  },
): Promise<ActionResult> {
  if (input.items.length === 0) return { error: "The file has no rows to import." };
  if (input.items.length > 2000 || input.columns.length > 50) return { error: "That file is too large. Import up to 2,000 rows and 50 columns." };
  for (const c of input.columns) if (!c.name.trim() || c.name.trim().length > 80) return { error: "Column names need 1 to 80 characters." };
  for (const i of input.items) if (!validDuration(i.duration_seconds) || (i.kind !== "item" && i.kind !== "header")) return { error: "A row has an invalid duration." };
  const { supabase, userId } = await requireUser();
  if (input.columns.length) {
    const res = await done(
      supabase
        .from("rundown_columns")
        .insert(input.columns.map((c) => ({ id: c.id, name: c.name.trim(), position: c.position, type: "text" as ColumnType, rundown_id: rundownId })))
        .select("id"),
    );
    if (res.error) return res;
  }
  return done(
    supabase
      .from("rundown_items")
      .insert(input.items.map((i) => ({ ...i, title: i.title.slice(0, 500), notes: i.notes.slice(0, 20000), rundown_id: rundownId, updated_by: userId })))
      .select("id"),
  );
}

/** Clear every logged actual duration on the rundown, before a new run. */
export async function clearActuals(rundownId: string): Promise<ActionResult & { cleared?: number }> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("clear_actuals", { rid: rundownId });
  if (error) return { error: error.message };
  return { cleared: data ?? 0 };
}

export type HistoryEntry = RundownHistoryEntry & { actorName: string | null };

/** The latest edits, newest first. Pass the last id you have to load older ones. */
export async function listHistory(rundownId: string, beforeId?: number): Promise<ActionResult & { entries?: HistoryEntry[] }> {
  const { supabase } = await requireUser();
  let q = supabase.from("rundown_history").select("id, rundown_id, entity, entity_id, action, label, kind, changes, actor, at").eq("rundown_id", rundownId);
  if (beforeId) q = q.lt("id", beforeId);
  const { data, error } = await q.order("id", { ascending: false }).limit(50);
  if (error) return { error: error.message };
  const ids = [...new Set((data ?? []).map((e) => e.actor).filter((a): a is string => !!a))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: people } = await supabase.from("profiles").select("id, display_name, email").in("id", ids);
    for (const p of people ?? []) names.set(p.id, p.display_name || p.email || "Someone");
  }
  return { entries: (data ?? []).map((e) => ({ ...e, actorName: e.actor ? (names.get(e.actor) ?? null) : null })) };
}

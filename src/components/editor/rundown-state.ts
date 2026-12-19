// Editor state as a pure reducer. Local edits dispatch these actions optimistically, and the
// real-time layer can dispatch the same actions for remote changes (upsert/delete by id).
import type { Json, Rundown, RundownColumn, RundownItem } from "@/lib/database.types";
import { byPosition, positionBetween } from "@/lib/ordering";

export type EditorRundown = Pick<Rundown, "id" | "name" | "scheduled_start" | "target_end" | "status"> & Partial<Pick<Rundown, "settings" | "is_template">>;
export type EditorColumn = Pick<RundownColumn, "id" | "name" | "type" | "options" | "width" | "position" | "hidden">;
export type EditorItem = Pick<RundownItem, "id" | "position" | "kind" | "title" | "duration_seconds" | "notes" | "cells"> &
  Partial<Pick<RundownItem, "color" | "hard_start" | "title_row" | "floated" | "locked" | "hidden" | "target_seconds" | "hide_time" | "actual_seconds" | "actual_started_at" | "cell_styles">>;

export type EditorState = {
  rundown: EditorRundown;
  /** Always sorted by position. */
  columns: EditorColumn[];
  /** Always sorted by position. */
  items: EditorItem[];
};

export type ItemPatch = Partial<Pick<EditorItem, "position" | "kind" | "title" | "duration_seconds" | "notes" | "color" | "hard_start" | "title_row" | "floated" | "locked" | "hidden" | "target_seconds" | "hide_time" | "cell_styles">>;
export type ColumnPatch = Partial<Pick<EditorColumn, "name" | "type" | "options" | "width" | "position" | "hidden">>;
export type RundownPatch = Partial<Pick<EditorRundown, "name" | "scheduled_start" | "target_end" | "settings" | "is_template">>;

export type EditorAction =
  | { type: "rundown/patch"; patch: RundownPatch }
  | { type: "item/upsert"; item: EditorItem }
  | { type: "item/patch"; id: string; patch: ItemPatch }
  | { type: "item/cell"; id: string; columnId: string; value: Json | null }
  | { type: "item/delete"; id: string }
  | { type: "column/upsert"; column: EditorColumn }
  | { type: "column/patch"; id: string; patch: ColumnPatch }
  | { type: "column/delete"; id: string }
  | { type: "reset"; state: EditorState };

function upsert<T extends { id: string; position: string }>(list: T[], row: T): T[] {
  const without = list.filter((r) => r.id !== row.id);
  return [...without, row].sort(byPosition);
}

function patch<T extends { id: string; position: string }>(list: T[], id: string, p: Partial<T>): T[] {
  const next = list.map((r) => (r.id === id ? { ...r, ...p } : r));
  return "position" in p ? next.sort(byPosition) : next;
}

export function cellsOf(item: Pick<EditorItem, "cells">): Record<string, Json> {
  const c = item.cells;
  return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, Json>) : {};
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "rundown/patch":
      return { ...state, rundown: { ...state.rundown, ...action.patch } };
    case "item/upsert":
      return { ...state, items: upsert(state.items, action.item) };
    case "item/patch":
      return { ...state, items: patch<EditorItem>(state.items, action.id, action.patch) };
    case "item/cell":
      return {
        ...state,
        items: state.items.map((i) => {
          if (i.id !== action.id) return i;
          const cells = { ...cellsOf(i) };
          if (action.value == null || action.value === "") delete cells[action.columnId];
          else cells[action.columnId] = action.value;
          return { ...i, cells };
        }),
      };
    case "item/delete":
      return { ...state, items: state.items.filter((i) => i.id !== action.id) };
    case "column/upsert":
      return { ...state, columns: upsert(state.columns, action.column) };
    case "column/patch":
      return { ...state, columns: patch<EditorColumn>(state.columns, action.id, action.patch) };
    case "column/delete":
      return { ...state, columns: state.columns.filter((c) => c.id !== action.id) };
    case "reset":
      return { ...action.state, columns: [...action.state.columns].sort(byPosition), items: [...action.state.items].sort(byPosition) };
  }
}

/**
 * New position for moving the row at `from` so it lands at index `to` (indexes into the
 * sorted list, as dnd-kit reports them). Returns null when nothing moves.
 */
export function positionForMove(list: { position: string }[], from: number, to: number): string | null {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return null;
  const rest = list.filter((_, i) => i !== from);
  const before = rest[to - 1]?.position ?? null;
  const after = rest[to]?.position ?? null;
  return positionBetween(before, after);
}

/** Position for a new row inserted right after index `index` (-1 = at the start). */
export function positionAfterIndex(list: { position: string }[], index: number): string {
  return positionBetween(list[index]?.position ?? null, list[index + 1]?.position ?? null);
}

/** Dropdown choices stored in a column's `options`. */
export function dropdownOptions(column: Pick<EditorColumn, "options">): string[] {
  return Array.isArray(column.options) ? column.options.filter((o): o is string => typeof o === "string") : [];
}

"use client";

// The rundown editor: a spreadsheet-style grid with drag-to-reorder rows, custom columns,
// durations, planned (and, when live, projected) start times, total runtime and over/under.
// Every change is applied locally first, saved as a single-row write, and rolled back on error.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import * as actions from "@/app/r/[rundownId]/actions";
import type { ActionResult } from "@/app/r/[rundownId]/actions";
import { LiveNav } from "@/components/live/LiveNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { buttonStyles } from "@/components/ui";
import type { CellStyle, CellStyles, ColumnType, Json, RowColor, RundownArchiveEntry, RundownSettings } from "@/lib/database.types";
import { positionBetween, positionsAfter } from "@/lib/ordering";
import { parseCsv, planImport } from "@/lib/csv";
import {
  computeTimings,
  formatClock,
  formatDuration,
  liveOverUnderSeconds,
  parseDuration,
  plannedEnd,
  plannedOverUnderSeconds,
  segmentDurations,
  totalDurationSeconds,
  withGroupFlags,
  utcToZonedInput,
  zonedInputToUtc,
  type ItemTiming,
  type LiveState,
} from "@/lib/timing";
import { TEXT_COLOR_HEX } from "@/components/RichText";
import { TEXT_COLORS, normalizeUrl, plainText, type Format, type TextColor } from "@/lib/rich-text";
import { activeRichCell, focusCell, formatTextarea } from "./cells";
import { ColumnManager } from "./column-manager";
import { CommandPalette, type Command } from "./command-palette";
import { exportCsv, exportWord, type ExportInput } from "./export";
import { verticalOnly } from "./dnd";
import { CardGap, ContextMenu, GapRow, Popover, ROW_COLORS, Row, RowActionsMenu, type RowActions } from "./editor-row";
import {
  cellsOf,
  editorReducer,
  positionAfterIndex,
  positionForMove,
  type ColumnPatch,
  type EditorAction,
  type EditorColumn,
  type EditorItem,
  type EditorState,
  type ItemPatch,
} from "./rundown-state";

type Props = {
  initial: EditorState;
  /** Live state when the show is running; null otherwise. */
  live: LiveState | null;
  projectHref: string;
  projectName: string;
  /** Rundowns in the same event, for the switcher. */
  siblings: { id: string; name: string }[];
  timeZone: string;
  editable: boolean;
  /** This person's private notes by row id. */
  privateNotes: Record<string, string>;
};

type Undo = { label: string; run: () => void };
type PersonalView = { hiddenColumns: string[]; hideHiddenRows: boolean; hidePrivate?: boolean };

const VIEW_LINKS = [
  ["follow", "Follow", "Read-only rundown that tracks the live cue"],
  ["timer", "Speaker timer", "Big countdown for talent"],
  ["display", "Display", "Now and next for confidence monitors"],
  ["prompter", "Prompter", "Scrolling script that follows the live cue"],
  ["print", "Print / PDF", "Paper copy of the rundown"],
] as const;

const COLUMN_ICONS: Partial<Record<ColumnType, string>> = { text: "≡", number: "#", dropdown: "▾", time: "◷", person: "@", timestamp: "◉", over_under: "±" };

/** Current time, ticking every second while `active`. 0 until mounted (avoids hydration drift). */
function useNow(active: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active]);
  return now;
}

/** A per-browser value in localStorage, read after mount so server and client render the same first. */
function useStored<T>(key: string, fallback: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setValue({ ...fallback, ...JSON.parse(raw) });
    } catch {
      // Ignore unreadable saved views.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Private mode or full storage: keep it for this visit only.
      }
    },
    [key],
  );
  return [value, set];
}

function signed(seconds: number) {
  return seconds > 0 ? `+${formatDuration(seconds)}` : formatDuration(seconds);
}

function overUnderClass(seconds: number) {
  return seconds > 0 ? "text-live" : seconds < 0 ? "text-ok" : "text-fg";
}

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function RundownEditor({ initial, live, projectHref, projectName, siblings, timeZone, editable, privateNotes }: Props) {
  const router = useRouter();
  const [state, dispatch] = useReducer(editorReducer, initial, (s) => editorReducer(s, { type: "reset", state: s }));
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  // Selection: one or more rows. The last one picked is the "primary" row for single-row actions.
  const [selection, setSelection] = useState<string[]>([]);
  const selectedId = selection.at(-1) ?? null;
  const setSelectedId = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
  const anchorId = useRef<string | null>(null);
  const [notes, setNotes] = useState(privateNotes);
  const [clip, setClip] = useState<EditorItem | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  // Bumped whenever the archive changes, so the Archived list reloads when opened.
  const [archiveVersion, setArchiveVersion] = useState(0);
  // Right-click menu position and the row it opened on.
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Cell to focus once a newly inserted row has rendered.
  const pendingFocus = useRef<{ row: number; col: string } | null>(null);
  const now = useNow(live != null);

  const { rundown, items, columns } = state;
  const [view, setView] = useStored<PersonalView>(`coflow:view:${rundown.id}`, { hiddenColumns: [], hideHiddenRows: false });
  const [collapsedList, setCollapsedList] = useStored<string[]>(`coflow:collapsed:${rundown.id}`, []);
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList]);
  const [outlineOpen, setOutlineOpen] = useStored<boolean>("coflow:outline", true);

  const visibleColumns = columns.filter((c) => !c.hidden && !view.hiddenColumns.includes(c.id));
  const start = rundown.scheduled_start ? Date.parse(rundown.scheduled_start) : null;
  const target = rundown.target_end ? Date.parse(rundown.target_end) : null;
  const liveNow = live && now > 0 ? live : null;

  const settings = (rundown.settings && typeof rundown.settings === "object" && !Array.isArray(rundown.settings) ? rundown.settings : {}) as RundownSettings;
  // Rows inherit float/hide from their segment for timing.
  const timed = useMemo(() => withGroupFlags(items), [items]);
  const timings = useMemo(() => computeTimings(timed, start, liveNow, now), [timed, start, liveNow, now]);
  const segments = useMemo(() => segmentDurations(timed), [timed]);
  const numbers = useMemo(() => rowNumbers(items, settings.startNumber ?? 1), [items, settings.startNumber]);
  const total = totalDurationSeconds(timed);
  const end = plannedEnd(timed, start);
  const overUnder = plannedOverUnderSeconds(timed, start, target);
  const liveOverUnder = liveNow ? liveOverUnderSeconds(timed, liveNow, now) : null;
  const selectionSet = useMemo(() => new Set(selection), [selection]);

  // Rows to draw: skip rows under a collapsed segment, and hidden rows if the person chose to.
  // While searching, show matching rows (and the segments they sit in) even inside collapsed segments.
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const out: number[] = [];
    if (q) {
      let header: number | null = null;
      items.forEach((item, index) => {
        if (item.kind === "header") header = index;
        if (item.hidden && view.hideHiddenRows) return;
        if (!rowText(item).includes(q)) return;
        if (item.kind === "item" && header != null && !out.includes(header)) out.push(header);
        out.push(index);
      });
      return out;
    }
    let inCollapsed = false;
    items.forEach((item, index) => {
      if (item.kind === "header") inCollapsed = collapsed.has(item.id) && !item.title_row;
      else if (inCollapsed) return;
      if (item.hidden && view.hideHiddenRows) return;
      out.push(index);
    });
    return out;
  }, [items, collapsed, view.hideHiddenRows, q]);
  // Per row: its segment's color, the longest item there (for the length bars) and, on segments, how many rows sit inside.
  const groups = useMemo(() => {
    const color: string[] = [];
    const share: (number | null)[] = [];
    const children = new Map<string, string[]>();
    let start = 0;
    const flush = (endExclusive: number) => {
      const head = items[start];
      const seg = head?.kind === "header" && !head.title_row ? head : null;
      const hex = seg?.color ? ROW_COLORS[seg.color].hex : "var(--faint)";
      let max = 0;
      for (let i = start; i < endExclusive; i++) if (items[i]!.kind === "item" && !items[i]!.floated) max = Math.max(max, items[i]!.duration_seconds);
      for (let i = start; i < endExclusive; i++) {
        const it = items[i]!;
        color[i] = hex;
        share[i] = it.kind === "item" && !it.floated && max > 0 ? it.duration_seconds / max : null;
      }
      if (seg) children.set(seg.id, items.slice(start + 1, endExclusive).map((x) => x.id));
    };
    items.forEach((item, i) => {
      if (item.kind === "header" && i > start) {
        flush(i);
        start = i;
      } else if (item.kind === "header") start = i;
      if (item.kind === "header" && item.title_row) {
        flush(i + 1);
        start = i + 1;
      }
    });
    flush(items.length);
    return { color, share, children };
  }, [items]);
  const segmentIds = useMemo(() => items.filter((i) => i.kind === "header" && !i.title_row).map((i) => i.id), [items]);
  const allCollapsed = segmentIds.length > 0 && segmentIds.every((id) => collapsed.has(id));

  const matchCount = q ? shown.filter((i) => rowText(items[i]!).includes(q)).length : 0;

  const selectedIndex = selectedId ? items.findIndex((i) => i.id === selectedId) : -1;
  const selected = selectedIndex >= 0 ? items[selectedIndex]! : null;
  /** Selected rows in rundown order. */
  const selectedItems = useMemo(() => items.filter((i) => selectionSet.has(i.id)), [items, selectionSet]);

  function selectRow(id: string, mods?: { shift: boolean; toggle: boolean }) {
    if (mods?.shift && anchorId.current) {
      const order = shown.map((i) => items[i]!.id);
      const a = order.indexOf(anchorId.current);
      const b = order.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const range = order.slice(lo, hi + 1).filter((x) => x !== id);
        setSelection([...range, id]);
        return;
      }
    }
    anchorId.current = id;
    if (mods?.toggle) setSelection((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));
    else setSelectedId(id);
  }

  useEffect(() => {
    const target = pendingFocus.current;
    if (target && focusCell(target.row, target.col)) pendingFocus.current = null;
  }, [items]);

  /** Apply locally, save, and roll back with a message if the save fails. */
  const commit = useCallback(async (optimistic: EditorAction, rollback: EditorAction, save: () => Promise<ActionResult>) => {
    dispatch(optimistic);
    setError(null);
    const res = await save().catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't save. Check your connection." }));
    if (res.error) {
      dispatch(rollback);
      setError(res.error);
    }
  }, []);

  function markFresh(id: string) {
    setFresh((s) => new Set(s).add(id));
    setTimeout(() => setFresh((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    }), 700);
  }

  // --- Rundown -------------------------------------------------------------------------
  function patchRundownTime(field: "scheduled_start" | "target_end", local: string) {
    const ms = local ? zonedInputToUtc(local, timeZone) : null;
    if (local && ms == null) return;
    const next = ms == null ? null : new Date(ms).toISOString();
    if (next === rundown[field]) return;
    commit(
      { type: "rundown/patch", patch: { [field]: next } },
      { type: "rundown/patch", patch: { [field]: rundown[field] } },
      () => actions.updateRundown(rundown.id, { [field]: next }),
    );
  }

  // --- Items ---------------------------------------------------------------------------
  function patchItem(item: EditorItem, patch: ItemPatch) {
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, item[k as keyof ItemPatch] ?? null])) as ItemPatch;
    commit({ type: "item/patch", id: item.id, patch }, { type: "item/patch", id: item.id, patch: before }, () => actions.updateItem(item.id, patch));
  }

  function openContextMenu(id: string, x: number, y: number) {
    // Right-clicking outside the selection selects just that row, like a file manager.
    if (!selectionSet.has(id)) setSelection([id]);
    anchorId.current = id;
    setContextMenu({ id, x, y });
  }

  /** Find & replace across titles, notes and text columns (case-insensitive). Returns how many were replaced. */
  function replaceAll(find: string, replacement: string): number {
    if (!find) return 0;
    const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    const textCols = new Set(columns.filter((c) => c.type === "text" || c.type === "person").map((c) => c.id));
    const undoes: (() => void)[] = [];
    let count = 0;
    const swap = (v: string) =>
      v.replace(re, () => {
        count += 1;
        return replacement;
      });
    for (const item of items) {
      if (item.locked) continue;
      const patch: ItemPatch = {};
      const before: ItemPatch = {};
      for (const f of ["title", "notes"] as const) {
        const v = item[f] ?? "";
        const n = swap(v);
        if (n !== v) {
          patch[f] = n;
          before[f] = v;
        }
      }
      if (Object.keys(patch).length) {
        patchItem(item, patch);
        undoes.push(() => patchItem({ ...item, ...patch }, before));
      }
      const cells = cellsOf(item);
      for (const [cid, v] of Object.entries(cells)) {
        if (!textCols.has(cid) || typeof v !== "string") continue;
        const n = swap(v);
        if (n === v) continue;
        setCell(item, cid, n);
        undoes.push(() => setCell({ ...item, cells: { ...cells, [cid]: n } }, cid, v));
      }
    }
    if (count) setUndo({ label: `Replaced ${count} ${count === 1 ? "match" : "matches"}.`, run: () => undoes.forEach((u) => u()) });
    return count;
  }

  function stylesOf(item: EditorItem): CellStyles {
    const c = item.cell_styles;
    return c && typeof c === "object" && !Array.isArray(c) ? (c as CellStyles) : {};
  }

  function styleOf(cell: { row: number; col: string }): CellStyle | undefined {
    const item = items[cell.row];
    return item ? stylesOf(item)[cell.col] : undefined;
  }

  /** Merge a fill/align change into one cell's style. An undefined value removes that property. */
  function setCellStyle(cell: { row: number; col: string }, patch: CellStyle | null) {
    const item = items[cell.row];
    if (!item || item.locked) return;
    const all = { ...stylesOf(item) };
    const merged: CellStyle = patch === null ? {} : { ...all[cell.col], ...patch };
    for (const k of Object.keys(merged) as (keyof CellStyle)[]) if (merged[k] === undefined) delete merged[k];
    if (Object.keys(merged).length) all[cell.col] = merged;
    else delete all[cell.col];
    patchItem(item, { cell_styles: all as Json });
  }

  function setCell(item: EditorItem, columnId: string, value: Json | null) {
    const before = cellsOf(item)[columnId] ?? null;
    commit({ type: "item/cell", id: item.id, columnId, value }, { type: "item/cell", id: item.id, columnId, value: before }, () =>
      actions.setCell(item.id, columnId, value),
    );
  }

  function addItem(afterIndex: number, fields: Partial<EditorItem> & Pick<EditorItem, "kind">, focus = true) {
    const item: EditorItem = {
      title: "",
      duration_seconds: 0,
      notes: "",
      cells: {},
      ...fields,
      id: crypto.randomUUID(),
      position: positionAfterIndex(items, afterIndex),
      locked: false,
    };
    commit({ type: "item/upsert", item }, { type: "item/delete", id: item.id }, () =>
      actions.insertItem(rundown.id, {
        id: item.id,
        position: item.position,
        kind: item.kind,
        title: item.title,
        duration_seconds: item.duration_seconds,
        notes: item.notes,
        cells: item.cells,
        color: item.color ?? null,
        hard_start: item.hard_start ?? null,
        title_row: item.title_row ?? false,
        floated: item.floated ?? false,
        hidden: item.hidden ?? false,
        target_seconds: item.target_seconds ?? null,
        hide_time: item.hide_time ?? false,
        cell_styles: item.cell_styles ?? {},
      }),
    );
    markFresh(item.id);
    setSelectedId(item.id);
    if (focus) pendingFocus.current = { row: afterIndex + 1, col: "title" };
    return item;
  }

  function insertItem(afterIndex: number, kind: "item" | "header", titleRow = false) {
    // A new segment under a collapsed one would vanish; open it first.
    addItem(afterIndex, { kind, title_row: titleRow });
  }

  function copyItem(item: EditorItem) {
    setClip(item);
    void navigator.clipboard?.writeText([item.title, formatDuration(item.duration_seconds), item.notes].filter(Boolean).join("\t")).catch(() => {});
  }

  /** Rows to archive for these: a segment takes the rows inside it along. Locked rows stay. */
  function withChildren(list: EditorItem[]): EditorItem[] {
    const ids = new Set<string>();
    for (const it of list) {
      ids.add(it.id);
      if (it.kind === "header" && !it.title_row) for (const c of groups.children.get(it.id) ?? []) ids.add(c);
    }
    return items.filter((i) => ids.has(i.id) && !i.locked);
  }

  /** Move rows to the archive. They can be restored from Archived or with Undo. */
  async function archiveRows(list: EditorItem[], verb = "Archived") {
    const rows = withChildren(list);
    if (rows.length === 0) return;
    const first = rows[0]!;
    const label = rows.length === 1 ? plainText(first.title) || (first.kind === "header" ? "Segment" : "Row") : `${plainText(first.title) || "Rows"} + ${rows.length - 1} more`;
    rows.forEach((r) => dispatch({ type: "item/delete", id: r.id }));
    setSelection((sel) => sel.filter((id) => !rows.some((r) => r.id === id)));
    setError(null);
    const res = await actions.archiveItems(rundown.id, rows.map((r) => r.id), label).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't save.", entryId: undefined }));
    if (res.error || !res.entryId) {
      rows.forEach((item) => dispatch({ type: "item/upsert", item }));
      setError(res.error ?? "Couldn't archive.");
      return;
    }
    const entryId = res.entryId;
    setArchiveVersion((v) => v + 1);
    setUndo({ label: `${verb} “${label}”.`, run: () => void restoreEntry(entryId) });
  }

  function deleteItem(item: EditorItem, verb = "Archived") {
    if (item.locked) return;
    void archiveRows([item], verb);
  }

  const loggedCount = items.filter((i) => i.actual_seconds != null).length;

  async function clearActuals() {
    setError(null);
    const before = items.filter((i) => i.actual_seconds != null || i.actual_started_at != null);
    before.forEach((i) => dispatch({ type: "item/upsert", item: { ...i, actual_seconds: null, actual_started_at: null } }));
    const res = await actions.clearActuals(rundown.id).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't clear." }));
    if (res.error) {
      before.forEach((item) => dispatch({ type: "item/upsert", item }));
      setError(res.error);
    }
  }

  function exportInput(): ExportInput {
    return { name: rundown.name, items, columns, numbers, starts: timings.map((t) => t.plannedStart), timeZone };
  }

  /** Append rows from a CSV file. Headers that match a column fill it; new headers become text columns. */
  async function importCsv(file: File) {
    setError(null);
    if (file.size > 2_000_000) return setError("That file is too large. Import a CSV under 2 MB.");
    const plan = planImport(parseCsv(await file.text()), parseDuration);
    if (plan.rows.length === 0) return setError("No rows found. The first line should be headers like Title, Duration, Notes.");
    const byName = new Map(columns.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const newNames = plan.extraColumns.filter((n) => !byName.has(n.toLowerCase()));
    const colPositions = positionsAfter(columns.at(-1)?.position ?? null, newNames.length);
    const newColumns = newNames.map((name, i) => ({ id: crypto.randomUUID(), name, position: colPositions[i]! }));
    for (const c of newColumns) byName.set(c.name.toLowerCase(), c.id);
    const positions = positionsAfter(items.at(-1)?.position ?? null, plan.rows.length);
    const rows = plan.rows.map((r, i) => ({
      id: crypto.randomUUID(),
      position: positions[i]!,
      kind: r.kind,
      title: r.title,
      duration_seconds: r.kind === "header" ? 0 : r.duration_seconds,
      notes: r.notes,
      cells: Object.fromEntries(Object.entries(r.cells).map(([name, v]) => [byName.get(name.toLowerCase())!, v])) as Json,
    }));
    const res = await actions.importRows(rundown.id, { columns: newColumns, items: rows }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't import." }));
    if (res.error) return setError(res.error);
    for (const c of newColumns) dispatch({ type: "column/upsert", column: { ...c, type: "text", options: null, width: 180, hidden: false } });
    for (const r of rows) {
      dispatch({ type: "item/upsert", item: r });
      markFresh(r.id);
    }
    setUndo({ label: `Imported ${rows.length} ${rows.length === 1 ? "row" : "rows"}.`, run: () => void archiveRows(rows, "Removed") });
  }

  /** Put an archived entry back into the rundown. */
  async function restoreEntry(entryId: string) {
    setError(null);
    const res = await actions.restoreArchive(entryId).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't restore.", payload: undefined }));
    if (res.error) return setError(res.error);
    const payload = res.payload;
    if (Array.isArray(payload)) {
      for (const row of payload as unknown as EditorItem[]) {
        dispatch({ type: "item/upsert", item: row });
        markFresh(row.id);
      }
    } else if (payload && typeof payload === "object") {
      dispatch({ type: "column/upsert", column: payload as unknown as EditorColumn });
    }
    setArchiveVersion((v) => v + 1);
  }

  /** Remove a segment band but keep its rows; they join the segment above. */
  function ungroup(header: EditorItem) {
    commit({ type: "item/delete", id: header.id }, { type: "item/upsert", item: header }, () => actions.deleteItem(header.id));
    setUndo({
      label: `Ungrouped “${plainText(header.title) || "segment"}”.`,
      run: () => commit({ type: "item/upsert", item: header }, { type: "item/delete", id: header.id }, () => actions.insertItem(rundown.id, header)),
    });
  }

  /**
   * Make the selected rows their own segment, where the first of them sits. Rows of the old
   * segment that came after the selection stay in the old segment, above the new band.
   */
  function createGroup(list: EditorItem[]) {
    const rows = list.filter((r) => r.kind === "item" && !r.locked);
    if (rows.length === 0) return;
    const ids = new Set(rows.map((r) => r.id));
    const firstIndex = items.findIndex((i) => ids.has(i.id));
    let blockEnd = firstIndex;
    while (blockEnd < items.length && items[blockEnd]!.kind !== "header") blockEnd++;
    const stay = items.slice(firstIndex, blockEnd).filter((i) => !ids.has(i.id));
    const lower = items[firstIndex - 1]?.position ?? null;
    const upper = items[blockEnd]?.position ?? null;
    // Fresh positions, in order, between the row above the selection and the next band.
    let cursor = lower;
    const next = () => (cursor = positionBetween(cursor, upper));
    for (const row of stay) patchItem(row, { position: next() });
    const header: EditorItem = { id: crypto.randomUUID(), position: next(), kind: "header", title: "New segment", duration_seconds: 0, notes: "", cells: {}, locked: false };
    commit({ type: "item/upsert", item: header }, { type: "item/delete", id: header.id }, () =>
      actions.insertItem(rundown.id, { id: header.id, position: header.position, kind: "header", title: header.title }),
    );
    markFresh(header.id);
    for (const row of items.filter((i) => ids.has(i.id))) patchItem(row, { position: next() });
    setSelectedId(header.id);
    // Let the new band render, then put the cursor in its name.
    setTimeout(() => document.querySelector<HTMLElement>(`[data-row="${header.id}"] [data-cell]`)?.focus(), 50);
  }

  function savePrivateNote(item: EditorItem, body: string) {
    const before = notes[item.id] ?? "";
    if (body === before) return;
    setNotes((n) => ({ ...n, [item.id]: body }));
    void actions.setPrivateNote(item.id, body).then((res) => {
      if (res.error) {
        setNotes((n) => ({ ...n, [item.id]: before }));
        setError(res.error);
      }
    });
  }

  function patchSettings(patch: Partial<RundownSettings>) {
    const next = { ...settings, ...patch } as Json;
    commit({ type: "rundown/patch", patch: { settings: next } }, { type: "rundown/patch", patch: { settings: rundown.settings ?? {} } }, () =>
      actions.updateRundown(rundown.id, { settings: next }),
    );
  }

  function moveItem(from: number, to: number) {
    const position = positionForMove(items, from, to);
    if (position) patchItem(items[from]!, { position });
  }

  function rowActions(item: EditorItem, index: number): RowActions {
    return {
      insert: (where, kind, titleRow) => insertItem(where === "above" ? index - 1 : index, kind, titleRow),
      duplicate: () => addItem(index, { ...item, hard_start: null }, false),
      copy: () => copyItem(item),
      cut: () => {
        copyItem(item);
        deleteItem(item, "Cut");
      },
      paste: clip ? () => addItem(index, { ...clip, hard_start: null }, false) : null,
      patch: (patch) => {
        if (patch.hard_start === "fix") {
          const planned = timings[index]?.plannedStart;
          if (planned == null) return;
          patch = { ...patch, hard_start: new Date(planned).toISOString() };
        }
        patchItem(item, patch);
      },
      remove: () => deleteItem(item),
      ungroup: item.kind === "header" && !item.title_row ? () => ungroup(item) : undefined,
    };
  }

  /** Actions for several selected rows at once. */
  const multi = {
    group: () => createGroup(selectedItems),
    archive: () => void archiveRows(selectedItems),
    duplicate: () => {
      const last = items.findIndex((i) => i.id === selectedItems.at(-1)?.id);
      let after = last;
      for (const it of selectedItems) addItem(after++, { ...it, hard_start: null, locked: false }, false);
    },
    patch: (patch: ItemPatch) => selectedItems.filter((i) => !i.locked || "locked" in patch).forEach((i) => patchItem(i, patch)),
  };

  // --- Keyboard: act on the selected row when nobody is typing in a cell -----------------
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  const onEditorKey = (e: KeyboardEvent) => {
    if (!isTyping(e.target) && e.key === "/" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      searchRef.current?.focus();
      return;
    }
    if (isTyping(e.target) || !selected) return;
    const mod = e.metaKey || e.ctrlKey;
    if (selection.length > 1) {
      if (e.key === "Escape") return setSelection([]);
      if (!editable) return;
      if (!mod && (e.key === "Backspace" || e.key === "Delete")) return (e.preventDefault(), multi.archive());
      if (mod && e.key.toLowerCase() === "g") return (e.preventDefault(), multi.group());
      if (mod && e.key.toLowerCase() === "d") return (e.preventDefault(), multi.duplicate());
      return;
    }
    if (mod && e.key.toLowerCase() === "g" && editable && selected.kind === "item") return (e.preventDefault(), createGroup([selected]));
    const shownPos = shown.indexOf(selectedIndex);
    const act = rowActions(selected, selectedIndex);
    const handled = () => e.preventDefault();
    if (e.key === "Escape") return setSelectedId(null);
    if (!mod && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const nextPos = shownPos + (e.key === "ArrowDown" ? 1 : -1);
      const next = shown[nextPos];
      if (next != null) {
        handled();
        setSelectedId(items[next]!.id);
        document.querySelector(`[data-row="${items[next]!.id}"]`)?.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (!mod && e.key === "Enter") {
      handled();
      focusCell(selectedIndex, "title");
      return;
    }
    if (!editable) {
      if (mod && e.key.toLowerCase() === "c") act.copy();
      return;
    }
    if (!mod && (e.key === "Backspace" || e.key === "Delete")) return (handled(), act.remove());
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (e.shiftKey && e.key === "ArrowUp") return (handled(), act.insert("above", "item"));
    if (e.shiftKey && e.key === "ArrowDown") return (handled(), act.insert("below", "item"));
    if (e.shiftKey && k === "l") return (handled(), act.patch({ locked: !selected.locked }));
    if (k === "c") return (handled(), act.copy());
    if (k === "x" && !selected.locked) return (handled(), act.cut());
    if (k === "v" && act.paste) return (handled(), act.paste());
    if (k === "d") return (handled(), act.duplicate());
  };
  useEffect(() => {
    keyHandler.current = onEditorKey;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // --- Columns -------------------------------------------------------------------------
  function addColumn(name: string, type: ColumnType) {
    const column: EditorColumn = {
      id: crypto.randomUUID(),
      name,
      type,
      options: [],
      width: 180,
      hidden: false,
      position: positionBetween(columns.at(-1)?.position ?? null, null),
    };
    commit({ type: "column/upsert", column }, { type: "column/delete", id: column.id }, () =>
      actions.insertColumn(rundown.id, { id: column.id, name, type, position: column.position }),
    );
  }

  function patchColumn(id: string, patch: ColumnPatch) {
    const column = columns.find((c) => c.id === id);
    if (!column) return;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, column[k as keyof ColumnPatch]])) as ColumnPatch;
    commit({ type: "column/patch", id, patch }, { type: "column/patch", id, patch: before }, () => actions.updateColumn(id, patch));
  }

  async function deleteColumn(column: EditorColumn) {
    dispatch({ type: "column/delete", id: column.id });
    setError(null);
    const res = await actions.archiveColumn(column.id).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't save.", entryId: undefined }));
    if (res.error || !res.entryId) {
      dispatch({ type: "column/upsert", column });
      return setError(res.error ?? "Couldn't archive the column.");
    }
    const entryId = res.entryId;
    setArchiveVersion((v) => v + 1);
    setUndo({ label: `Archived column “${column.name}”.`, run: () => void restoreEntry(entryId) });
  }

  function moveColumn(from: number, to: number) {
    const position = positionForMove(columns, from, to);
    if (position) patchColumn(columns[from]!.id, { position });
  }

  // --- Drag and drop -------------------------------------------------------------------
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    moveItem(
      items.findIndex((i) => i.id === active.id),
      items.findIndex((i) => i.id === over.id),
    );
  }

  function toggleCollapse(id: string) {
    if (collapsed.has(id)) {
      setCollapsedList(collapsedList.filter((x) => x !== id));
      (groups.children.get(id) ?? []).forEach(markFresh);
    } else setCollapsedList([...collapsedList, id]);
  }

  function setAllCollapsed(close: boolean) {
    setCollapsedList(close ? segmentIds : []);
  }

  /** Scroll a segment into view from the outline, opening it if it was collapsed. */
  function jumpTo(id: string) {
    if (collapsed.has(id)) toggleCollapse(id);
    setSelectedId(id);
    requestAnimationFrame(() => document.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  // ⌘K palette: rows to jump to, then actions. Rebuilt each render; it's a few hundred entries at most.
  const commands: Command[] = [
    ...items.map((item, i) => ({
      id: `row-${item.id}`,
      label: `${numbers[i] ? `${numbers[i]}  ` : ""}${plainText(item.title) || (item.kind === "header" ? "Untitled segment" : "Untitled row")}`,
      group: "Jump to",
      hint: item.kind === "header" ? "Segment" : formatDuration(item.duration_seconds ?? 0),
      keywords: plainText(item.notes ?? ""),
      run: () => jumpTo(item.id),
    })),
    ...(editable
      ? [
          { id: "add-item", label: "Add item", group: "Actions", hint: "at the end", run: () => insertItem(items.length - 1, "item") },
          { id: "add-segment", label: "Add segment", group: "Actions", hint: "at the end", run: () => insertItem(items.length - 1, "header") },
          { id: "columns", label: "Edit columns", group: "Actions", keywords: "add column", run: () => setShowColumns(true) },
        ]
      : []),
    ...(segmentIds.length ? [{ id: "collapse", label: "Collapse all segments", group: "Actions", run: () => setAllCollapsed(true) }, { id: "expand", label: "Expand all segments", group: "Actions", run: () => setAllCollapsed(false) }] : []),
    { id: "outline", label: outlineOpen ? "Hide outline" : "Show outline", group: "Actions", run: () => setOutlineOpen(!outlineOpen) },
    { id: "search", label: "Search rows", group: "Actions", hint: "/", run: () => searchRef.current?.focus() },
    { id: "export-csv", label: "Export CSV", group: "Export", keywords: "excel sheets download", run: () => exportCsv(exportInput()) },
    { id: "export-word", label: "Export Word", group: "Export", keywords: "doc download", run: () => exportWord(exportInput()) },
    { id: "export-pdf", label: "Export PDF", group: "Export", keywords: "print", run: () => window.open(`/r/${rundown.id}/print`, "_blank", "noopener") },
    ...VIEW_LINKS.map(([path, label, hint]) => ({ id: `view-${path}`, label: `Open ${label}`, group: "Views", keywords: hint, run: () => window.open(`/r/${rundown.id}/${path}`, "_blank", "noopener") })),
    { id: "view-call", label: "Call the show", group: "Views", run: () => router.push(`/r/${rundown.id}/call`) },
    ...(editable ? [{ id: "view-share", label: "Share with a guest link", group: "Views", run: () => router.push(`/r/${rundown.id}/share`) }] : []),
  ];

  const showPrivate = !view.hidePrivate;
  const colSpan = visibleColumns.length + 6 + (showPrivate ? 1 : 0);

  const headerCell = "bg-surface px-2 pt-2 pb-2.5 text-left text-xs font-medium whitespace-nowrap text-muted";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface">
      <CommandPalette commands={commands} />
      {contextMenu &&
        (() => {
          const index = items.findIndex((i) => i.id === contextMenu.id);
          const item = items[index];
          if (!item) return null;
          const many = selection.length > 1 && selectionSet.has(item.id);
          const done = () => setContextMenu(null);
          return (
            <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={done}>
              {many ? (
                <MultiActionsMenu items={selectedItems} actions={multi} onDone={done} />
              ) : (
                <RowActionsMenu item={item} canFix={timings[index]?.plannedStart != null && !(item.kind === "header" && item.title_row)} actions={rowActions(item, index)} onDone={done} />
              )}
            </ContextMenu>
          );
        })()}
      {/* Top bar */}
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line bg-bg px-4">
        <Link
          href={projectHref}
          aria-label={`Back to ${projectName}`}
          className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-muted transition hover:-translate-x-0.5 hover:border-fg hover:text-fg"
        >
          ←
        </Link>
        <div className="min-w-0 flex-1">
          <Link href={projectHref} className="block truncate text-xs text-muted hover:text-fg">
            {projectName}
          </Link>
          <div className="flex min-w-0 items-center gap-1">
            <input
              key={rundown.name}
              aria-label="Rundown name"
              defaultValue={rundown.name}
              disabled={!editable}
              maxLength={200}
              size={Math.max(8, rundown.name.length)}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (!name) e.target.value = rundown.name;
                else if (name !== rundown.name)
                  commit({ type: "rundown/patch", patch: { name } }, { type: "rundown/patch", patch: { name: rundown.name } }, () =>
                    actions.updateRundown(rundown.id, { name }),
                  );
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="-ml-1 max-w-md min-w-0 truncate rounded-md bg-transparent px-1 font-semibold text-fg outline-none hover:bg-surface-2 focus:bg-surface-2 focus:shadow-[inset_0_0_0_2px_var(--accent)]"
            />
            <RundownSwitcher current={rundown.id} siblings={siblings} />
          </div>
        </div>

        <dl className="hidden items-stretch gap-0 lg:flex">
          {settings.showPlanned !== false && (
          <HeaderStat label="Planned">
            <dl className="grid grid-cols-[auto_auto] gap-x-2.5 font-mono text-[11px] leading-[1.35] tabular-nums">
              <dt className="text-muted">Start</dt>
              <dd>{start == null ? "—" : formatClock(start, timeZone)}</dd>
              <dt className="text-muted">Dur</dt>
              <dd>{formatDuration(total)}</dd>
              <dt className="text-muted">End</dt>
              <dd>{end == null ? "—" : formatClock(end, timeZone)}</dd>
            </dl>
          </HeaderStat>
          )}
          {settings.showOverUnder !== false && (
          <HeaderStat label="Over / under">
            <div className="flex items-baseline gap-4">
              <OverUnder label="Show" value={liveOverUnder} title="How far the live show is running over or under" />
              <OverUnder label="End" value={overUnder} title={overUnder == null ? "Set a start and target end" : "Planned end minus target end"} />
            </div>
          </HeaderStat>
          )}
          {settings.showTimeOfDay !== false && (
          <HeaderStat label="Time of day">
            <TimeOfDay timeZone={timeZone} />
          </HeaderStat>
          )}
        </dl>

        <div className="flex shrink-0 items-center gap-2">
          {editable ? <LiveNav rundownId={rundown.id} current="edit" /> : <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs text-muted">View only</span>}
          <ViewsMenu rundownId={rundown.id} editable={editable} onExport={(kind) => (kind === "csv" ? exportCsv : exportWord)(exportInput())} onImport={(f) => void importCsv(f)} />
          <SettingsMenu settings={settings} editable={editable} loggedCount={loggedCount} onChange={patchSettings} onClearActuals={() => void clearActuals()} />
          <ThemeToggle />
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 text-sm">
        <TimeField label="Start" value={rundown.scheduled_start} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("scheduled_start", v)} />
        <TimeField label="Target end" value={rundown.target_end} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("target_end", v)} />
        <span className="text-xs text-faint">{timeZone}</span>
        {editable && <FormatBar styleOf={styleOf} onCellStyle={setCellStyle} />}
        <SearchBox inputRef={searchRef} value={query} onChange={setQuery} matches={q ? matchCount : null} />
        {editable && <ReplaceMenu query={query} onReplace={replaceAll} />}

        {selected && (
          <SelectionPill
            count={selection.length}
            onClear={() => setSelection([])}
            menu={(done) =>
              selection.length > 1 ? (
                <MultiActionsMenu items={selectedItems} actions={multi} onDone={done} />
              ) : (
                <RowActionsMenu item={selected} canFix={timings[selectedIndex]?.plannedStart != null && selected.kind === "item"} actions={rowActions(selected, selectedIndex)} onDone={done} />
              )
            }
            editable={editable}
          />
        )}

        {(error || undo) && (
          <div role="status" className="flex animate-fade-in items-center gap-2">
            {error && <span className="rounded-full bg-live/10 px-3 py-1 text-live">{error}</span>}
            {undo && (
              <span className="rounded-full bg-surface-3 px-3 py-1">
                {undo.label}{" "}
                <button
                  className="font-medium text-accent hover:underline"
                  onClick={() => {
                    undo.run();
                    setUndo(null);
                  }}
                >
                  Undo
                </button>
              </span>
            )}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            aria-pressed={outlineOpen}
            onClick={() => setOutlineOpen(!outlineOpen)}
            className={`${buttonStyles.secondary} hidden rounded-full lg:inline-flex`}
            title={outlineOpen ? "Hide the outline" : "Show the outline"}
          >
            <SidebarIcon /> Outline
          </button>
          {segmentIds.length > 0 && (
            <button type="button" className={`${buttonStyles.secondary} rounded-full`} onClick={() => setAllCollapsed(!allCollapsed)}>
              <CollapseIcon open={allCollapsed} /> {allCollapsed ? "Expand all" : "Collapse all"}
            </button>
          )}
          <HistoryMenu rundownId={rundown.id} columns={columns} timeZone={timeZone} />
          <ArchivedMenu rundownId={rundown.id} version={archiveVersion} editable={editable} onRestore={restoreEntry} onDeleted={() => setArchiveVersion((v) => v + 1)} />
          <PersonalViewMenu
            columns={columns.filter((c) => !c.hidden)}
            view={view}
            onChange={setView}
            onEditColumns={editable ? () => setShowColumns(true) : undefined}
          />
          {editable && (
            <>
              <button type="button" className={`${buttonStyles.secondary} rounded-full`} onClick={() => insertItem(items.length - 1, "header")}>
                + Segment
              </button>
              <button type="button" className={`${buttonStyles.primary} rounded-full`} onClick={() => insertItem(items.length - 1, "item")}>
                + Item
              </button>
            </>
          )}
        </div>
      </div>

      {showColumns && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/10 animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && setShowColumns(false)}>
          <div className="h-full w-full max-w-[26rem] animate-slide-in-right">
            <ColumnManager columns={columns} editable={editable} onAdd={addColumn} onPatch={patchColumn} onDelete={deleteColumn} onMove={moveColumn} onClose={() => setShowColumns(false)} />
          </div>
        </div>
      )}

      {/* Grid */}
      <div className="flex min-h-0 flex-1 gap-4 px-4 pt-2">
        {outlineOpen && items.length > 0 && (
          <Outline
            items={items}
            numbers={numbers}
            timings={timings}
            segments={segments}
            colors={groups.color}
            collapsed={collapsed}
            selectedId={selectedId}
            liveIndex={liveNow ? items.findIndex((i) => i.id === liveNow.current_item_id) : -1}
            total={total}
            timeZone={timeZone}
            onJump={jumpTo}
            onToggle={toggleCollapse}
          />
        )}
        <div className="h-full min-w-0 flex-1 overflow-auto pb-10">
          <DndContext id="rundown-rows" sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
            <table className="w-full min-w-max table-fixed border-separate border-spacing-0 text-sm">
              <colgroup>
                <col className="w-16" />
                <col className="w-[22rem]" />
                <col className="w-28" />
                <col className="w-28" />
                {visibleColumns.map((c) => (
                  <col key={c.id} style={{ width: c.width }} />
                ))}
                <col className="w-72" />
                {showPrivate && <col className="w-60" />}
                <col className="w-20" />
              </colgroup>
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className={`${headerCell} sticky left-0 z-10`} aria-label="Number" />
                  <th className={`${headerCell} sticky left-16 z-10`}>
                    <ColIcon>≡</ColIcon>Item
                  </th>
                  <th className={headerCell}>
                    <ColIcon>◷</ColIcon>Start
                  </th>
                  <th className={headerCell}>
                    <ColIcon>⏱</ColIcon>Duration
                  </th>
                  {visibleColumns.map((c) => (
                    <th key={c.id} className={`${headerCell} truncate`} title={c.name}>
                      <ColIcon>{COLUMN_ICONS[c.type] ?? "≡"}</ColIcon>
                      {c.name}
                    </th>
                  ))}
                  <th className={headerCell}>
                    <ColIcon>✎</ColIcon>Notes
                  </th>
                  {showPrivate && (
                    <th className={headerCell} title="Only you can see these notes">
                      <ColIcon>◐</ColIcon>My notes
                    </th>
                  )}
                  <th className={headerCell} aria-label="Actions" />
                </tr>
              </thead>
              <SortableContext items={shown.map((i) => items[i]!.id)} strategy={verticalListSortingStrategy}>
                <tbody>
                  {shown.map((index, k) => {
                    const item = items[index]!;
                    const isSegment = item.kind === "header" && !item.title_row;
                    const prev = k > 0 ? items[shown[k - 1]!]! : null;
                    const next = k < shown.length - 1 ? items[shown[k + 1]!]! : null;
                    const cardTop = !prev || item.kind === "header" || Boolean(prev.title_row);
                    const cardBottom = !next || next.kind === "header" || Boolean(item.title_row);
                    const gap = !(item.kind === "header" && item.title_row) && !item.floated && item.hard_start != null ? timings[index]?.gapSeconds : null;
                    return (
                      <Fragment key={item.id}>
                      {cardTop && k > 0 && (gap == null || gap === 0) && <CardGap colSpan={colSpan} />}
                      {gap != null && gap !== 0 && <GapRow seconds={gap} colSpan={colSpan} between={cardTop} />}
                      <Row
                        item={item}
                        index={index}
                        number={settings.rowNumbers === false ? "" : numbers[index]!}
                        timing={timings[index]!}
                        segmentTotal={segments.get(item.id)}
                        columns={visibleColumns}
                        editable={editable}
                        timeZone={timeZone}
                        rundownStart={start}
                        isLive={item.id === liveNow?.current_item_id}
                        selected={selectionSet.has(item.id)}
                        fresh={fresh.has(item.id)}
                        collapsed={isSegment ? collapsed.has(item.id) : null}
                        hiddenCount={isSegment ? (groups.children.get(item.id)?.length ?? 0) : 0}
                        cardTop={cardTop}
                        cardBottom={cardBottom}
                        lengthShare={groups.share[index] ?? null}
                        barColor={groups.color[index] ?? "var(--faint)"}
                        groupFloated={Boolean(timed[index]?.floated) && !item.floated}
                        privateNote={showPrivate ? (notes[item.id] ?? "") : undefined}
                        onPrivateNote={(body) => savePrivateNote(item, body)}
                        onToggleCollapse={() => toggleCollapse(item.id)}
                        onSelect={(mods) => selectRow(item.id, mods)}
                        onContextMenu={editable ? (x, y) => openContextMenu(item.id, x, y) : undefined}
                        patchItem={patchItem}
                        setCell={setCell}
                        actions={rowActions(item, index)}
                      />
                      </Fragment>
                    );
                  })}
                </tbody>
              </SortableContext>
            </table>
          </DndContext>
          {editable && items.length > 0 && !q && (
            <button
              type="button"
              onClick={() => insertItem(items.length - 1, "item")}
              className="sticky left-0 flex w-full max-w-[29rem] items-center gap-2 px-6 py-3 text-left text-sm text-muted transition-colors hover:text-fg"
            >
              <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-current">+</span>
              Add a row
            </button>
          )}
          {items.length === 0 && (
            <div className="mx-auto my-20 max-w-md animate-fade-in text-center">
              <h2 className="text-lg font-semibold">An empty rundown</h2>
              <p className="mt-1 text-sm text-muted">Add a title row for the show, a segment for each block, then items inside it. Durations add up and start times fill in automatically.</p>
              {editable && (
                <div className="mt-6 flex justify-center gap-2">
                  <button type="button" className={`${buttonStyles.secondary} rounded-full`} onClick={() => insertItem(-1, "header")}>
                    + Segment
                  </button>
                  <button type="button" className={`${buttonStyles.primary} rounded-full`} onClick={() => insertItem(-1, "item")}>
                    + Item
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Outline labels like Shoflo: title rows and segments are 1, 2, 3; items inside them 2.1, 2.2. */
export function rowNumbers(items: Pick<EditorItem, "kind">[], start = 1): string[] {
  let top = start - 1;
  let inTop = 0;
  return items.map((item) => {
    if (item.kind === "header") {
      top += 1;
      inTop = 0;
      return String(top);
    }
    inTop += 1;
    return top >= start ? `${top}.${inTop}` : String(inTop);
  });
}

function ColIcon({ children }: { children: string }) {
  return (
    <span className="mr-1.5 inline-block w-3 text-center text-faint" aria-hidden>
      {children}
    </span>
  );
}

function HeaderStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col justify-center border-l border-line px-4 first:border-l-0">
      <dt className="text-[10px] font-semibold tracking-widest text-faint uppercase">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function OverUnder({ label, value, title }: { label: string; value: number | null; title: string }) {
  return (
    <span title={title} className="flex items-baseline gap-1.5">
      <span className="text-[11px] text-muted">{label}</span>
      <span className={`font-mono text-base font-semibold tabular-nums ${value == null ? "text-faint" : overUnderClass(value)}`}>{value == null ? "—" : signed(value)}</span>
    </span>
  );
}

function TimeOfDay({ timeZone }: { timeZone: string }) {
  const now = useNow(true);
  return <span className="font-mono text-lg font-semibold tabular-nums">{now ? formatClock(now, timeZone) : "--:--:--"}</span>;
}

function TimeField({ label, value, timeZone, disabled, onCommit }: { label: string; value: string | null; timeZone: string; disabled: boolean; onCommit: (local: string) => void }) {
  const local = value ? utcToZonedInput(Date.parse(value), timeZone) : "";
  return (
    <label className="flex items-center gap-2">
      <span className="text-xs text-muted">{label}</span>
      <input
        key={local}
        type="datetime-local"
        defaultValue={local}
        disabled={disabled}
        onBlur={(e) => e.target.value !== local && onCommit(e.target.value)}
        className="rounded-full border border-line bg-bg px-3 py-1 font-mono text-xs text-fg transition focus:border-accent focus:outline-none"
      />
    </label>
  );
}

function RundownSwitcher({ current, siblings }: { current: string; siblings: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (siblings.length < 2) return null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Switch rundown"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition hover:bg-surface-2 hover:text-fg aria-expanded:bg-surface-2"
      >
        ▾
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="w-64">
          <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-widest text-muted uppercase">Rundowns in this event</div>
          {siblings.map((r) => (
            <Link
              key={r.id}
              href={`/r/${r.id}`}
              onClick={() => setOpen(false)}
              aria-current={r.id === current ? "page" : undefined}
              className="flex items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-surface-3 aria-[current=page]:font-semibold"
            >
              <span className="truncate">{r.name}</span>
              {r.id === current && <span className="text-accent">✓</span>}
            </Link>
          ))}
        </div>
      </Popover>
    </>
  );
}

function ViewsMenu({ rundownId, editable, onExport, onImport }: { rundownId: string; editable: boolean; onExport: (kind: "csv" | "word") => void; onImport: (file: File) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const item = "block w-full rounded-md px-3 py-2 text-left hover:bg-surface-3";
  return (
    <>
      <button ref={anchor} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={buttonStyles.secondary}>
        Views ▾
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-64">
          {VIEW_LINKS.map(([path, label, hint]) => (
            <Link key={path} href={`/r/${rundownId}/${path}`} className={item}>
              <span className="block text-sm font-medium">{label}</span>
              <span className="block text-xs text-muted">{hint}</span>
            </Link>
          ))}
          <div className="my-1 border-t border-line" />
          <p className="px-3 pt-1.5 pb-0.5 text-[10px] font-semibold tracking-widest text-faint uppercase">Export</p>
          <Link href={`/r/${rundownId}/print`} className={item}>
            <span className="block text-sm font-medium">PDF</span>
            <span className="block text-xs text-muted">Opens the print view. Choose “Save as PDF”.</span>
          </Link>
          <button type="button" className={item} onClick={() => { onExport("word"); setOpen(false); }}>
            <span className="block text-sm font-medium">Word (.doc)</span>
          </button>
          <button type="button" className={item} onClick={() => { onExport("csv"); setOpen(false); }}>
            <span className="block text-sm font-medium">CSV (Excel, Sheets)</span>
          </button>
          {editable && (
            <>
              <div className="my-1 border-t border-line" />
              <button type="button" className={item} onClick={() => fileRef.current?.click()}>
                <span className="block text-sm font-medium">Import CSV…</span>
                <span className="block text-xs text-muted">Adds rows to the end. Uses Title, Duration, Notes, Type columns.</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    onImport(f);
                    setOpen(false);
                  }
                }}
              />
            </>
          )}
        </div>
      </Popover>
    </>
  );
}

function SelectionPill({ count, onClear, menu, editable }: { count: number; onClear: () => void; menu: (done: () => void) => ReactNode; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex animate-pop-in items-center rounded-full border border-accent/40 bg-accent/10 text-sm">
      <button type="button" onClick={onClear} aria-label="Clear selection" className="flex size-7 items-center justify-center rounded-full text-accent hover:bg-accent/15">
        ×
      </button>
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 font-medium text-fg hover:bg-accent/15"
      >
        <span className="flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">{count}</span>
        {count === 1 ? "row" : "rows"} selected ▾
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        {editable ? menu(() => setOpen(false)) : <p className="w-56 px-3 py-2 text-sm text-muted">View only. Press ⌘C to copy the row.</p>}
      </Popover>
    </div>
  );
}

function PersonalViewMenu({ columns, view, onChange, onEditColumns }: { columns: EditorColumn[]; view: PersonalView; onChange: (v: PersonalView) => void; onEditColumns?: () => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const toggleColumn = (id: string) =>
    onChange({ ...view, hiddenColumns: view.hiddenColumns.includes(id) ? view.hiddenColumns.filter((x) => x !== id) : [...view.hiddenColumns, id] });
  return (
    <>
      <button ref={anchor} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${buttonStyles.secondary} rounded-full`}>
        <span aria-hidden>⚙︎</span> View
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-72">
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">My view</div>
          <p className="px-3 pb-2 text-xs text-muted">Only changes what you see on this device.</p>
          {columns.map((c) => (
            <Toggle key={c.id} label={c.name} on={!view.hiddenColumns.includes(c.id)} onChange={() => toggleColumn(c.id)} />
          ))}
          <div className="my-1 h-px bg-line" />
          <Toggle label="My notes (private)" on={!view.hidePrivate} onChange={() => onChange({ ...view, hidePrivate: !view.hidePrivate })} />
          <div className="my-1 h-px bg-line" />
          <Toggle label="Show hidden rows" on={!view.hideHiddenRows} onChange={() => onChange({ ...view, hideHiddenRows: !view.hideHiddenRows })} />
          {onEditColumns && (
            <>
              <div className="my-1 h-px bg-line" />
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onEditColumns();
                }}
                className="w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-3"
              >
                Edit columns for everyone…
              </button>
            </>
          )}
        </div>
      </Popover>
    </>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onChange} className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-surface-3">
      <span className="truncate">{label}</span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-accent" : "bg-line-strong"}`}>
        <span className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}

/** Searchable text of a row: title, notes and custom cells, without formatting markers. */
function rowText(item: EditorItem): string {
  const cells = Object.values(cellsOf(item)).map((v) => (v == null ? "" : String(v)));
  return [item.title, item.notes, ...cells].map(plainText).join("\n").toLowerCase();
}

function SearchBox({ inputRef, value, onChange, matches }: { inputRef: React.RefObject<HTMLInputElement | null>; value: string; onChange: (v: string) => void; matches: number | null }) {
  return (
    <label className="relative flex items-center">
      <span className="pointer-events-none absolute left-3 text-faint" aria-hidden>
        <svg viewBox="0 0 16 16" className="size-3.5">
          <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      <input
        ref={inputRef}
        type="text"
        role="searchbox"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (onChange(""), e.currentTarget.blur())}
        placeholder="Search"
        aria-label="Search rows"
        className="w-40 rounded-full border border-line bg-bg py-1 pr-12 pl-8 text-sm transition-[width,border-color] duration-200 focus:w-60 focus:border-accent focus:outline-none"
      />
      <span className="pointer-events-none absolute right-3 text-[11px] text-faint">{matches != null ? `${matches} found` : <kbd className="font-sans">/</kbd>}</span>
    </label>
  );
}

type ActiveCell = { row: number; col: string };

/** The cell that has focus (title, notes or a custom column), from its data-cell attribute. */
function focusedCell(): ActiveCell | null {
  const el = document.activeElement?.closest<HTMLElement>("[data-cell]");
  const m = el?.dataset.cell?.match(/^(\d+):(.+)$/);
  if (!m || ["start", "duration", "private"].includes(m[2]!)) return null;
  return { row: Number(m[1]), col: m[2]! };
}

/** Find & replace across the rundown. */
function ReplaceMenu({ query, onReplace }: { query: string; onReplace: (find: string, replacement: string) => number }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const [replacement, setReplacement] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const field = "w-full rounded-md border border-line bg-bg px-2 py-1 text-sm outline-none focus:border-accent";
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        aria-label="Find and replace"
        title="Find and replace"
        onClick={() => {
          if (!open) {
            setFind(query);
            setResult(null);
          }
          setOpen((o) => !o);
        }}
        className="flex size-8 items-center justify-center rounded-full border border-line text-muted transition hover:border-fg hover:text-fg aria-expanded:border-fg"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M2 5h9l-2.5-2.5M14 11H5l2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <form
          className="w-72 space-y-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = onReplace(find.trim() ? find : "", replacement);
            setResult(n === 0 ? "No matches in unlocked rows." : `Replaced ${n} ${n === 1 ? "match" : "matches"}. Undo is in the toolbar.`);
          }}
        >
          <div className="text-[10px] font-semibold tracking-widest text-muted uppercase">Find and replace</div>
          <input autoFocus aria-label="Find" placeholder="Find" value={find} onChange={(e) => (setFind(e.target.value), setResult(null))} className={field} />
          <input aria-label="Replace with" placeholder="Replace with" value={replacement} onChange={(e) => (setReplacement(e.target.value), setResult(null))} className={field} />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">{result ?? "Titles, notes and text columns. Locked rows are skipped."}</p>
            <button type="submit" disabled={!find.trim()} className={`${buttonStyles.primary} shrink-0`}>
              Replace all
            </button>
          </div>
        </form>
      </Popover>
    </>
  );
}

/** Text formatting for the cell being edited, plus fill and alignment for the focused cell, like Shoflo's toolbar. */
function FormatBar({ styleOf, onCellStyle }: { styleOf: (cell: ActiveCell) => CellStyle | undefined; onCellStyle: (cell: ActiveCell, patch: CellStyle | null) => void }) {
  const [active, setActive] = useState(false);
  const [cell, setCell] = useState<ActiveCell | null>(null);
  useEffect(() => {
    const update = () => {
      setActive(activeRichCell() != null);
      setCell(focusedCell());
    };
    const later = () => setTimeout(update, 0); // focus has moved by the next tick
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
    };
  }, []);
  const apply = (format: Format | "clear") => {
    const el = activeRichCell();
    if (el) formatTextarea(el, format);
  };
  const keep = (e: React.MouseEvent) => e.preventDefault(); // keep focus (and the selection) in the cell
  const btn = "flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-35 disabled:hover:bg-transparent";
  const style = cell ? styleOf(cell) : undefined;
  return (
    <div role="toolbar" aria-label="Text formatting" title={active ? undefined : "Click into a cell to format text"} className="flex flex-wrap items-center gap-0.5 rounded-full border border-line bg-bg px-1.5 py-0.5">
      <button type="button" className={`${btn} font-bold`} disabled={!active} onMouseDown={keep} onClick={() => apply("bold")} aria-label="Bold (⌘B)" title="Bold (⌘B)">
        B
      </button>
      <button type="button" className={`${btn} italic`} disabled={!active} onMouseDown={keep} onClick={() => apply("italic")} aria-label="Italic (⌘I)" title="Italic (⌘I)">
        I
      </button>
      <button type="button" className={`${btn} underline underline-offset-2`} disabled={!active} onMouseDown={keep} onClick={() => apply("underline")} aria-label="Underline (⌘U)" title="Underline (⌘U)">
        U
      </button>
      <TextMenu disabled={!active} onPick={apply} />
      <span className="mx-1 h-4 w-px bg-line" />
      <ColorPicker kind="color" disabled={!active} onPick={(c) => apply({ color: c })} />
      <ColorPicker kind="highlight" disabled={!active} onPick={(c) => apply({ highlight: c })} />
      <button type="button" className={btn} disabled={!active} onMouseDown={keep} onClick={() => apply("list")} aria-label="Bulleted list" title="Bulleted list">
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M6 4h8M6 8h8M6 12h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="2.75" cy="4" r="1.1" fill="currentColor" />
          <circle cx="2.75" cy="8" r="1.1" fill="currentColor" />
          <circle cx="2.75" cy="12" r="1.1" fill="currentColor" />
        </svg>
      </button>
      <LinkPicker kind="link" disabled={!active} />
      <LinkPicker kind="image" disabled={!active} />
      <button type="button" className={btn} disabled={!active} onMouseDown={keep} onClick={() => apply("clear")} aria-label="Clear formatting" title="Clear formatting">
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M4 3h9M8.5 3L6 13M3 13h5M11 10l4 4M15 10l-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      <span className="mx-1 h-4 w-px bg-line" />
      <FillPicker disabled={!cell} current={style?.fill} onPick={(fill) => cell && onCellStyle(cell, { fill: fill ?? undefined })} />
      {(["left", "center", "right"] as const).map((align) => (
        <button
          key={align}
          type="button"
          className={`${btn} ${style?.align === align ? "bg-surface-3" : ""}`}
          disabled={!cell}
          aria-pressed={style?.align === align}
          onMouseDown={keep}
          onClick={() => cell && onCellStyle(cell, { align: style?.align === align ? undefined : align })}
          aria-label={`Align ${align}`}
          title={`Align ${align}`}
        >
          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
            <path
              d={align === "left" ? "M2 4h12M2 8h8M2 12h10" : align === "center" ? "M2 4h12M4 8h8M3 12h10" : "M2 4h12M6 8h8M4 12h10"}
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** Text size and case. */
function TextMenu({ disabled, onPick }: { disabled: boolean; onPick: (f: Format) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const item = "block w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-3";
  const pick = (f: Format) => {
    onPick(f);
    setOpen(false);
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={disabled}
        aria-label="Text size and case"
        title="Text size and case"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-35 disabled:hover:bg-transparent"
      >
        <span className="text-[11px]">A</span>
        <span className="text-[15px] leading-none">A</span>
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="w-44" onMouseDown={(e) => e.preventDefault()}>
          <button type="button" className={`${item} text-base font-medium`} onClick={() => pick({ size: "big" })}>
            Larger
          </button>
          <button type="button" className={`${item} text-xs`} onClick={() => pick({ size: "small" })}>
            Smaller
          </button>
          <div className="my-1 h-px bg-line" />
          <button type="button" className={item} onClick={() => pick({ case: "upper" })}>
            UPPERCASE
          </button>
          <button type="button" className={item} onClick={() => pick({ case: "lower" })}>
            lowercase
          </button>
          <button type="button" className={item} onClick={() => pick({ case: "title" })}>
            Title Case
          </button>
        </div>
      </Popover>
    </>
  );
}

/** Cell fill color, for the focused cell. */
function FillPicker({ disabled, current, onPick }: { disabled: boolean; current: RowColor | undefined; onPick: (c: RowColor | null) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={disabled}
        aria-label="Cell fill"
        title="Cell fill"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-35 disabled:hover:bg-transparent"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M3 8.5L8 3.5l4.5 4.5-5 5a1 1 0 01-1.4 0L3 9.9a1 1 0 010-1.4z" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <rect x="1" y="14" width="14" height="1.6" rx=".8" fill={current ? ROW_COLORS[current].hex : "currentColor"} opacity={current ? 1 : 0.35} />
        </svg>
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="flex items-center gap-1.5 p-1" onMouseDown={(e) => e.preventDefault()}>
          {(Object.keys(ROW_COLORS) as RowColor[]).map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Cell fill: ${ROW_COLORS[c].label}`}
              aria-pressed={current === c}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
              className={`size-6 rounded-md transition-transform hover:scale-110 ${current === c ? "ring-2 ring-fg ring-offset-1 ring-offset-surface-2" : ""}`}
              style={{ background: `color-mix(in srgb, ${ROW_COLORS[c].hex} 35%, var(--bg))` }}
            />
          ))}
          <button
            type="button"
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
            className="ml-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-3"
          >
            None
          </button>
        </div>
      </Popover>
    </>
  );
}

/**
 * Insert a link or image in the focused rich cell. Typing the URL moves focus out of the cell, so
 * remember the cell and selection, then re-open the cell and apply it there.
 */
function LinkPicker({ kind, disabled }: { kind: "link" | "image"; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [bad, setBad] = useState(false);
  const saved = useRef<{ cell: string; start: number; end: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const label = kind === "link" ? "Insert link" : "Insert image from URL";
  function openPicker() {
    const el = activeRichCell();
    if (!el?.dataset.cell) return;
    saved.current = { cell: el.dataset.cell, start: el.selectionStart, end: el.selectionEnd };
    setUrl("");
    setBad(false);
    setOpen(true);
  }
  function submit() {
    const href = normalizeUrl(url);
    const target = saved.current;
    if (!href || !target) return setBad(true);
    setOpen(false);
    document.querySelector<HTMLElement>(`[data-cell="${target.cell}"]`)?.focus();
    // The cell swaps to its textarea on focus; apply once it has rendered.
    setTimeout(() => {
      const el = activeRichCell();
      if (!el) return;
      el.setSelectionRange(target.start, target.end);
      formatTextarea(el, kind === "link" ? { link: href } : { image: href });
    }, 30);
  }
  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={disabled && !open}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : openPicker())}
        className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-35 disabled:hover:bg-transparent"
      >
        {kind === "link" ? (
          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
            <path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.8 2.8 0 014 4L11 8.5M9 11.5l-1.2 1.2a2.8 2.8 0 01-4-4L5 7.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
            <rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="6" cy="6.5" r="1.2" fill="currentColor" />
            <path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <form
          className="flex w-72 items-center gap-1.5 p-1"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            autoFocus
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setBad(false);
            }}
            placeholder={kind === "link" ? "https://…" : "Image URL (https://…)"}
            aria-label={kind === "link" ? "Link URL" : "Image URL"}
            aria-invalid={bad || undefined}
            className={`min-w-0 flex-1 rounded-md border bg-bg px-2 py-1 text-sm outline-none focus:border-accent ${bad ? "border-live" : "border-line"}`}
          />
          <button type="submit" className={buttonStyles.primary}>
            Add
          </button>
        </form>
      </Popover>
    </>
  );
}

function ColorPicker({ kind, disabled, onPick }: { kind: "color" | "highlight"; disabled: boolean; onPick: (c: TextColor) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const label = kind === "color" ? "Text color" : "Highlight";
  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={disabled}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-35 disabled:hover:bg-transparent"
      >
        {kind === "color" ? (
          <span className="font-semibold underline decoration-[#e5484d] decoration-[3px] underline-offset-2">A</span>
        ) : (
          <span className="rounded-[3px] bg-[#ffc53d] px-1 text-xs font-semibold text-neutral-900">A</span>
        )}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="flex gap-1.5 p-1" onMouseDown={(e) => e.preventDefault()}>
          {TEXT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${label}: ${c}`}
              title={c[0]!.toUpperCase() + c.slice(1)}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
              className="flex size-7 items-center justify-center rounded-md text-sm font-bold transition-transform hover:scale-110"
              style={kind === "color" ? { color: TEXT_COLOR_HEX[c].fg } : { background: TEXT_COLOR_HEX[c].bg, color: TEXT_COLOR_HEX[c].ink }}
            >
              A
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

/** Left rail: every title row and segment with its start, for jumping around a long show. */
function Outline({
  items,
  numbers,
  timings,
  segments,
  colors,
  collapsed,
  selectedId,
  liveIndex,
  total,
  timeZone,
  onJump,
  onToggle,
}: {
  items: EditorItem[];
  numbers: string[];
  timings: ItemTiming[];
  segments: Map<string, number>;
  colors: string[];
  collapsed: ReadonlySet<string>;
  selectedId: string | null;
  liveIndex: number;
  total: number;
  timeZone: string;
  onJump: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  // The segment the live cue sits in, so the outline can mark it.
  let liveSegment: string | null = null;
  for (let i = liveIndex; i >= 0; i--) {
    if (items[i]?.kind === "header") {
      liveSegment = items[i]!.id;
      break;
    }
  }
  const liveOffset = liveIndex >= 0 ? (timings[liveIndex]?.offsetSeconds ?? 0) : null;
  const heads = items.map((item, index) => ({ item, index })).filter(({ item }) => item.kind === "header");
  return (
    <nav aria-label="Outline" className="hidden h-full w-60 shrink-0 animate-fade-in flex-col gap-1 overflow-y-auto pt-1 pb-6 lg:flex">
      <div className="px-2.5 pb-1.5 text-xs font-medium text-muted">Outline</div>
      {heads.length === 0 && <p className="px-2.5 text-xs text-faint">Add segments to see them here.</p>}
      {heads.map(({ item, index }) => {
        const isTitle = Boolean(item.title_row);
        const start = timings[index]?.plannedStart;
        const isCollapsed = collapsed.has(item.id);
        return (
          <div
            key={item.id}
            className={`group/o flex items-center rounded-xl transition-colors ${item.id === selectedId ? "bg-bg shadow-sm shadow-black/10 ring-1 ring-line" : "hover:bg-surface-2"}`}
          >
            <button type="button" onClick={() => onJump(item.id)} className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-sm">
              {isTitle ? (
                <span className="size-2.5 shrink-0 rounded-full bg-fg" aria-hidden />
              ) : (
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colors[index] }} aria-hidden />
              )}
              <span className={`min-w-0 flex-1 truncate ${isTitle ? "font-semibold" : ""}`}>
                <span className="mr-1.5 font-mono text-xs text-faint">{numbers[index]}</span>
                {plainText(item.title) || (isTitle ? "Title" : "Segment")}
              </span>
              {item.id === liveSegment && <span className="size-2 shrink-0 animate-pulse rounded-full bg-live" title="On now" />}
              <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                {start != null ? formatClock(start, timeZone, false) : segments.has(item.id) ? formatDuration(segments.get(item.id)!) : ""}
              </span>
            </button>
            {!isTitle && (
              <button
                type="button"
                onClick={() => onToggle(item.id)}
                aria-label={isCollapsed ? "Expand segment" : "Collapse segment"}
                aria-expanded={!isCollapsed}
                className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-muted opacity-0 transition group-hover/o:opacity-100 hover:bg-surface-3 focus-visible:opacity-100 aria-[expanded=false]:opacity-100"
              >
                <svg viewBox="0 0 16 16" className="size-3 transition-transform duration-200" style={{ transform: isCollapsed ? "rotate(-90deg)" : undefined }} aria-hidden>
                  <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        );
      })}
      <div className="mt-4 rounded-2xl border border-line bg-bg p-3.5">
        <div className="text-xs text-muted">{liveOffset != null ? "Show progress" : "Planned runtime"}</div>
        <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
          {liveOffset != null ? formatDuration(liveOffset) : formatDuration(total)}
          {liveOffset != null && <span className="ml-1.5 text-xs font-normal text-muted">of {formatDuration(total)}</span>}
        </div>
        {liveOffset != null && total > 0 && (
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-fg transition-[width] duration-500" style={{ width: `${Math.min(100, (liveOffset / total) * 100)}%` }} />
          </div>
        )}
      </div>
    </nav>
  );
}

function SidebarIcon() {
  return (
    <svg viewBox="0 0 16 16" className="mr-1.5 size-3.5" aria-hidden>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6 3v10" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function CollapseIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="mr-1.5 size-3.5" aria-hidden>
      <path d={open ? "M4 6l4-3 4 3M4 10l4 3 4-3" : "M4 3l4 3 4-3M4 13l4-3 4 3"} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Menu for several selected rows. */
function MultiActionsMenu({
  items,
  actions: act,
  onDone,
}: {
  items: EditorItem[];
  actions: { group: () => void; archive: () => void; duplicate: () => void; patch: (p: ItemPatch) => void };
  onDone: () => void;
}) {
  const run = (fn: () => void) => () => {
    fn();
    onDone();
  };
  const allLocked = items.every((i) => i.locked);
  const allFloated = items.every((i) => i.floated);
  const allHidden = items.every((i) => i.hidden);
  const rowsOnly = items.some((i) => i.kind === "item");
  const item = "flex w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-3 disabled:pointer-events-none disabled:opacity-40";
  return (
    <div role="menu" className="w-64">
      <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-widest text-muted uppercase">{items.length} rows</div>
      <button role="menuitem" type="button" className={item} disabled={!rowsOnly} onClick={run(act.group)}>
        Create group <span className="text-xs text-faint">⌘G</span>
      </button>
      <button role="menuitem" type="button" className={item} onClick={run(act.duplicate)}>
        Duplicate rows <span className="text-xs text-faint">⌘D</span>
      </button>
      <div className="my-1 h-px bg-line" />
      <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-widest text-muted uppercase">Highlight</div>
      <div className="flex items-center gap-1.5 px-3 pb-2">
        <button type="button" aria-label="No highlight" title="No highlight" onClick={run(() => act.patch({ color: null }))} className="size-6 rounded-md border border-line bg-bg" />
        {(Object.keys(ROW_COLORS) as (keyof typeof ROW_COLORS)[]).map((c) => (
          <button key={c} type="button" aria-label={ROW_COLORS[c].label} title={ROW_COLORS[c].label} onClick={run(() => act.patch({ color: c }))} className="size-6 rounded-md transition hover:scale-110" style={{ background: ROW_COLORS[c].hex }} />
        ))}
      </div>
      <div className="my-1 h-px bg-line" />
      <button role="menuitem" type="button" className={item} onClick={run(() => act.patch({ floated: !allFloated }))}>
        {allFloated ? "Unfloat rows" : "Float rows"}
      </button>
      <button role="menuitem" type="button" className={item} onClick={run(() => act.patch({ locked: !allLocked }))}>
        {allLocked ? "Unlock rows" : "Lock rows"}
      </button>
      <button role="menuitem" type="button" className={item} onClick={run(() => act.patch({ hidden: !allHidden }))}>
        {allHidden ? "Show rows" : "Hide rows"}
      </button>
      <div className="my-1 h-px bg-line" />
      <button role="menuitem" type="button" className={`${item} text-live hover:bg-live/10`} onClick={run(act.archive)}>
        Archive rows <span className="text-xs opacity-70">⌫</span>
      </button>
    </div>
  );
}

/** Archived rows and columns, with restore and delete forever. */
function ArchivedMenu({ rundownId, version, editable, onRestore, onDeleted }: { rundownId: string; version: number; editable: boolean; onRestore: (id: string) => Promise<void>; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<RundownArchiveEntry[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void actions.listArchive(rundownId).then((res) => alive && setEntries(res.entries ?? []));
    return () => {
      alive = false;
    };
  }, [open, rundownId, version]);
  return (
    <>
      <button ref={anchor} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${buttonStyles.secondary} rounded-full`}>
        <svg viewBox="0 0 16 16" className="mr-1.5 size-3.5" aria-hidden>
          <rect x="1.75" y="2.5" width="12.5" height="3.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3 6v6.5a1 1 0 001 1h8a1 1 0 001-1V6M6.5 8.75h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        Archived
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-80">
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">Archived</div>
          {entries == null ? (
            <p className="px-3 py-2 text-sm text-muted">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">Nothing archived. Archived rows and columns show up here so you can bring them back.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {entries.map((e) => {
                const count = e.kind === "items" && Array.isArray(e.payload) ? e.payload.length : 1;
                return (
                  <li key={e.id} className="flex items-center gap-2 rounded-md px-3 py-1.5 hover:bg-surface-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{e.label || (e.kind === "column" ? "Column" : "Rows")}</div>
                      <div className="text-[11px] text-muted">
                        {e.kind === "column" ? "Column" : count === 1 ? "1 row" : `${count} rows`} · {new Date(e.archived_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </div>
                    </div>
                    {editable && (
                      <>
                        <button
                          type="button"
                          disabled={busy === e.id}
                          onClick={async () => {
                            setBusy(e.id);
                            await onRestore(e.id);
                            setBusy(null);
                          }}
                          className="rounded-full px-2 py-0.5 text-xs font-medium text-accent hover:bg-accent/10 disabled:opacity-50"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          disabled={busy === e.id}
                          onClick={async () => {
                            if (confirming !== e.id) return setConfirming(e.id);
                            setBusy(e.id);
                            const res = await actions.deleteArchive(e.id);
                            setBusy(null);
                            setConfirming(null);
                            if (!res.error) onDeleted();
                          }}
                          className="rounded-full px-2 py-0.5 text-xs font-medium text-live hover:bg-live/10 disabled:opacity-50"
                        >
                          {confirming === e.id ? "Delete forever?" : "Delete"}
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Popover>
    </>
  );
}

const FIELD_LABELS: Record<string, string> = {
  title: "title",
  cell_styles: "cell style",
  name: "name",
  duration_seconds: "duration",
  notes: "notes",
  color: "color",
  hard_start: "fixed start",
  title_row: "title row",
  floated: "float",
  locked: "lock",
  hidden: "hidden",
  target_seconds: "target length",
  hide_time: "hide start time",
  kind: "row type",
  type: "column type",
  width: "width",
  options: "options",
};

function historyValue(field: string, v: Json | undefined, timeZone: string): string {
  if (v == null || v === "") return "empty";
  if ((field === "duration_seconds" || field === "target_seconds") && typeof v === "number") return formatDuration(v);
  if (field === "hard_start" && typeof v === "string") return formatClock(Date.parse(v), timeZone, false);
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return formatClock(Date.parse(v), timeZone);
  const text = typeof v === "string" ? plainText(v) : JSON.stringify(v);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/** One line per changed field, in plain words. */
export function describeChanges(changes: Json, columnName: (id: string) => string, timeZone: string): string[] {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];
  const out: string[] = [];
  for (const [field, pair] of Object.entries(changes)) {
    if (!Array.isArray(pair)) continue;
    const [before, after] = pair as [Json, Json];
    if (field === "position") {
      out.push("moved");
      continue;
    }
    if (field === "cells") {
      const o = (before && typeof before === "object" && !Array.isArray(before) ? before : {}) as Record<string, Json>;
      const n = (after && typeof after === "object" && !Array.isArray(after) ? after : {}) as Record<string, Json>;
      for (const key of new Set([...Object.keys(o), ...Object.keys(n)])) {
        if (JSON.stringify(o[key]) === JSON.stringify(n[key])) continue;
        out.push(`${columnName(key)}: ${historyValue("cell", o[key], timeZone)} → ${historyValue("cell", n[key], timeZone)}`);
      }
      continue;
    }
    const label = FIELD_LABELS[field] ?? field;
    out.push(`${label}: ${historyValue(field, before, timeZone)} → ${historyValue(field, after, timeZone)}`);
  }
  return out;
}

function timeAgo(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Who changed what, newest first. */
function HistoryMenu({ rundownId, columns, timeZone }: { rundownId: string; columns: EditorColumn[]; timeZone: string }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<actions.HistoryEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [now, setNow] = useState(0);
  const anchor = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void actions.listHistory(rundownId).then((res) => {
      if (!alive) return;
      setNow(Date.now());
      setEntries(res.entries ?? []);
      setMore((res.entries?.length ?? 0) === 50);
    });
    return () => {
      alive = false;
    };
  }, [open, rundownId]);
  const colName = (id: string) => columns.find((c) => c.id === id)?.name ?? "A deleted column";
  async function loadMore() {
    const last = entries?.at(-1);
    if (!last) return;
    const res = await actions.listHistory(rundownId, last.id);
    setEntries((e) => [...(e ?? []), ...(res.entries ?? [])]);
    setMore((res.entries?.length ?? 0) === 50);
  }
  return (
    <>
      <button ref={anchor} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${buttonStyles.secondary} rounded-full`}>
        <svg viewBox="0 0 16 16" className="mr-1.5 size-3.5" aria-hidden>
          <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.5H5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 5v3.2l2 1.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        History
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-96">
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">Edit history</div>
          {entries == null ? (
            <p className="px-3 py-2 text-sm text-muted">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">No edits yet. Every change to rows and columns shows up here.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto">
              {entries.map((e) => {
                const what = e.entity === "column" ? "column" : e.kind === "header" ? "segment" : "row";
                const name = plainText(e.label ?? "") || `Untitled ${what}`;
                const lines = e.action === "update" ? describeChanges(e.changes, colName, timeZone) : [];
                const verb = e.action === "insert" ? "added" : e.action === "delete" ? "removed" : "edited";
                return (
                  <li key={e.id} className="rounded-md px-3 py-2 hover:bg-surface-3">
                    <div className="flex items-baseline gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium">{e.actorName ?? "Someone"}</span> <span className="text-muted">{verb} {what}</span> “{name}”
                      </span>
                      <span className="shrink-0 text-[11px] text-faint" title={new Date(e.at).toLocaleString()}>
                        {timeAgo(e.at, now)}
                      </span>
                    </div>
                    {lines.length > 0 && (
                      <ul className="mt-0.5 space-y-0.5">
                        {lines.slice(0, 4).map((l, i) => (
                          <li key={i} className="truncate text-xs text-muted">
                            {l}
                          </li>
                        ))}
                        {lines.length > 4 && <li className="text-xs text-faint">+{lines.length - 4} more</li>}
                      </ul>
                    )}
                  </li>
                );
              })}
              {more && (
                <li>
                  <button type="button" onClick={() => void loadMore()} className="w-full rounded-md px-3 py-2 text-center text-xs text-accent hover:bg-accent/10">
                    Load older edits
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      </Popover>
    </>
  );
}

/** Rundown settings shared by everyone: which clocks the header shows and row numbering. */
function SettingsMenu({
  settings,
  editable,
  loggedCount,
  onChange,
  onClearActuals,
}: {
  settings: RundownSettings;
  editable: boolean;
  loggedCount: number;
  onChange: (patch: Partial<RundownSettings>) => void;
  onClearActuals: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const toggle = (key: "showPlanned" | "showOverUnder" | "showTimeOfDay" | "rowNumbers") => editable && onChange({ [key]: settings[key] === false });
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Rundown settings"
        title="Rundown settings"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex size-9 items-center justify-center rounded-full border border-line text-muted transition hover:border-fg hover:text-fg aria-expanded:border-fg"
      >
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
          <path d="M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-72">
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">Header clocks</div>
          <Toggle label="Planned start, duration, end" on={settings.showPlanned !== false} onChange={() => toggle("showPlanned")} />
          <Toggle label="Over / under" on={settings.showOverUnder !== false} onChange={() => toggle("showOverUnder")} />
          <Toggle label="Time of day" on={settings.showTimeOfDay !== false} onChange={() => toggle("showTimeOfDay")} />
          <div className="my-1 h-px bg-line" />
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">Row numbers</div>
          <Toggle label="Show row numbers" on={settings.rowNumbers !== false} onChange={() => toggle("rowNumbers")} />
          <label className="flex items-center justify-between px-3 py-1.5 text-sm">
            Start at
            <input
              key={settings.startNumber ?? 1}
              type="number"
              min={0}
              max={9999}
              disabled={!editable}
              defaultValue={settings.startNumber ?? 1}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 0 && n <= 9999 && n !== (settings.startNumber ?? 1)) onChange({ startNumber: n });
              }}
              className="w-20 rounded-md border border-line bg-bg px-2 py-0.5 text-right font-mono text-xs outline-none focus:border-accent"
            />
          </label>
          <div className="my-1 h-px bg-line" />
          <div className="px-3 pt-1 pb-1 text-[10px] font-semibold tracking-widest text-muted uppercase">Logged times</div>
          <p className="px-3 pb-1 text-xs text-muted">
            {loggedCount === 0 ? "Nothing logged yet. Cueing the show records how long each item really ran." : `${loggedCount} ${loggedCount === 1 ? "item has" : "items have"} a logged actual time.`}
          </p>
          {editable && loggedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) return setConfirmClear(true);
                setConfirmClear(false);
                onClearActuals();
              }}
              onBlur={() => setConfirmClear(false)}
              className="mx-1.5 mb-1 rounded-md px-1.5 py-1 text-left text-sm text-live hover:bg-live/10"
            >
              {confirmClear ? "Click again to clear all logged times" : "Clear logged times"}
            </button>
          )}
          {!editable && <p className="px-3 pt-1 pb-2 text-xs text-muted">Only editors can change these.</p>}
        </div>
      </Popover>
    </>
  );
}

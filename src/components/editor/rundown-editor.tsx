"use client";

// The rundown editor: a spreadsheet-style grid with drag-to-reorder rows, custom columns,
// durations, planned (and, when live, projected) start times, total runtime and over/under.
// Every change is applied locally first, saved as a single-row write, and rolled back on error.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import * as actions from "@/app/r/[rundownId]/actions";
import type { ActionResult } from "@/app/r/[rundownId]/actions";
import { LiveNav } from "@/components/live/LiveNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { buttonStyles } from "@/components/ui";
import type { ColumnType, Json } from "@/lib/database.types";
import { positionBetween } from "@/lib/ordering";
import {
  computeTimings,
  formatClock,
  formatDuration,
  liveOverUnderSeconds,
  plannedEnd,
  plannedOverUnderSeconds,
  segmentDurations,
  totalDurationSeconds,
  utcToZonedInput,
  zonedInputToUtc,
  type ItemTiming,
  type LiveState,
} from "@/lib/timing";
import { TEXT_COLOR_HEX } from "@/components/RichText";
import { TEXT_COLORS, plainText, type Format, type TextColor } from "@/lib/rich-text";
import { activeRichCell, focusCell, formatTextarea } from "./cells";
import { ColumnManager } from "./column-manager";
import { verticalOnly } from "./dnd";
import { CardGap, GapRow, Popover, ROW_COLORS, Row, RowActionsMenu, type RowActions } from "./editor-row";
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
};

type Undo = { label: string; run: () => void };
type PersonalView = { hiddenColumns: string[]; hideHiddenRows: boolean };

const VIEW_LINKS = [
  ["follow", "Follow", "Read-only rundown that tracks the live cue"],
  ["timer", "Speaker timer", "Big countdown for talent"],
  ["display", "Display", "Now and next for confidence monitors"],
  ["print", "Print / PDF", "Paper copy of the rundown"],
] as const;

const COLUMN_ICONS: Partial<Record<ColumnType, string>> = { text: "≡", number: "#", dropdown: "▾", time: "◷" };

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

export function RundownEditor({ initial, live, projectHref, projectName, siblings, timeZone, editable }: Props) {
  const [state, dispatch] = useReducer(editorReducer, initial, (s) => editorReducer(s, { type: "reset", state: s }));
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clip, setClip] = useState<EditorItem | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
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

  const timings = useMemo(() => computeTimings(items, start, liveNow, now), [items, start, liveNow, now]);
  const segments = useMemo(() => segmentDurations(items), [items]);
  const numbers = useMemo(() => rowNumbers(items), [items]);
  const total = totalDurationSeconds(items);
  const end = plannedEnd(items, start);
  const overUnder = plannedOverUnderSeconds(items, start, target);
  const liveOverUnder = liveNow ? liveOverUnderSeconds(items, liveNow, now) : null;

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

  function deleteItem(item: EditorItem, verb = "Deleted") {
    if (item.locked) return;
    commit({ type: "item/delete", id: item.id }, { type: "item/upsert", item }, () => actions.deleteItem(item.id));
    if (selectedId === item.id) setSelectedId(null);
    setUndo({
      label: `${verb} “${item.title || (item.kind === "header" ? "segment" : "row")}”.`,
      run: () => commit({ type: "item/upsert", item }, { type: "item/delete", id: item.id }, () => actions.insertItem(rundown.id, item)),
    });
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
    };
  }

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

  function deleteColumn(column: EditorColumn) {
    commit({ type: "column/delete", id: column.id }, { type: "column/upsert", column }, () => actions.deleteColumn(column.id));
    setUndo({
      label: `Deleted column “${column.name}”.`,
      run: () => commit({ type: "column/upsert", column }, { type: "column/delete", id: column.id }, () => actions.insertColumn(rundown.id, column)),
    });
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

  const colSpan = visibleColumns.length + 6;

  const headerCell = "bg-surface px-2 pt-2 pb-2.5 text-left text-xs font-medium whitespace-nowrap text-muted";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface">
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
          <HeaderStat label="Over / under">
            <div className="flex items-baseline gap-4">
              <OverUnder label="Show" value={liveOverUnder} title="How far the live show is running over or under" />
              <OverUnder label="End" value={overUnder} title={overUnder == null ? "Set a start and target end" : "Planned end minus target end"} />
            </div>
          </HeaderStat>
          <HeaderStat label="Time of day">
            <TimeOfDay timeZone={timeZone} />
          </HeaderStat>
        </dl>

        <div className="flex shrink-0 items-center gap-2">
          {editable ? <LiveNav rundownId={rundown.id} current="edit" /> : <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs text-muted">View only</span>}
          <ViewsMenu rundownId={rundown.id} />
          <ThemeToggle />
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 text-sm">
        <TimeField label="Start" value={rundown.scheduled_start} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("scheduled_start", v)} />
        <TimeField label="Target end" value={rundown.target_end} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("target_end", v)} />
        <span className="text-xs text-faint">{timeZone}</span>
        {editable && <FormatBar />}
        <SearchBox inputRef={searchRef} value={query} onChange={setQuery} matches={q ? matchCount : null} />

        {selected && (
          <SelectionPill
            onClear={() => setSelectedId(null)}
            menu={(done) => <RowActionsMenu item={selected} canFix={timings[selectedIndex]?.plannedStart != null && selected.kind === "item"} actions={rowActions(selected, selectedIndex)} onDone={done} />}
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
        <div className="fixed top-32 right-4 z-40 animate-pop-in">
          <ColumnManager columns={columns} editable={editable} onAdd={addColumn} onPatch={patchColumn} onDelete={deleteColumn} onMove={moveColumn} onClose={() => setShowColumns(false)} />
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
                    const gap = item.kind === "item" && !item.floated && item.hard_start != null ? timings[index]?.gapSeconds : null;
                    return (
                      <Fragment key={item.id}>
                      {cardTop && k > 0 && <CardGap colSpan={colSpan} />}
                      {gap != null && gap !== 0 && !cardTop && <GapRow seconds={gap} colSpan={colSpan} />}
                      <Row
                        item={item}
                        index={index}
                        number={numbers[index]!}
                        timing={timings[index]!}
                        segmentTotal={segments.get(item.id)}
                        columns={visibleColumns}
                        editable={editable}
                        timeZone={timeZone}
                        isLive={item.id === liveNow?.current_item_id}
                        selected={item.id === selectedId}
                        fresh={fresh.has(item.id)}
                        collapsed={isSegment ? collapsed.has(item.id) : null}
                        hiddenCount={isSegment ? (groups.children.get(item.id)?.length ?? 0) : 0}
                        cardTop={cardTop}
                        cardBottom={cardBottom}
                        lengthShare={groups.share[index] ?? null}
                        barColor={groups.color[index] ?? "var(--faint)"}
                        onToggleCollapse={() => toggleCollapse(item.id)}
                        onSelect={() => setSelectedId(item.id)}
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
export function rowNumbers(items: Pick<EditorItem, "kind">[]): string[] {
  let top = 0;
  let inTop = 0;
  return items.map((item) => {
    if (item.kind === "header") {
      top += 1;
      inTop = 0;
      return String(top);
    }
    inTop += 1;
    return top ? `${top}.${inTop}` : String(inTop);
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

function ViewsMenu({ rundownId }: { rundownId: string }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={buttonStyles.secondary}>
        Views ▾
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <div className="w-64">
          {VIEW_LINKS.map(([path, label, hint]) => (
            <Link key={path} href={`/r/${rundownId}/${path}`} className="block rounded-md px-3 py-2 hover:bg-surface-3">
              <span className="block text-sm font-medium">{label}</span>
              <span className="block text-xs text-muted">{hint}</span>
            </Link>
          ))}
        </div>
      </Popover>
    </>
  );
}

function SelectionPill({ onClear, menu, editable }: { onClear: () => void; menu: (done: () => void) => ReactNode; editable: boolean }) {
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
        <span className="flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">1</span>
        row selected ▾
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

/** Bold, italic, underline, text color and highlight for the cell being edited, like Shoflo's toolbar. */
function FormatBar() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const update = () => setActive(activeRichCell() != null);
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
  return (
    <div role="toolbar" aria-label="Text formatting" title={active ? undefined : "Click into a cell to format text"} className="flex items-center gap-0.5 rounded-full border border-line bg-bg px-1.5 py-0.5">
      <button type="button" className={`${btn} font-bold`} disabled={!active} onMouseDown={keep} onClick={() => apply("bold")} aria-label="Bold (⌘B)" title="Bold (⌘B)">
        B
      </button>
      <button type="button" className={`${btn} italic`} disabled={!active} onMouseDown={keep} onClick={() => apply("italic")} aria-label="Italic (⌘I)" title="Italic (⌘I)">
        I
      </button>
      <button type="button" className={`${btn} underline underline-offset-2`} disabled={!active} onMouseDown={keep} onClick={() => apply("underline")} aria-label="Underline (⌘U)" title="Underline (⌘U)">
        U
      </button>
      <span className="mx-1 h-4 w-px bg-line" />
      <ColorPicker kind="color" disabled={!active} onPick={(c) => apply({ color: c })} />
      <ColorPicker kind="highlight" disabled={!active} onPick={(c) => apply({ highlight: c })} />
      <button type="button" className={btn} disabled={!active} onMouseDown={keep} onClick={() => apply("clear")} aria-label="Clear formatting" title="Clear formatting">
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M4 3h9M8.5 3L6 13M3 13h5M11 10l4 4M15 10l-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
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

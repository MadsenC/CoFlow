"use client";

// The rundown editor: a spreadsheet-style grid with drag-to-reorder rows, custom columns,
// durations, planned (and, when live, projected) start times, total runtime and over/under.
// Every change is applied locally first, saved as a single-row write, and rolled back on error.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import * as actions from "@/app/r/[rundownId]/actions";
import type { ActionResult } from "@/app/r/[rundownId]/actions";
import { LiveNav } from "@/components/live/LiveNav";
import { Button, buttonStyles } from "@/components/ui";
import type { ColumnType, Json } from "@/lib/database.types";
import { positionBetween } from "@/lib/ordering";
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
  utcToZonedInput,
  zonedInputToUtc,
  type ItemTiming,
  type LiveState,
} from "@/lib/timing";
import { SelectCell, TextCell, focusCell } from "./cells";
import { ColumnManager } from "./column-manager";
import { verticalOnly } from "./dnd";
import {
  cellsOf,
  dropdownOptions,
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
  timeZone: string;
  editable: boolean;
};

type Undo = { label: string; run: () => void };

// Pages other workstreams add under /r/[id]: show views, show calling and sharing.
const VIEW_LINKS = [
  ["follow", "Follow", "Read-only rundown that tracks the live cue"],
  ["timer", "Speaker timer", "Big countdown for talent"],
  ["display", "Display", "Now and next for confidence monitors"],
  ["print", "Print / PDF", "Paper copy of the rundown"],
] as const;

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

function signed(seconds: number) {
  return seconds > 0 ? `+${formatDuration(seconds)}` : formatDuration(seconds);
}

function overUnderClass(seconds: number) {
  return seconds > 0 ? "text-live" : seconds < 0 ? "text-ok" : "text-fg";
}

export function RundownEditor({ initial, live, projectHref, projectName, timeZone, editable }: Props) {
  const [state, dispatch] = useReducer(editorReducer, initial, (s) => editorReducer(s, { type: "reset", state: s }));
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  // Cell to focus once a newly inserted row has rendered.
  const pendingFocus = useRef<{ row: number; col: string } | null>(null);
  const now = useNow(live != null);

  const { rundown, items, columns } = state;
  const visibleColumns = columns.filter((c) => !c.hidden);
  const start = rundown.scheduled_start ? Date.parse(rundown.scheduled_start) : null;
  const target = rundown.target_end ? Date.parse(rundown.target_end) : null;
  const liveNow = live && now > 0 ? live : null;

  const timings = useMemo(() => computeTimings(items, start, liveNow, now), [items, start, liveNow, now]);
  const segments = useMemo(() => segmentDurations(items), [items]);
  const total = totalDurationSeconds(items);
  const end = plannedEnd(items, start);
  const overUnder = plannedOverUnderSeconds(items, start, target);
  const liveOverUnder = liveNow ? liveOverUnderSeconds(items, liveNow, now) : null;
  const overUnderValue = liveOverUnder ?? overUnder;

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
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, item[k as keyof ItemPatch]])) as ItemPatch;
    commit({ type: "item/patch", id: item.id, patch }, { type: "item/patch", id: item.id, patch: before }, () =>
      actions.updateItem(item.id, patch),
    );
  }

  function setCell(item: EditorItem, columnId: string, value: Json | null) {
    const before = cellsOf(item)[columnId] ?? null;
    commit(
      { type: "item/cell", id: item.id, columnId, value },
      { type: "item/cell", id: item.id, columnId, value: before },
      () => actions.setCell(item.id, columnId, value),
    );
  }

  function insertItem(afterIndex: number, kind: "item" | "header") {
    const item: EditorItem = {
      id: crypto.randomUUID(),
      position: positionAfterIndex(items, afterIndex),
      kind,
      title: "",
      duration_seconds: 0,
      notes: "",
      cells: {},
    };
    commit({ type: "item/upsert", item }, { type: "item/delete", id: item.id }, () =>
      actions.insertItem(rundown.id, { id: item.id, position: item.position, kind }),
    );
    pendingFocus.current = { row: afterIndex + 1, col: "title" };
  }

  function deleteItem(item: EditorItem) {
    commit({ type: "item/delete", id: item.id }, { type: "item/upsert", item }, () => actions.deleteItem(item.id));
    setUndo({
      label: `Deleted “${item.title || (item.kind === "header" ? "segment" : "row")}”.`,
      run: () => commit({ type: "item/upsert", item }, { type: "item/delete", id: item.id }, () => actions.insertItem(rundown.id, item)),
    });
  }

  function moveItem(from: number, to: number) {
    const position = positionForMove(items, from, to);
    if (position) patchItem(items[from], { position });
  }

  // --- Columns -------------------------------------------------------------------------
  function addColumn(name: string, type: ColumnType) {
    const column: EditorColumn = {
      id: crypto.randomUUID(),
      name,
      type,
      options: [],
      width: 160,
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
      run: () =>
        commit({ type: "column/upsert", column }, { type: "column/delete", id: column.id }, () => actions.insertColumn(rundown.id, column)),
    });
  }

  function moveColumn(from: number, to: number) {
    const position = positionForMove(columns, from, to);
    if (position) patchColumn(columns[from].id, { position });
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

  const rowProps = { visibleColumns, editable, timeZone, liveItemId: liveNow?.current_item_id ?? null, segments, patchItem, setCell, insertItem, deleteItem };
  const numbers = rowNumbers(items);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line bg-surface px-4">
        <Link href={projectHref} aria-label={`Back to ${projectName}`} className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-muted hover:border-accent hover:text-accent">
          ←
        </Link>
        <div className="min-w-0 flex-1">
          <Link href={projectHref} className="block truncate text-xs text-muted hover:text-fg">
            {projectName}
          </Link>
          <input
            key={rundown.name}
            aria-label="Rundown name"
            defaultValue={rundown.name}
            disabled={!editable}
            maxLength={200}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (!name) e.target.value = rundown.name;
              else if (name !== rundown.name)
                commit(
                  { type: "rundown/patch", patch: { name } },
                  { type: "rundown/patch", patch: { name: rundown.name } },
                  () => actions.updateRundown(rundown.id, { name }),
                );
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="-ml-1 w-full max-w-xl truncate rounded bg-transparent px-1 font-semibold text-accent outline-none focus:ring-2 focus:ring-accent/40"
          />
        </div>

        <dl className="hidden items-center gap-6 lg:flex">
          <HeaderStat label="Planned">
            <dl className="grid grid-cols-[auto_auto] gap-x-2 font-mono text-[11px] leading-tight tabular-nums">
              <dt className="text-muted">Start</dt>
              <dd>{start == null ? "—" : formatClock(start, timeZone)}</dd>
              <dt className="text-muted">Dur</dt>
              <dd>{formatDuration(total)}</dd>
              <dt className="text-muted">End</dt>
              <dd>{end == null ? "—" : formatClock(end, timeZone)}</dd>
            </dl>
          </HeaderStat>
          <HeaderStat label={liveOverUnder != null ? "Over / under (live)" : "Over / under"} title={overUnder == null ? "Set a scheduled start and target end" : "Planned end minus target end"}>
            <span className={`font-mono text-lg font-semibold tabular-nums ${overUnderValue == null ? "text-muted" : overUnderClass(overUnderValue)}`}>
              {overUnderValue == null ? "—" : signed(overUnderValue)}
            </span>
          </HeaderStat>
          <HeaderStat label="Time of day">
            <TimeOfDay timeZone={timeZone} />
          </HeaderStat>
        </dl>

        <div className="flex shrink-0 items-center gap-2">
          {editable ? <LiveNav rundownId={rundown.id} current="edit" /> : <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs text-muted">View only</span>}
          <details className="relative">
            <summary className={`${buttonStyles.secondary} cursor-pointer list-none`}>Views ▾</summary>
            <div className="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-line-strong bg-surface-2 p-1 shadow-2xl shadow-black/50">
              {VIEW_LINKS.map(([path, label, hint]) => (
                <Link key={path} href={`/r/${rundown.id}/${path}`} className="block rounded-md px-3 py-2 hover:bg-surface-3">
                  <span className="block text-sm">{label}</span>
                  <span className="block text-xs text-muted">{hint}</span>
                </Link>
              ))}
            </div>
          </details>
          <button type="button" onClick={() => setShowColumns((s) => !s)} aria-expanded={showColumns} className={buttonStyles.secondary}>
            Columns
          </button>
        </div>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-bg px-4 py-2 text-sm">
        <TimeField label="Start" value={rundown.scheduled_start} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("scheduled_start", v)} />
        <TimeField label="Target end" value={rundown.target_end} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("target_end", v)} />
        <span className="text-xs text-faint">{timeZone}</span>
        {(error || undo) && (
          <div role="status" className="flex items-center gap-2">
            {error && <span className="rounded-md bg-live/10 px-3 py-1 text-live">{error}</span>}
            {undo && (
              <span className="rounded-md bg-surface-3 px-3 py-1">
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
        {editable && (
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="secondary" className="py-1.5" onClick={() => insertItem(items.length - 1, "header")}>
              + Segment
            </Button>
            <Button type="button" className="py-1.5" onClick={() => insertItem(items.length - 1, "item")}>
              + Item
            </Button>
          </div>
        )}
      </div>

      {showColumns && (
        <div className="fixed top-28 right-4 z-30">
          <ColumnManager
            columns={columns}
            editable={editable}
            onAdd={addColumn}
            onPatch={patchColumn}
            onDelete={deleteColumn}
            onMove={moveColumn}
            onClose={() => setShowColumns(false)}
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <DndContext id="rundown-rows" sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
          <table className="w-full min-w-max table-fixed border-separate border-spacing-0 text-sm">
            <colgroup>
              <col className="w-7" />
              <col className="w-14" />
              <col className="w-28" />
              <col className="w-80" />
              <col className="w-24" />
              {visibleColumns.map((c) => (
                <col key={c.id} style={{ width: c.width }} />
              ))}
              <col className="w-64" />
              <col className="w-24" />
            </colgroup>
            <thead className="sticky top-0 z-20 bg-surface text-left text-xs font-medium text-muted">
              <tr className="[&>th]:border-b [&>th]:border-line-strong [&>th]:px-2 [&>th]:py-2.5">
                <th />
                <th />
                <th>
                  <ColIcon>◷</ColIcon>Start
                </th>
                <th>
                  <ColIcon>≡</ColIcon>Title
                </th>
                <th>
                  <ColIcon>⏱</ColIcon>Duration
                </th>
                {visibleColumns.map((c) => (
                  <th key={c.id} className="truncate" title={c.name}>
                    <ColIcon>{COLUMN_ICONS[c.type] ?? "≡"}</ColIcon>
                    {c.name}
                  </th>
                ))}
                <th>
                  <ColIcon>✎</ColIcon>Notes
                </th>
                <th />
              </tr>
            </thead>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {items.map((item, index) => (
                  <Row key={item.id} item={item} index={index} number={numbers[index]!} timing={timings[index]} {...rowProps} />
                ))}
              </tbody>
            </SortableContext>
          </table>
        </DndContext>
        {items.length === 0 && (
          <div className="mx-auto mt-16 max-w-md text-center">
            <h2 className="text-lg font-semibold">An empty rundown</h2>
            <p className="mt-1 text-sm text-muted">Add a segment for each block of the show, then items inside it. Durations add up and start times fill in automatically.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Row labels like Shoflo-style outlines: segments are 1, 2, 3; items inside them 2.1, 2.2. */
function rowNumbers(items: EditorItem[]): string[] {
  let segment = 0;
  let inSegment = 0;
  return items.map((item) => {
    if (item.kind === "header") {
      segment += 1;
      inSegment = 0;
      return String(segment);
    }
    inSegment += 1;
    return segment ? `${segment}.${inSegment}` : String(inSegment);
  });
}

const COLUMN_ICONS: Partial<Record<ColumnType, string>> = { text: "≡", number: "#", dropdown: "▾", time: "◷" };

function ColIcon({ children }: { children: string }) {
  return (
    <span className="mr-1.5 inline-block w-3 text-center text-faint" aria-hidden>
      {children}
    </span>
  );
}

function HeaderStat({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div title={title} className="border-l border-line pl-4 first:border-l-0">
      <dt className="text-[10px] font-semibold tracking-widest text-faint uppercase">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function TimeOfDay({ timeZone }: { timeZone: string }) {
  const now = useNow(true);
  return <span className="font-mono text-lg font-semibold tabular-nums">{now ? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now) : "--:--:--"}</span>;
}

function TimeField({
  label,
  value,
  timeZone,
  disabled,
  onCommit,
}: {
  label: string;
  value: string | null;
  timeZone: string;
  disabled: boolean;
  onCommit: (local: string) => void;
}) {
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
        className="rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs text-fg focus:border-accent focus:outline-none"
      />
    </label>
  );
}

type RowProps = {
  item: EditorItem;
  index: number;
  number: string;
  timing: ItemTiming;
  visibleColumns: EditorColumn[];
  editable: boolean;
  timeZone: string;
  liveItemId: string | null;
  segments: Map<string, number>;
  patchItem: (item: EditorItem, patch: ItemPatch) => void;
  setCell: (item: EditorItem, columnId: string, value: Json | null) => void;
  insertItem: (afterIndex: number, kind: "item" | "header") => void;
  deleteItem: (item: EditorItem) => void;
};

function Row({ item, index, number, timing, visibleColumns, editable, timeZone, liveItemId, segments, patchItem, setCell, insertItem, deleteItem }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !editable });
  const isHeader = item.kind === "header";
  const isLive = item.id === liveItemId;
  const label = item.title || (isHeader ? "segment" : `row ${index + 1}`);
  const cells = cellsOf(item);
  const showProjected = timing.projectedStart != null && timing.plannedStart != null && Math.abs(timing.projectedStart - timing.plannedStart) >= 1000;

  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group [&>td]:border-b ${isHeader ? "align-middle bg-surface-3 [&>td]:border-line-strong" : isLive ? "align-top bg-live/10 [&>td]:border-live/30" : "align-top bg-bg hover:bg-surface/60 [&>td]:border-line"} ${isDragging ? "relative z-10 shadow-2xl shadow-black/60" : ""}`}
    >
      <td className="px-1 py-1.5 text-center">
        {editable && (
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Move ${label}`}
            className="cursor-grab touch-none text-transparent group-hover:text-faint hover:!text-accent"
          >
            ⠿
          </button>
        )}
      </td>
      <td className={`relative px-2 font-semibold tabular-nums ${isHeader ? "py-2.5 text-base text-accent" : "py-1.5 text-sm text-muted"}`}>
        {isLive && <span className="absolute inset-y-0 left-0 w-1 bg-live" aria-hidden />}
        {number}
      </td>
      <td className={`px-2 font-mono text-xs tabular-nums ${isHeader ? "py-3 text-muted" : "py-2"}`}>
        {timing.plannedStart == null ? (
          <span className="text-muted" title="Offset from show start">
            +{formatDuration(timing.offsetSeconds)}
          </span>
        ) : (
          formatClock(timing.plannedStart, timeZone)
        )}
        {isHeader && timing.plannedStart != null && (
          <div className="text-faint">→ {formatClock(timing.plannedStart + (segments.get(item.id) ?? 0) * 1000, timeZone)}</div>
        )}
        {showProjected && (
          <div className={timing.projectedStart! > timing.plannedStart! ? "text-live" : "text-ok"} title="Projected start">
            {formatClock(timing.projectedStart!, timeZone)}
          </div>
        )}
      </td>
      <td>
        <TextCell
          value={item.title}
          row={index}
          col="title"
          label={`Title of ${label}`}
          placeholder={isHeader ? "Segment" : "Untitled"}
          disabled={!editable}
          className={isHeader ? "text-base font-bold tracking-wide uppercase" : ""}
          onCommit={(title) => patchItem(item, { title })}
        />
      </td>
      <td className="font-mono tabular-nums">
        {isHeader ? (
          <span className="m-1.5 inline-flex flex-col rounded-md bg-bg/60 px-2 py-0.5 text-center" title="Segment total">
            <span className="text-[9px] font-semibold tracking-widest text-faint uppercase">Total</span>
            <span className="text-xs font-semibold">{formatDuration(segments.get(item.id) ?? 0)}</span>
          </span>
        ) : (
          <TextCell
            value={formatDuration(item.duration_seconds)}
            row={index}
            col="duration"
            label={`Duration of ${label}`}
            disabled={!editable}
            onCommit={(text) => {
              const seconds = parseDuration(text);
              if (seconds == null) return false;
              if (seconds !== item.duration_seconds) patchItem(item, { duration_seconds: seconds });
            }}
          />
        )}
      </td>
      {visibleColumns.map((c) => (
        <td key={c.id} className={isHeader ? "" : undefined}>
          {!isHeader && <CustomCell column={c} value={cells[c.id]} row={index} label={`${c.name} for ${label}`} disabled={!editable} onCommit={(v) => setCell(item, c.id, v)} />}
        </td>
      ))}
      <td>
        {!isHeader && (
          <TextCell value={item.notes} row={index} col="notes" label={`Notes for ${label}`} disabled={!editable} onCommit={(notes) => patchItem(item, { notes })} />
        )}
      </td>
      <td className="px-1 py-1.5 text-right whitespace-nowrap opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        {editable && (
          <>
            <RowButton label={`Insert item below ${label}`} onClick={() => insertItem(index, "item")}>
              +
            </RowButton>
            <RowButton label={`Insert segment header below ${label}`} onClick={() => insertItem(index, "header")}>
              §
            </RowButton>
            <RowButton label={`Delete ${label}`} onClick={() => deleteItem(item)} danger>
              ✕
            </RowButton>
          </>
        )}
      </td>
    </tr>
  );
}

function RowButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`rounded px-1.5 text-faint hover:bg-surface-3 ${danger ? "hover:text-live" : "hover:text-fg"}`}
    >
      {children}
    </button>
  );
}

function CustomCell({
  column,
  value,
  row,
  label,
  disabled,
  onCommit,
}: {
  column: EditorColumn;
  value: Json | undefined;
  row: number;
  label: string;
  disabled: boolean;
  onCommit: (value: Json | null) => void;
}) {
  const text = value == null ? "" : String(value);
  if (column.type === "dropdown")
    return <SelectCell value={text} options={dropdownOptions(column)} row={row} col={column.id} label={label} disabled={disabled} onCommit={(v) => onCommit(v || null)} />;
  return (
    <TextCell
      value={text}
      row={row}
      col={column.id}
      label={label}
      disabled={disabled}
      type={column.type === "number" ? "number" : column.type === "time" ? "time" : "text"}
      onCommit={(v) => {
        const trimmed = v.trim();
        if (!trimmed) return onCommit(null);
        if (column.type === "number") {
          const n = Number(trimmed);
          if (!Number.isFinite(n)) return false;
          return onCommit(n);
        }
        onCommit(trimmed);
      }}
    />
  );
}

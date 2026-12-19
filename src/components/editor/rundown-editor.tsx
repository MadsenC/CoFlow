"use client";

// The rundown editor: a spreadsheet-style grid with drag-to-reorder rows, custom columns,
// durations, planned (and, when live, projected) start times, total runtime and over/under.
// Every change is applied locally first, saved as a single-row write, and rolled back on error.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import * as actions from "@/app/r/[rundownId]/actions";
import type { ActionResult } from "@/app/r/[rundownId]/actions";
import { Button } from "@/components/ui";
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

const secondaryButton = "rounded-md bg-white px-3 py-2 text-sm font-medium text-neutral-900 ring-1 ring-neutral-300 hover:bg-neutral-50";

// Pages other workstreams add under /r/[id]: show views, show calling and sharing.
const VIEW_LINKS = [
  ["follow", "Follow"],
  ["timer", "Timer"],
  ["display", "Display"],
  ["print", "Print"],
] as const;
const EDITOR_LINKS = [
  ["call", "Call show"],
  ["share", "Share"],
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
  return seconds > 0 ? "text-red-600" : seconds < 0 ? "text-emerald-600" : "text-neutral-900";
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
  let itemNumber = 0;

  return (
    <main className="w-full px-6 py-6">
      <Link href={projectHref} className="text-sm text-neutral-500 hover:text-neutral-900">
        ← {projectName}
      </Link>

      <header className="mt-2 mb-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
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
            className="w-full rounded-md bg-transparent px-1 text-2xl font-semibold tracking-tight outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
            <TimeField label="Scheduled start" value={rundown.scheduled_start} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("scheduled_start", v)} />
            <TimeField label="Target end" value={rundown.target_end} timeZone={timeZone} disabled={!editable} onCommit={(v) => patchRundownTime("target_end", v)} />
            <span className="text-xs text-neutral-500">Times in {timeZone}</span>
          </div>
        </div>

        <dl className="flex gap-6 text-sm">
          <Stat label="Runtime" value={formatDuration(total)} />
          <Stat label="Planned end" value={end == null ? "—" : formatClock(end, timeZone)} />
          <Stat
            label="Over/under"
            value={overUnder == null ? "—" : signed(overUnder)}
            className={overUnder == null ? "" : overUnderClass(overUnder)}
            title={overUnder == null ? "Set a scheduled start and target end" : "Planned end minus target end"}
          />
          {liveOverUnder != null && <Stat label="Live" value={signed(liveOverUnder)} className={overUnderClass(liveOverUnder)} />}
        </dl>
      </header>

      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => setShowColumns((s) => !s)} aria-expanded={showColumns} className={secondaryButton}>
          Columns
        </button>
        {!editable && <span className="text-sm text-neutral-500">View only</span>}
        <nav aria-label="Rundown pages" className="ml-auto flex flex-wrap gap-1 text-sm">
          {(editable ? [...VIEW_LINKS, ...EDITOR_LINKS] : VIEW_LINKS).map(([path, label]) => (
            <Link key={path} href={`/r/${rundown.id}/${path}`} className="rounded-md px-2 py-1.5 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900">
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {(error || undo) && (
        <div role="status" className="mb-3 flex items-center gap-3 text-sm">
          {error && <span className="rounded-md bg-red-50 px-3 py-1.5 text-red-700">{error}</span>}
          {undo && (
            <span className="rounded-md bg-neutral-100 px-3 py-1.5">
              {undo.label}{" "}
              <button
                className="font-medium underline"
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

      {showColumns && (
        <div className="fixed top-20 right-6 z-30">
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

      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <DndContext id="rundown-rows" sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
          <table className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-8" />
              <col className="w-10" />
              <col className="w-28" />
              <col className="w-72" />
              <col className="w-24" />
              {visibleColumns.map((c) => (
                <col key={c.id} style={{ width: c.width }} />
              ))}
              <col className="w-64" />
              <col className="w-24" />
            </colgroup>
            <thead className="bg-neutral-50 text-left text-xs font-medium tracking-wide text-neutral-500 uppercase">
              <tr className="border-b border-neutral-200">
                <th />
                <th className="px-2 py-2">#</th>
                <th className="px-2 py-2">Start</th>
                <th className="px-2 py-2">Title</th>
                <th className="px-2 py-2">Duration</th>
                {visibleColumns.map((c) => (
                  <th key={c.id} className="truncate px-2 py-2" title={c.name}>
                    {c.name}
                  </th>
                ))}
                <th className="px-2 py-2">Notes</th>
                <th />
              </tr>
            </thead>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {items.map((item, index) => (
                  <Row key={item.id} item={item} index={index} number={item.kind === "item" ? ++itemNumber : null} timing={timings[index]} {...rowProps} />
                ))}
              </tbody>
            </SortableContext>
          </table>
        </DndContext>
        {items.length === 0 && <p className="px-4 py-6 text-sm text-neutral-500">No rows yet. Add an item or a segment header to start the show.</p>}
      </div>

      {editable && (
        <div className="mt-3 flex gap-2">
          <Button type="button" onClick={() => insertItem(items.length - 1, "item")}>
            + Item
          </Button>
          <button type="button" onClick={() => insertItem(items.length - 1, "header")} className={secondaryButton}>
            + Segment header
          </button>
        </div>
      )}
    </main>
  );
}

function Stat({ label, value, className = "", title }: { label: string; value: string; className?: string; title?: string }) {
  return (
    <div title={title}>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className={`font-mono text-lg tabular-nums ${className}`}>{value}</dd>
    </div>
  );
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
      <span className="text-neutral-500">{label}</span>
      <input
        key={local}
        type="datetime-local"
        defaultValue={local}
        disabled={disabled}
        onBlur={(e) => e.target.value !== local && onCommit(e.target.value)}
        className="rounded-md border border-neutral-300 px-2 py-1"
      />
    </label>
  );
}

type RowProps = {
  item: EditorItem;
  index: number;
  number: number | null;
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
      className={`group border-b border-neutral-100 align-top ${isHeader ? "bg-neutral-100 font-semibold" : isLive ? "bg-amber-50" : "bg-white"} ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <td className="px-1 py-1.5 text-center">
        {editable && (
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Move ${label}`}
            className="cursor-grab touch-none text-neutral-300 group-hover:text-neutral-500"
          >
            ⠿
          </button>
        )}
      </td>
      <td className="px-2 py-1.5 font-mono text-xs text-neutral-400 tabular-nums">{number ?? ""}</td>
      <td className="px-2 py-1.5 font-mono text-xs tabular-nums">
        {timing.plannedStart == null ? (
          <span className="text-neutral-500" title="Offset from show start">
            +{formatDuration(timing.offsetSeconds)}
          </span>
        ) : (
          formatClock(timing.plannedStart, timeZone)
        )}
        {showProjected && (
          <div className={timing.projectedStart! > timing.plannedStart! ? "text-red-600" : "text-emerald-600"} title="Projected start">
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
          onCommit={(title) => patchItem(item, { title })}
        />
      </td>
      <td className="font-mono tabular-nums">
        {isHeader ? (
          <span className="block px-2 py-1.5 text-xs font-normal text-neutral-500" title="Segment total">
            {formatDuration(segments.get(item.id) ?? 0)}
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
      className={`rounded px-1.5 text-neutral-400 hover:bg-neutral-100 ${danger ? "hover:text-red-600" : "hover:text-neutral-900"}`}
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

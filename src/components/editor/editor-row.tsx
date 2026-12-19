"use client";

// One rundown row, its actions menu and the small popover they share with the toolbar.
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { CellStyles, Json, RowColor } from "@/lib/database.types";
import { formatClock, formatDuration, parseDuration, withClockTime, type ItemTiming } from "@/lib/timing";
import { SelectCell, TextCell } from "./cells";
import { cellsOf, dropdownOptions, type EditorColumn, type EditorItem, type ItemPatch } from "./rundown-state";

// Inputs don't inherit text-align by default; cell alignment is set on the wrapper.
const ALIGN_INHERIT = "[&_input]:[text-align:inherit] [&_textarea]:[text-align:inherit]";

/** Fill and alignment for one cell ("title", "notes" or a column id). */
export function cellStyleFor(item: Pick<EditorItem, "cell_styles">, key: string): CSSProperties | undefined {
  const all = item.cell_styles && typeof item.cell_styles === "object" && !Array.isArray(item.cell_styles) ? (item.cell_styles as CellStyles) : null;
  const st = all?.[key];
  if (!st) return undefined;
  const out: CSSProperties = {};
  if (st.fill && ROW_COLORS[st.fill]) out.backgroundColor = `color-mix(in srgb, ${ROW_COLORS[st.fill].hex} 22%, transparent)`;
  if (st.align) out.textAlign = st.align;
  return out;
}

export const ROW_COLORS: Record<RowColor, { label: string; hex: string; ink: string }> = {
  red: { label: "Red", hex: "#e5484d", ink: "#ffffff" },
  orange: { label: "Orange", hex: "#f76b15", ink: "#ffffff" },
  yellow: { label: "Yellow", hex: "#ffc53d", ink: "#1c1917" },
  green: { label: "Green", hex: "#30a46c", ink: "#ffffff" },
  blue: { label: "Blue", hex: "#0090ff", ink: "#ffffff" },
  purple: { label: "Purple", hex: "#8e4ec6", ink: "#ffffff" },
  gray: { label: "Gray", hex: "#6f6e77", ink: "#ffffff" },
};

/** Row background as an opaque color, so sticky cells can paint it without showing what scrolls under them. */
function rowStyle(item: EditorItem, selected: boolean, isLive: boolean): CSSProperties {
  const isBand = item.kind === "header";
  const color = item.color ? ROW_COLORS[item.color] : null;
  let bg: string;
  let fg: string | undefined;
  if (isBand && item.title_row) {
    bg = "var(--fg)";
    fg = "var(--bg)";
  } else if (isBand && color) {
    // Segments get a soft tint of their color with readable, darker ink.
    bg = `color-mix(in oklab, ${color.hex} 14%, var(--bg))`;
    fg = `color-mix(in oklab, ${color.hex} 62%, var(--fg))`;
  } else if (isBand) {
    bg = "var(--surface-2)";
  } else if (color) {
    bg = `color-mix(in oklab, ${color.hex} 18%, var(--bg))`;
  } else {
    bg = "var(--bg)";
  }
  if (isLive) bg = `color-mix(in oklab, var(--live) 16%, ${bg})`;
  if (selected) bg = `color-mix(in oklab, var(--accent) ${isBand && item.title_row ? 22 : 12}%, ${bg})`;
  return { "--row-bg": bg, color: fg } as CSSProperties;
}

export type RowActions = {
  insert: (where: "above" | "below", kind: "item" | "header", titleRow?: boolean) => void;
  duplicate: () => void;
  copy: () => void;
  cut: () => void;
  paste: (() => void) | null;
  patch: (patch: ItemPatch) => void;
  /** Archive the row (a segment takes its rows with it). */
  remove: () => void;
  /** Segments only: remove the segment band and keep its rows. */
  ungroup?: () => void;
};

export type RowProps = {
  item: EditorItem;
  index: number;
  number: string;
  timing: ItemTiming;
  segmentTotal: number | undefined;
  columns: EditorColumn[];
  editable: boolean;
  timeZone: string;
  /** The rundown's scheduled start, ms: the date used when a start time is typed into an unanchored row. */
  rundownStart: number | null;
  isLive: boolean;
  selected: boolean;
  fresh: boolean;
  collapsed: boolean | null;
  /** Rows tucked away while this segment is collapsed. */
  hiddenCount: number;
  /** Where the row sits in its card: rounded corners and outer borders go on the first and last rows. */
  cardTop: boolean;
  cardBottom: boolean;
  /** Length relative to the longest item in its segment (0–1), drawn as a small bar. */
  lengthShare: number | null;
  barColor: string;
  /** The row sits in a floated segment. */
  groupFloated: boolean;
  /** This person's private note, or undefined when the column is turned off. */
  privateNote: string | undefined;
  onPrivateNote: (body: string) => void;
  onToggleCollapse: () => void;
  onSelect: (mods?: { shift: boolean; toggle: boolean }) => void;
  /** Right-click: open the row menu at the pointer. */
  onContextMenu?: (x: number, y: number) => void;
  patchItem: (item: EditorItem, patch: ItemPatch) => void;
  setCell: (item: EditorItem, columnId: string, value: Json | null) => void;
  actions: RowActions;
};

export function Row({
  item,
  index,
  number,
  timing,
  segmentTotal,
  columns,
  editable,
  timeZone,
  rundownStart,
  isLive,
  selected,
  fresh,
  collapsed,
  hiddenCount,
  cardTop,
  cardBottom,
  lengthShare,
  barColor,
  groupFloated,
  privateNote,
  onPrivateNote,
  onToggleCollapse,
  onSelect,
  onContextMenu,
  patchItem,
  setCell,
  actions,
}: RowProps) {
  const isBand = item.kind === "header";
  const isTitle = isBand && Boolean(item.title_row);
  const locked = Boolean(item.locked);
  const canEdit = editable && !locked;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !canEdit });
  const label = item.title || (isTitle ? "title" : isBand ? "segment" : `row ${number}`);
  const cells = cellsOf(item);
  const isHard = !isTitle && !item.floated && item.hard_start != null;
  const showProjected = !item.floated && timing.projectedStart != null && timing.plannedStart != null && Math.abs(timing.projectedStart - timing.plannedStart) >= 1000;
  const pad = isTitle ? "py-4" : isBand ? "py-3" : "py-1";

  // Sticky cells need the row color painted on them; every cell shares it through --row-bg.
  // Each segment reads as a rounded card: the first row carries the top border and corners, the last the bottom ones.
  const cell = `border-b ${isTitle ? "border-transparent" : "border-line"} ${cardTop ? (isTitle ? "border-t border-t-transparent" : "border-t") : ""} bg-[var(--row-bg)] transition-colors duration-150 ${pad}`;
  const first = `border-l ${isTitle ? "border-l-transparent" : ""} ${cardTop ? "rounded-tl-2xl" : ""} ${cardBottom ? "rounded-bl-2xl" : ""}`;
  const last = `border-r ${isTitle ? "border-r-transparent" : ""} ${cardTop ? "rounded-tr-2xl" : ""} ${cardBottom ? "rounded-br-2xl" : ""}`;
  const stickyNumber = `sticky left-0 z-10 ${cell} ${first}`;
  const stickyTitle = `sticky left-16 z-10 ${cell}`;
  const dot = item.color ? ROW_COLORS[item.color].hex : "var(--faint)";

  return (
    <tr
      ref={setNodeRef}
      data-row={item.id}
      style={{ ...rowStyle(item, selected, isLive), transform: CSS.Translate.toString(transform), transition }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (!(e.target as HTMLElement).closest("input,textarea,select,button")) onSelect({ shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey });
      }}
      onMouseDownCapture={(e) => {
        // A right-click shouldn't put a cell into edit mode (that would swap in the browser menu).
        if (e.button !== 2 || !onContextMenu) return;
        const field = (e.target as HTMLElement).closest("input,textarea,select");
        if (!field || field !== document.activeElement) e.preventDefault();
      }}
      onContextMenu={(e) => {
        // Keep the browser menu (copy, paste, spelling) while typing in a cell.
        const t = e.target as HTMLElement;
        if (!onContextMenu || (t.closest("input,textarea") && t === document.activeElement)) return;
        e.preventDefault();
        onContextMenu(e.clientX, e.clientY);
      }}
      className={`group ${isBand ? "align-middle" : "align-top"} ${item.hidden ? "opacity-45" : ""} ${fresh ? "animate-row-in" : ""} ${
        isDragging ? "relative z-30 shadow-2xl shadow-black/25" : ""
      }`}
    >
      <td className={`${stickyNumber} px-1`}>
        <div className="flex items-start gap-0.5">
          {canEdit ? (
            <button
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={`Move ${label}`}
              className={`mt-1 cursor-grab touch-none rounded px-0.5 text-xs leading-6 opacity-0 transition-opacity group-hover:opacity-50 hover:!opacity-100 ${isBand ? "self-center" : ""}`}
            >
              ⠿
            </button>
          ) : (
            <span className="w-3.5" />
          )}
          <button
            type="button"
            onClick={(e) => onSelect({ shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey })}
            aria-label={`Select ${label}`}
            aria-pressed={selected}
            className={`mt-0.5 flex min-w-9 items-center justify-center gap-1 rounded-md px-1.5 font-semibold tabular-nums transition-colors ${
              isTitle ? "text-lg" : isBand ? "text-base" : "text-sm opacity-70"
            } ${selected ? "bg-accent text-accent-fg !opacity-100" : "hover:bg-black/5 dark:hover:bg-white/10"} ${isBand ? "self-center" : "leading-7"}`}
          >
            {number}
            {locked && <LockIcon />}
          </button>
          {isLive && <span className="absolute inset-y-1 left-0 w-1 rounded-r bg-live" aria-hidden />}
        </div>
      </td>

      <td className={`${stickyTitle} pr-1`}>
        <div className="flex items-start gap-1">
          {collapsed != null && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
              aria-expanded={!collapsed}
              className="mt-1 flex size-6 shrink-0 items-center justify-center self-center rounded-md transition-transform duration-200 hover:bg-black/10 dark:hover:bg-white/10"
              style={{ transform: collapsed ? "rotate(-90deg)" : undefined }}
            >
              <Chevron />
            </button>
          )}
          {isBand && !isTitle &&
            (canEdit ? (
              <SegmentColorButton item={item} label={label} dot={dot} onPick={(color) => patchItem(item, { color })} />
            ) : (
              <span className="size-2.5 shrink-0 self-center rounded-[3px]" style={{ background: dot }} aria-hidden />
            ))}
          <div className={`min-w-0 flex-1 rounded-md ${ALIGN_INHERIT}`} style={cellStyleFor(item, "title")}>
            <TextCell
              value={item.title}
              row={index}
              col="title"
              label={`Title of ${label}`}
              placeholder={isTitle ? "Title" : isBand ? "Segment" : "Untitled"}
              disabled={!canEdit}
              rich={!isBand}
              className={isTitle ? "text-xl font-bold tracking-tight" : isBand ? "text-[15px] font-bold" : "font-medium"}
              onCommit={(title) => patchItem(item, { title })}
            />
          </div>
          {collapsed && hiddenCount > 0 && (
            <button type="button" onClick={onToggleCollapse} className="shrink-0 self-center rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-medium opacity-80 transition hover:opacity-100 dark:bg-white/10">
              {hiddenCount} {hiddenCount === 1 ? "row" : "rows"}
            </button>
          )}
          {!isTitle && (item.floated || item.hidden || groupFloated) && (
            <span className={`flex shrink-0 gap-1 ${isBand ? "self-center" : "mt-1.5"}`}>
              {(item.floated || groupFloated) && <Badge>Floated</Badge>}
              {item.hidden && <Badge>Hidden</Badge>}
            </span>
          )}
        </div>
      </td>

      <td className={`${cell} px-2 font-mono text-xs tabular-nums`}>
        {isTitle || (!isBand && item.hide_time) ? null : item.floated || groupFloated ? (
          <span className="leading-8 opacity-50">—</span>
        ) : isHard ? (
          <div className={`-mx-2 flex ${isBand ? "items-center" : "items-start"}`}>
            <span className={`${isBand ? "" : "mt-2"} ml-1.5 text-[10px] text-accent`} title="Fixed start time" aria-hidden>
              ⊤
            </span>
            <TextCell
              value={formatClock(Date.parse(item.hard_start!), timeZone)}
              row={index}
              col="start"
              label={`Fixed start time of ${label}. Clear it to let the start follow.`}
              disabled={!canEdit}
              className="pl-1 font-semibold"
              onCommit={(text) => {
                if (!text.trim()) return patchItem(item, { hard_start: null });
                const ms = withClockTime(Date.parse(item.hard_start!), text, timeZone);
                if (ms == null) return false;
                const iso = new Date(ms).toISOString();
                if (iso !== new Date(item.hard_start!).toISOString()) patchItem(item, { hard_start: iso });
              }}
            />
          </div>
        ) : canEdit ? (
          // Typing a time pins the row (or segment) to it, like Shoflo's fixed start.
          <div className="-mx-2">
            <TextCell
              value={timing.plannedStart == null ? "" : formatClock(timing.plannedStart, timeZone)}
              placeholder={`+${formatDuration(timing.offsetSeconds)}`}
              row={index}
              col="start"
              label={`Start time of ${label}. Type a time to fix it.`}
              onCommit={(text) => {
                if (!text.trim()) return;
                const base = timing.plannedStart ?? rundownStart ?? Date.now();
                const ms = withClockTime(base, text, timeZone);
                if (ms == null) return false;
                if (timing.plannedStart != null && Math.abs(ms - timing.plannedStart) < 1000) return;
                patchItem(item, { hard_start: new Date(ms).toISOString() });
              }}
            />
          </div>
        ) : (
          <div className={isBand ? "" : "pt-2"}>
            {timing.plannedStart == null ? (
              <span className="opacity-60" title="Offset from show start">
                +{formatDuration(timing.offsetSeconds)}
              </span>
            ) : (
              formatClock(timing.plannedStart, timeZone)
            )}
          </div>
        )}
        {showProjected && (
          <div className={`px-0 pb-1 ${timing.projectedStart! > timing.plannedStart! ? "text-live" : "text-ok"}`} title="Projected start">
            {formatClock(timing.projectedStart!, timeZone)}
          </div>
        )}
      </td>

      <td className={`${cell} font-mono tabular-nums`} colSpan={isBand ? columns.length + 2 + (privateNote !== undefined ? 1 : 0) : undefined}>
        {isTitle ? null : isBand ? (
          segmentTotal != null && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip label="Total">{formatDuration(segmentTotal)}</Chip>
              {item.target_seconds != null && (
                <>
                  <Chip label="Target">{formatDuration(item.target_seconds)}</Chip>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${segmentTotal > item.target_seconds ? "bg-live/15 text-live" : segmentTotal < item.target_seconds ? "bg-ok/15 text-ok" : "bg-black/10"}`}
                    title="Segment total minus its target"
                  >
                    {segmentTotal === item.target_seconds ? "On target" : `${segmentTotal > item.target_seconds ? "+" : "−"}${formatDuration(Math.abs(segmentTotal - item.target_seconds))}`}
                  </span>
                </>
              )}
              {timing.plannedStart != null && (
                <Chip label="Start → end">
                  {formatClock(timing.plannedStart, timeZone, false)} → {formatClock(timing.plannedStart + segmentTotal * 1000, timeZone, false)}
                </Chip>
              )}
            </div>
          )
        ) : (
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <TextCell
                value={formatDuration(item.duration_seconds)}
                row={index}
                col="duration"
                label={`Duration of ${label}`}
                disabled={!canEdit}
                className={item.floated || groupFloated ? "italic opacity-60" : ""}
                onCommit={(text) => {
                  const seconds = parseDuration(text);
                  if (seconds == null) return false;
                  if (seconds !== item.duration_seconds) patchItem(item, { duration_seconds: seconds });
                }}
              />
            </div>
            {lengthShare != null && (
              <span className="mt-3.5 mr-2 h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-black/[.06] dark:bg-white/10" aria-hidden>
                <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(6, lengthShare * 100)}%`, background: isLive ? "var(--live)" : barColor }} />
              </span>
            )}
          </div>
        )}
      </td>

      {!isBand &&
        columns.map((c) => (
          <td key={c.id} className={`${cell} px-0.5 ${ALIGN_INHERIT}`} style={cellStyleFor(item, c.id)}>
            <CustomCell column={c} item={item} timeZone={timeZone} value={cells[c.id]} row={index} label={`${c.name} for ${label}`} disabled={!canEdit} onCommit={(v) => setCell(item, c.id, v)} />
          </td>
        ))}

      {!isBand && (
        <td className={`${cell} px-0.5 ${ALIGN_INHERIT}`} style={cellStyleFor(item, "notes")}>
          <TextCell value={item.notes} row={index} col="notes" label={`Notes for ${label}`} disabled={!canEdit} rich onCommit={(notes) => patchItem(item, { notes })} />
        </td>
      )}

      {!isBand && privateNote !== undefined && (
        <td className={`${cell} px-0.5`}>
          <TextCell value={privateNote} row={index} col="private" label={`Your private note for ${label}`} disabled={false} rich onCommit={onPrivateNote} />
        </td>
      )}

      <td className={`${cell} ${last} px-1 text-right`}>
        {editable && (
          <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100">
            {canEdit && (
              <IconButton label={`Insert row below ${label}`} onClick={() => actions.insert("below", "item")}>
                +
              </IconButton>
            )}
            <RowMenuButton item={item} label={label} canFix={!isTitle && timing.plannedStart != null} actions={actions} />
          </span>
        )}
      </td>
    </tr>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase opacity-80 dark:bg-white/10">{children}</span>;
}

function Chip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 rounded-full bg-black/10 px-2.5 py-0.5 text-xs whitespace-nowrap dark:bg-black/25">
      <span className="font-sans text-[9px] font-semibold tracking-widest uppercase opacity-70">{label}</span>
      <span className="font-semibold">{children}</span>
    </span>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconButton({ label, onClick, expanded, children, buttonRef }: { label: string; onClick: () => void; expanded?: boolean; children: ReactNode; buttonRef?: RefObject<HTMLButtonElement | null> }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      onClick={onClick}
      className="flex size-7 items-center justify-center rounded-md opacity-60 transition hover:bg-black/10 hover:opacity-100 aria-expanded:bg-black/10 aria-expanded:opacity-100 dark:hover:bg-white/10 dark:aria-expanded:bg-white/10"
    >
      {children}
    </button>
  );
}

function RowMenuButton({ item, label, canFix, actions }: { item: EditorItem; label: string; canFix: boolean; actions: RowActions }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton buttonRef={anchor} label={`More actions for ${label}`} onClick={() => setOpen((o) => !o)} expanded={open}>
        ⋯
      </IconButton>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end">
        <RowActionsMenu item={item} canFix={canFix} actions={actions} onDone={() => setOpen(false)} />
      </Popover>
    </>
  );
}

const SHORTCUT = { mod: "⌘" };

/** The row actions, shared by each row's ⋯ menu and the toolbar's selection menu. */
export function RowActionsMenu({ item, canFix, actions, onDone }: { item: EditorItem; canFix: boolean; actions: RowActions; onDone: () => void }) {
  const isBand = item.kind === "header";
  const locked = Boolean(item.locked);
  const isHard = item.hard_start != null;
  const run = (fn: () => void) => () => {
    fn();
    onDone();
  };
  const m = SHORTCUT.mod;

  return (
    <div role="menu" className="w-64">
      <MenuItem onClick={run(actions.cut)} disabled={locked} shortcut={`${m}X`}>
        Cut row
      </MenuItem>
      <MenuItem onClick={run(actions.copy)} shortcut={`${m}C`}>
        Copy row
      </MenuItem>
      {actions.paste && (
        <MenuItem onClick={run(actions.paste)} shortcut={`${m}V`}>
          Paste row below
        </MenuItem>
      )}
      <MenuItem onClick={run(actions.duplicate)} shortcut={`${m}D`}>
        Duplicate row
      </MenuItem>
      <Divider />
      <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-widest text-muted uppercase">Highlight</div>
      <div className="flex items-center gap-1.5 px-3 pb-2">
        <Swatch active={item.color == null} label="No highlight" onClick={run(() => actions.patch({ color: null }))} style={{ background: "var(--bg)" }} />
        {(Object.keys(ROW_COLORS) as RowColor[]).map((c) => (
          <Swatch key={c} active={item.color === c} label={ROW_COLORS[c].label} onClick={run(() => actions.patch({ color: c }))} style={{ background: ROW_COLORS[c].hex }} />
        ))}
      </div>
      <Divider />
      {isBand && !item.title_row && (
        <>
          <TargetField item={item} disabled={locked} onCommit={(target_seconds) => actions.patch({ target_seconds })} />
          <MenuItem onClick={run(() => actions.patch({ hard_start: isHard ? null : "fix" }))} disabled={locked || (!isHard && !canFix)} hint={!isHard && !canFix ? "Set the rundown start first" : "Or type a time in the Start column"}>
            {isHard ? "Let segment start follow" : "Fix segment start time"}
          </MenuItem>
          <MenuItem onClick={run(() => actions.patch({ floated: !item.floated }))} disabled={locked} hint="Leave every row in this segment out of timing">
            {item.floated ? "Unfloat segment" : "Float segment"}
          </MenuItem>
        </>
      )}
      {!isBand && (
        <>
          <MenuItem onClick={run(() => actions.patch({ hard_start: isHard ? null : "fix" }))} disabled={locked || (!isHard && !canFix)} hint={!isHard && !canFix ? "Set the rundown start first" : undefined}>
            {isHard ? "Let start time follow" : "Fix start time"}
          </MenuItem>
          <MenuItem onClick={run(() => actions.patch({ floated: !item.floated }))} disabled={locked} hint="Leave out of timing">
            {item.floated ? "Unfloat row" : "Float row"}
          </MenuItem>
          <MenuItem onClick={run(() => actions.patch({ hide_time: !item.hide_time }))} disabled={locked} hint="Leave the start time blank">
            {item.hide_time ? "Show start time" : "Hide start time"}
          </MenuItem>
        </>
      )}
      <MenuItem onClick={run(() => actions.patch({ locked: !locked }))} shortcut={`${m}⇧L`}>
        {locked ? "Unlock row" : "Lock row"}
      </MenuItem>
      <MenuItem onClick={run(() => actions.patch({ hidden: !item.hidden }))} disabled={locked} hint="Hidden from show views">
        {item.hidden ? (isBand && !item.title_row ? "Show segment" : "Show row") : isBand && !item.title_row ? "Hide segment" : "Hide row"}
      </MenuItem>
      {isBand ? (
        <>
          <MenuItem onClick={run(() => actions.patch({ title_row: !item.title_row }))} disabled={locked}>
            {item.title_row ? "Convert to segment" : "Convert to title row"}
          </MenuItem>
          <MenuItem onClick={run(() => actions.patch({ kind: "item", title_row: false }))} disabled={locked}>
            Convert to item
          </MenuItem>
          {actions.ungroup && !item.title_row && (
            <MenuItem onClick={run(actions.ungroup)} disabled={locked} hint="Remove the segment band and keep its rows">
              Ungroup
            </MenuItem>
          )}
        </>
      ) : (
        <MenuItem onClick={run(() => actions.patch({ kind: "header", hard_start: null, floated: false }))} disabled={locked}>
          Convert to segment
        </MenuItem>
      )}
      <Divider />
      <MenuItem onClick={run(() => actions.insert("above", "item"))} shortcut={`${m}⇧↑`}>
        Insert row above
      </MenuItem>
      <MenuItem onClick={run(() => actions.insert("below", "item"))} shortcut={`${m}⇧↓`}>
        Insert row below
      </MenuItem>
      <MenuItem onClick={run(() => actions.insert("below", "header"))}>Insert segment below</MenuItem>
      <MenuItem onClick={run(() => actions.insert("above", "header", true))}>Insert title row above</MenuItem>
      <Divider />
      <MenuItem onClick={run(actions.remove)} disabled={locked} danger shortcut="⌫" hint="Archived rows can be restored from Archived">
        {isBand && !item.title_row ? "Archive segment" : "Archive row"}
      </MenuItem>
    </div>
  );
}

function MenuItem({ children, onClick, disabled, danger, shortcut, hint }: { children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; shortcut?: string; hint?: string }) {
  return (
    <button
      role="menuitem"
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={hint}
      className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-40 ${
        danger ? "text-live hover:bg-live/10" : "text-fg hover:bg-surface-3"
      }`}
    >
      <span>{children}</span>
      {shortcut && <kbd className="font-sans text-xs text-faint">{shortcut}</kbd>}
    </button>
  );
}

function Divider() {
  return <div className="my-1 h-px bg-line" />;
}

/** The color square on a segment band: click it to pick the segment's color. */
function SegmentColorButton({ item, label, dot, onPick }: { item: EditorItem; label: string; dot: string; onPick: (c: RowColor | null) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const pick = (c: RowColor | null) => {
    onPick(c);
    setOpen(false);
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={`Color of ${label}`}
        title="Segment color"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="-m-1 flex size-5 shrink-0 items-center justify-center self-center rounded-md transition hover:bg-black/10 dark:hover:bg-white/10"
      >
        <span className="size-2.5 rounded-[3px] transition-transform group-hover:scale-125" style={{ background: dot }} />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="px-2 pt-1 pb-1.5 text-[10px] font-semibold tracking-widest text-muted uppercase">Segment color</div>
        <div className="flex items-center gap-1.5 px-2 pb-1.5">
          <Swatch active={item.color == null} label="No color" onClick={() => pick(null)} style={{ background: "var(--bg)" }} />
          {(Object.keys(ROW_COLORS) as RowColor[]).map((c) => (
            <Swatch key={c} active={item.color === c} label={ROW_COLORS[c].label} onClick={() => pick(c)} style={{ background: ROW_COLORS[c].hex }} />
          ))}
        </div>
      </Popover>
    </>
  );
}

function Swatch({ active, label, onClick, style }: { active: boolean; label: string; onClick: () => void; style: CSSProperties }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={style}
      className={`size-6 rounded-full border border-black/10 transition-transform hover:scale-110 dark:border-white/15 ${active ? "ring-2 ring-accent ring-offset-2 ring-offset-surface-2" : ""}`}
    />
  );
}

/**
 * A floating panel rendered into <body>, positioned under its anchor. Living outside the
 * grid's scroll container means rounded, overflow-clipped containers never cut it off.
 */
/** A menu at the pointer, kept inside the window. Closes on outside click, Escape, scroll or resize. */
export function ContextMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const p = panel.current;
    if (!p) return;
    const left = Math.max(8, Math.min(x, window.innerWidth - p.offsetWidth - 8));
    const top = y + p.offsetHeight > window.innerHeight - 8 ? Math.max(8, y - p.offsetHeight) : y;
    setPos({ top, left });
  }, [x, y]);
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  return createPortal(
    <div
      ref={panel}
      role="menu"
      aria-label="Row actions"
      style={{ top: pos?.top ?? y, left: pos?.left ?? x, visibility: pos ? "visible" : "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 max-h-[85vh] origin-top-left animate-menu-in overflow-auto rounded-xl border border-line-strong bg-surface-2 p-1.5 text-fg shadow-2xl shadow-black/20"
    >
      {children}
    </div>,
    document.body,
  );
}

export function Popover({ anchor, open, onClose, align = "start", children }: { anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; align?: "start" | "end"; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const width = p.offsetWidth;
      const height = p.offsetHeight;
      let left = align === "end" ? a.right - width : a.left;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      let top = a.bottom + 6;
      if (top + height > window.innerHeight - 8) top = Math.max(8, a.top - height - 6);
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, align]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    // Capture phase, so Escape closes only this menu and doesn't also clear the row selection.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose, anchor]);

  if (!open) return null;
  return createPortal(
    <div
      ref={panel}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className="fixed z-50 max-h-[80vh] animate-pop-in overflow-auto rounded-xl border border-line-strong bg-surface-2 p-1.5 text-fg shadow-2xl shadow-black/20"
    >
      {children}
    </div>,
    document.body,
  );
}

function CustomCell({
  column,
  item,
  timeZone,
  value,
  row,
  label,
  disabled,
  onCommit,
}: {
  column: EditorColumn;
  item: EditorItem;
  timeZone: string;
  value: Json | undefined;
  row: number;
  label: string;
  disabled: boolean;
  onCommit: (value: Json | null) => void;
}) {
  const text = value == null ? "" : String(value);
  if (column.type === "over_under") return <OverUnderCell item={item} />;
  if (column.type === "timestamp") return <TimestampCell value={text} timeZone={timeZone} row={row} col={column.id} label={label} disabled={disabled} onCommit={onCommit} />;
  if (column.type === "dropdown")
    return <SelectCell value={text} options={dropdownOptions(column)} row={row} col={column.id} label={label} disabled={disabled} onCommit={(v) => onCommit(v || null)} />;
  return (
    <TextCell
      value={text}
      row={row}
      col={column.id}
      label={label}
      disabled={disabled}
      rich={column.type === "text"}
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

/** Logged actual run time against the plan. Filled in by the show caller's cues. */
function OverUnderCell({ item }: { item: EditorItem }) {
  if (item.kind !== "item" || item.actual_seconds == null) return <span className="block px-2 py-1.5 text-sm text-faint">—</span>;
  const delta = item.actual_seconds - (item.duration_seconds ?? 0);
  const tone = delta > 0 ? "text-live" : delta < 0 ? "text-ok" : "text-muted";
  return (
    <span className="flex items-baseline gap-2 px-2 py-1.5 font-mono text-sm tabular-nums" title={`Ran ${formatDuration(item.actual_seconds)} against ${formatDuration(item.duration_seconds ?? 0)} planned`}>
      <span>{formatDuration(item.actual_seconds)}</span>
      <span className={`text-xs ${tone}`}>{delta === 0 ? "on time" : `${delta > 0 ? "+" : "−"}${formatDuration(Math.abs(delta))}`}</span>
    </span>
  );
}

/** Click to stamp the current clock time; click the stamp to clear it. */
function TimestampCell({ value, timeZone, row, col, label, disabled, onCommit }: { value: string; timeZone: string; row: number; col: string; label: string; disabled: boolean; onCommit: (value: Json | null) => void }) {
  const ms = value ? Date.parse(value) : NaN;
  const shown = Number.isFinite(ms) ? formatClock(ms, timeZone) : "";
  return (
    <button
      type="button"
      data-cell={`${row}:${col}`}
      aria-label={shown ? `${label}: ${shown}. Click to clear.` : `Stamp ${label}`}
      disabled={disabled}
      onClick={() => onCommit(shown ? null : new Date().toISOString())}
      className={`group/ts m-0.5 flex w-[calc(100%-4px)] items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm transition-colors ${shown ? "font-mono tabular-nums hover:bg-surface-3" : "text-faint hover:bg-accent/10 hover:text-accent"} disabled:pointer-events-none`}
    >
      {shown ? (
        <>
          {shown}
          <span className="ml-auto hidden text-xs text-faint group-hover/ts:inline">Clear</span>
        </>
      ) : (
        <span className={disabled ? "" : "opacity-0 group-hover/ts:opacity-100 focus-visible:opacity-100"}>◷ Stamp</span>
      )}
    </button>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3 shrink-0" role="img" aria-label="Locked">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/** A dashed divider before a fixed start: open time to fill, or time the rows before run into it. */
/** Open time or overrun before a fixed start. `between`: it sits between two segment cards, outside any card. */
export function GapRow({ seconds, colSpan, between = false }: { seconds: number; colSpan: number; between?: boolean }) {
  const over = seconds < 0;
  return (
    <tr>
      <td colSpan={colSpan} className={between ? "p-0" : "border-x border-b border-line bg-bg p-0"}>
        <div className={`sticky left-16 flex max-w-xl items-center gap-3 ${between ? "py-1.5" : "py-1"} pl-6 font-mono text-[11px] ${over ? "font-semibold text-live" : "text-[color-mix(in_oklab,var(--warn)_75%,var(--fg))]"}`}>
          <span className="h-px flex-1 border-t border-dashed border-current opacity-60" />
          {over ? `${formatDuration(-seconds)} over into the fixed start` : `${formatDuration(seconds)} open before the fixed start`}
          <span className="h-px flex-1 border-t border-dashed border-current opacity-60" />
        </div>
      </td>
    </tr>
  );
}

/** Space between segment cards. */
export function CardGap({ colSpan }: { colSpan: number }) {
  return (
    <tr aria-hidden>
      <td colSpan={colSpan} className="h-4 p-0" />
    </tr>
  );
}

/** Target length for a segment, typed as m:ss or h:mm:ss; empty clears it. */
function TargetField({ item, disabled, onCommit }: { item: EditorItem; disabled: boolean; onCommit: (seconds: number | null) => void }) {
  const initial = item.target_seconds != null ? formatDuration(item.target_seconds) : "";
  const [value, setValue] = useState(initial);
  const [bad, setBad] = useState(false);
  const save = () => {
    const text = value.trim();
    if (!text) {
      if (item.target_seconds != null) onCommit(null);
      return setBad(false);
    }
    const seconds = parseDuration(text);
    if (seconds == null) return setBad(true);
    setBad(false);
    if (seconds !== item.target_seconds) onCommit(seconds);
  };
  return (
    <label className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
      <span>Target length</span>
      <input
        value={value}
        disabled={disabled}
        placeholder="—"
        aria-invalid={bad}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") save();
        }}
        className="w-20 rounded-md border border-line bg-bg px-2 py-0.5 text-right font-mono text-xs outline-none focus:border-accent aria-[invalid=true]:border-live"
      />
    </label>
  );
}

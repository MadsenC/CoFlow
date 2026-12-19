// Pure helpers shared by the show views (follow, timer, display, print). No I/O.
import type { Json } from "@/lib/database.types";

/** Seconds left at or below which a timer turns amber. */
export const WARN_SECONDS = 60;

type OrderedItem = { id: string; kind: "item" | "header"; title: string };

/** Index of the current item, the next playable item after it, and the segment header it sits under. */
export function nowNext(items: OrderedItem[], currentId: string | null) {
  const currentIndex = currentId ? items.findIndex((i) => i.id === currentId) : -1;
  let nextIndex = -1;
  if (currentIndex >= 0) {
    nextIndex = items.findIndex((i, idx) => idx > currentIndex && i.kind === "item");
  }
  let segment: string | null = null;
  for (let idx = currentIndex; idx >= 0; idx--) {
    if (items[idx].kind === "header") {
      segment = items[idx].title;
      break;
    }
  }
  return { currentIndex, nextIndex, segment };
}

export type TimerPhase = "normal" | "warning" | "over";

/** Colour phase for a countdown: amber in the last minute, red once it runs long. */
export function timerPhase(remaining: number | null): TimerPhase {
  if (remaining == null) return "normal";
  if (remaining < 0) return "over";
  if (remaining <= WARN_SECONDS) return "warning";
  return "normal";
}

/** Signed over/under label, e.g. "+1:05 over" or "0:30 under". */
export function overUnderLabel(seconds: number, format: (s: number) => string): string {
  if (seconds === 0) return "On time";
  return seconds > 0 ? `+${format(seconds)} over` : `${format(-seconds)} under`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock time in a time zone, e.g. "7:05 PM" or "7:05:09 PM". */
export function formatClockTime(ms: number, timeZone: string, seconds = false): string {
  const key = `${timeZone}|${seconds}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      second: seconds ? "2-digit" : undefined,
    });
    formatters.set(key, f);
  }
  return f.format(ms);
}

/** Calendar date in a time zone, e.g. "Fri, Dec 18, 2026". */
export function formatDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(ms);
}

/** Display text for a custom cell value. */
export function cellText(value: Json | undefined): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(cellText).filter(Boolean).join(", ");
  return JSON.stringify(value);
}

/** Cell value for a column from an item's `cells` object. */
export function cellOf(cells: Json, columnId: string): Json | undefined {
  return cells && typeof cells === "object" && !Array.isArray(cells) ? cells[columnId] : undefined;
}

/**
 * Display text for a cell, by column type: timestamps as clock times, and over/under from the
 * item's logged actual time (blank where it isn't loaded or logged).
 */
export function columnCellText(
  column: { id: string; type: string },
  item: { cells: Json; kind?: string; duration_seconds?: number; actual_seconds?: number | null },
  timeZone: string,
): string {
  if (column.type === "over_under") {
    if (item.kind === "header" || item.actual_seconds == null) return "";
    const d = item.actual_seconds - (item.duration_seconds ?? 0);
    const abs = Math.abs(d);
    const mmss = `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
    return d === 0 ? "On time" : `${d > 0 ? "+" : "-"}${mmss}`;
  }
  const value = cellOf(item.cells, column.id);
  if (column.type === "timestamp" && typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? formatClockTime(ms, timeZone, true) : "";
  }
  return cellText(value);
}

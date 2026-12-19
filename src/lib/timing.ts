// Pure timing math for rundowns. No I/O, so every view (editor, follow, timer, display) shares it.
// All times are epoch milliseconds; durations are whole seconds.

export type TimedItem = {
  id: string;
  kind: "item" | "header";
  duration_seconds: number;
  /** Fixed start time (ISO). The item starts then regardless of what runs before it; later items follow it. */
  hard_start?: string | null;
  /** Floated items stay in the rundown but are left out of timing. */
  floated?: boolean;
  /** For headers: a title band, which ends the segment above and has no total. */
  title_row?: boolean;
};

/**
 * Rows inherit "floated" and "hidden" from their segment: floating a segment floats every row in
 * it, hiding a segment hides them from show views. Returns the same objects when nothing changes.
 */
export function withGroupFlags<T extends { kind: "item" | "header"; floated?: boolean | null; hidden?: boolean | null; title_row?: boolean | null }>(items: T[]): T[] {
  let floated = false;
  let hidden = false;
  return items.map((item) => {
    if (item.kind === "header") {
      floated = !item.title_row && Boolean(item.floated);
      hidden = !item.title_row && Boolean(item.hidden);
      return item;
    }
    if ((floated && !item.floated) || (hidden && !item.hidden)) return { ...item, floated: item.floated || floated, hidden: item.hidden || hidden };
    return item;
  });
}

export type LiveState = {
  current_item_id: string | null;
  item_started_at: string | null; // ISO
  accumulated_offset_seconds: number;
};

export type ItemTiming = {
  id: string;
  /** Planned start from the scheduled start, ms. Null if the rundown has no scheduled start. */
  plannedStart: number | null;
  /** Seconds from show start to this item's planned start. */
  offsetSeconds: number;
  /** Projected start given the live state, ms. Null when not live or the item already ran. */
  projectedStart: number | null;
  /** For a hard-start item: seconds of slack before it (+) or overlap into it (-) from the item before. */
  gapSeconds: number | null;
};

const hardStartOf = (i: TimedItem) => (i.hard_start ? Date.parse(i.hard_start) : null);

const durationOf = (i: TimedItem) => (i.kind === "header" || i.floated ? 0 : i.duration_seconds);

export function totalDurationSeconds(items: TimedItem[]): number {
  return items.reduce((sum, i) => sum + durationOf(i), 0);
}

/** Seconds the planned end runs past (+) or short of (-) the target end. Null if either time is missing. */
export function plannedOverUnderSeconds(
  items: TimedItem[],
  scheduledStart: number | null,
  targetEnd: number | null,
): number | null {
  const end = plannedEnd(items, scheduledStart);
  if (end == null || targetEnd == null) return null;
  return Math.round((end - targetEnd) / 1000);
}

/** Seconds elapsed on the current item. Negative clock skew is clamped to 0. */
export function elapsedSeconds(live: LiveState, now: number): number {
  if (!live.item_started_at) return 0;
  return Math.max(0, Math.floor((now - Date.parse(live.item_started_at)) / 1000));
}

/** Seconds left on the current item; negative when it runs long. */
export function remainingSeconds(items: TimedItem[], live: LiveState, now: number): number | null {
  const current = items.find((i) => i.id === live.current_item_id);
  if (!current) return null;
  return durationOf(current) - elapsedSeconds(live, now);
}

/** Planned and projected start for every item, in order. */
export function computeTimings(
  items: TimedItem[],
  scheduledStart: number | null,
  live: LiveState | null,
  now: number,
): ItemTiming[] {
  const currentIndex = live?.current_item_id ? items.findIndex((i) => i.id === live.current_item_id) : -1;
  let offset = 0;
  // Planned clock time where the next item starts; null until a scheduled or hard start anchors it.
  let cursor: number | null = scheduledStart;
  let projectedCursor: number | null = null;

  return items.map((item, index) => {
    // Items and segments (not title rows) can be pinned to a clock time.
    const hard = !item.floated && !(item.kind === "header" && item.title_row) ? hardStartOf(item) : null;
    let gapSeconds: number | null = null;
    if (hard != null) {
      if (cursor != null) gapSeconds = Math.round((hard - cursor) / 1000);
      if (scheduledStart != null) offset = Math.round((hard - scheduledStart) / 1000);
      cursor = hard;
    }
    const plannedStart = cursor;
    let projectedStart: number | null = null;

    if (live && currentIndex >= 0 && index >= currentIndex) {
      if (index === currentIndex) {
        projectedStart = live.item_started_at ? Date.parse(live.item_started_at) : now;
        const remaining = Math.max(0, durationOf(item) - elapsedSeconds(live, now));
        projectedCursor = now + remaining * 1000;
      } else {
        // A hard start waits for its time if the show is running early.
        projectedStart = hard != null && projectedCursor != null ? Math.max(projectedCursor, hard) : projectedCursor;
        projectedCursor = (projectedStart ?? now) + durationOf(item) * 1000;
      }
    }

    const timing = { id: item.id, plannedStart, offsetSeconds: offset, projectedStart, gapSeconds };
    offset += durationOf(item);
    if (cursor != null) cursor += durationOf(item) * 1000;
    return timing;
  });
}

/** Live over/under in seconds: items already run plus the current item's overrun so far. */
export function liveOverUnderSeconds(items: TimedItem[], live: LiveState, now: number): number {
  const remaining = remainingSeconds(items, live, now);
  const currentOverrun = remaining != null && remaining < 0 ? -remaining : 0;
  return live.accumulated_offset_seconds + currentOverrun;
}

/** Parse "90", "1:30" or "1:02:03" into seconds. Returns null if invalid. */
export function parseDuration(input: string): number | null {
  const s = input.trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(s)) return null;
  const parts = s.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Format seconds as m:ss or h:mm:ss, with a leading "-" for negatives. */
export function formatDuration(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? "-" : "";
  const t = Math.abs(Math.trunc(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h > 0 ? `${sign}${h}:${String(m).padStart(2, "0")}:${sec}` : `${sign}${m}:${sec}`;
}

/** Planned end of the show, ms. Null if the rundown has no scheduled start. */
/** When the last item ends, counting hard starts. Null if nothing anchors the rundown to the clock. */
export function plannedEnd(items: TimedItem[], scheduledStart: number | null): number | null {
  if (items.length === 0) return scheduledStart;
  const timings = computeTimings(items, scheduledStart, null, 0);
  const lastIndex = items.length - 1;
  const lastStart = timings[lastIndex]!.plannedStart;
  return lastStart == null ? null : lastStart + durationOf(items[lastIndex]!) * 1000;
}

// ---------------------------------------------------------------------------
// Time zones. Times are stored in UTC and shown in the project's time zone.
// ---------------------------------------------------------------------------

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock fields of an instant in a time zone. */
function zonedParts(ms: number, timeZone: string) {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatters.set(timeZone, f);
  }
  const out: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

/** Offset of a time zone from UTC at an instant, ms (e.g. -5h for New York in winter). */
function zoneOffsetMs(ms: number, timeZone: string): number {
  const p = zonedParts(ms, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" (a datetime-local value) in a time zone → epoch ms. Null if invalid. */
export function zonedInputToUtc(local: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0));
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = guess - zoneOffsetMs(guess, timeZone);
  const candidate = guess - zoneOffsetMs(first, timeZone);
  // In a spring-forward gap the candidate doesn't map back to the same offset; use the
  // pre-transition offset so a missing 2:30 AM becomes 3:30 AM, as calendars do.
  return zoneOffsetMs(candidate, timeZone) === guess - candidate ? candidate : first;
}

/** Epoch ms → "YYYY-MM-DDTHH:mm" in a time zone, for a datetime-local input. */
export function utcToZonedInput(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Clock time of an instant in a time zone, e.g. "7:05:30 PM". */
export function formatClock(ms: number, timeZone: string, withSeconds = true): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
  }).format(new Date(ms));
}

/** Total duration of each segment: header id → seconds of the items until the next header. */
export function segmentDurations(items: TimedItem[]): Map<string, number> {
  const totals = new Map<string, number>();
  let header: string | null = null;
  for (const i of items) {
    if (i.kind === "header") {
      header = i.title_row ? null : i.id;
      if (header) totals.set(i.id, 0);
    } else if (header) {
      totals.set(header, totals.get(header)! + durationOf(i));
    }
  }
  return totals;
}

/**
 * Parses a clock time typed by a person ("19:05", "7:05 pm", "7:05:30 PM") and returns that time
 * on the same local date as `baseMs` in `timeZone`. Null if the text isn't a time.
 */
export function withClockTime(baseMs: number, text: string, timeZone: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap])?\.?m?\.?\s*$/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const second = Number(m[3] ?? 0);
  const meridiem = m[4]?.toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === "p" ? 12 : 0);
  } else if (m[2] == null) {
    return null; // a bare number is ambiguous
  }
  if (hour > 23 || minute > 59 || second > 59) return null;
  const date = utcToZonedInput(baseMs, timeZone).slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return zonedInputToUtc(`${date}T${pad(hour)}:${pad(minute)}:${pad(second)}`, timeZone);
}

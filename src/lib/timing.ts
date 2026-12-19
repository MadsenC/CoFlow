// Pure timing math for rundowns. No I/O, so every view (editor, follow, timer, display) shares it.
// All times are epoch milliseconds; durations are whole seconds.

export type TimedItem = {
  id: string;
  kind: "item" | "header";
  duration_seconds: number;
};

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
};

const durationOf = (i: TimedItem) => (i.kind === "header" ? 0 : i.duration_seconds);

export function totalDurationSeconds(items: TimedItem[]): number {
  return items.reduce((sum, i) => sum + durationOf(i), 0);
}

/** Seconds the planned end runs past (+) or short of (-) the target end. Null if either time is missing. */
export function plannedOverUnderSeconds(
  items: TimedItem[],
  scheduledStart: number | null,
  targetEnd: number | null,
): number | null {
  if (scheduledStart == null || targetEnd == null) return null;
  return Math.round((scheduledStart + totalDurationSeconds(items) * 1000 - targetEnd) / 1000);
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
  let projectedCursor: number | null = null;

  return items.map((item, index) => {
    const plannedStart = scheduledStart == null ? null : scheduledStart + offset * 1000;
    let projectedStart: number | null = null;

    if (live && currentIndex >= 0 && index >= currentIndex) {
      if (index === currentIndex) {
        projectedStart = live.item_started_at ? Date.parse(live.item_started_at) : now;
        const remaining = Math.max(0, durationOf(item) - elapsedSeconds(live, now));
        projectedCursor = now + remaining * 1000;
      } else {
        projectedStart = projectedCursor;
        projectedCursor = (projectedCursor ?? now) + durationOf(item) * 1000;
      }
    }

    const timing = { id: item.id, plannedStart, offsetSeconds: offset, projectedStart };
    offset += durationOf(item);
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
export function plannedEnd(items: TimedItem[], scheduledStart: number | null): number | null {
  return scheduledStart == null ? null : scheduledStart + totalDurationSeconds(items) * 1000;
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
      header = i.id;
      totals.set(i.id, 0);
    } else if (header) {
      totals.set(header, totals.get(header)! + i.duration_seconds);
    }
  }
  return totals;
}

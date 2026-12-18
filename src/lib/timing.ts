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

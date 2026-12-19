import { nowNext } from "@/lib/show-views";
import { computeTimings, elapsedSeconds, liveOverUnderSeconds, plannedOverUnderSeconds, remainingSeconds } from "@/lib/timing";
import type { ViewData } from "./types";

const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

/** Everything the views show that depends on the clock. `now` is server-corrected. */
export function deriveShow(data: ViewData, now: number | null) {
  const t = now ?? data.serverNow;
  const { items, live } = data;
  const scheduledStart = ms(data.rundown.scheduled_start);
  const isLive = !!live?.current_item_id && items.some((i) => i.id === live.current_item_id);
  const { currentIndex, nextIndex, segment } = nowNext(items, isLive ? live!.current_item_id : null);
  const timings = computeTimings(items, scheduledStart, isLive ? live : null, t);

  return {
    isLive,
    currentIndex,
    nextIndex,
    segment,
    current: currentIndex >= 0 ? items[currentIndex] : null,
    next: nextIndex >= 0 ? items[nextIndex] : null,
    timings,
    scheduledStart,
    /** Seconds left on the current item (negative when long), or null when not live. */
    remaining: isLive ? remainingSeconds(items, live!, t) : null,
    elapsed: isLive ? elapsedSeconds(live!, t) : null,
    /** Live over/under when running, otherwise the planned over/under against the target end. */
    overUnder: isLive ? liveOverUnderSeconds(items, live!, t) : plannedOverUnderSeconds(items, scheduledStart, ms(data.rundown.target_end)),
    /** Seconds until the scheduled start, when not live and the start is still ahead. */
    untilStart: !isLive && scheduledStart != null && scheduledStart > t ? Math.ceil((scheduledStart - t) / 1000) : null,
  };
}

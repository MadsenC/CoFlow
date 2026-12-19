import { formatDuration } from "@/lib/timing";

/** Wall-clock time like "7:05:30 PM" in the project's time zone. */
export function formatClock(ms: number | null, timeZone: string): string {
  if (ms == null) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", second: "2-digit" }).format(ms);
}

/** "+1:10 over", "0:30 under" or "On time". */
export function formatOverUnder(seconds: number): string {
  if (seconds === 0) return "On time";
  return seconds > 0 ? `+${formatDuration(seconds)} over` : `${formatDuration(-seconds)} under`;
}

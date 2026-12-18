import { describe, expect, it } from "vitest";
import {
  computeTimings,
  formatDuration,
  liveOverUnderSeconds,
  parseDuration,
  plannedOverUnderSeconds,
  remainingSeconds,
  totalDurationSeconds,
  type TimedItem,
} from "./timing";

const items: TimedItem[] = [
  { id: "h", kind: "header", duration_seconds: 999 },
  { id: "a", kind: "item", duration_seconds: 60 },
  { id: "b", kind: "item", duration_seconds: 120 },
  { id: "c", kind: "item", duration_seconds: 30 },
];
const start = Date.parse("2026-12-18T19:00:00Z");

describe("timing", () => {
  it("ignores header durations", () => {
    expect(totalDurationSeconds(items)).toBe(210);
  });

  it("computes planned starts from the scheduled start", () => {
    const t = computeTimings(items, start, null, start);
    expect(t.map((x) => x.offsetSeconds)).toEqual([0, 0, 60, 180]);
    expect(t[3].plannedStart).toBe(start + 180_000);
    expect(t.every((x) => x.projectedStart === null)).toBe(true);
  });

  it("computes planned over/under against the target end", () => {
    expect(plannedOverUnderSeconds(items, start, start + 200_000)).toBe(10);
    expect(plannedOverUnderSeconds(items, null, start)).toBeNull();
  });

  it("projects remaining items from the live state", () => {
    const live = { current_item_id: "b", item_started_at: new Date(start + 60_000).toISOString(), accumulated_offset_seconds: 0 };
    const now = start + 100_000; // 40s into b, 80s left
    const t = computeTimings(items, start, live, now);
    expect(t[1].projectedStart).toBeNull();
    expect(t[2].projectedStart).toBe(start + 60_000);
    expect(t[3].projectedStart).toBe(now + 80_000);
    expect(remainingSeconds(items, live, now)).toBe(80);
  });

  it("counts negative remaining time and live overrun", () => {
    const live = { current_item_id: "a", item_started_at: new Date(start).toISOString(), accumulated_offset_seconds: 5 };
    const now = start + 75_000;
    expect(remainingSeconds(items, live, now)).toBe(-15);
    expect(liveOverUnderSeconds(items, live, now)).toBe(20);
  });

  it("parses and formats durations", () => {
    expect(parseDuration("90")).toBe(90);
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("1:75")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(formatDuration(90)).toBe("1:30");
    expect(formatDuration(3723)).toBe("1:02:03");
    expect(formatDuration(-15)).toBe("-0:15");
  });
});

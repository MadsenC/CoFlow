import { describe, expect, it } from "vitest";
import {
  computeTimings,
  formatClock,
  formatDuration,
  liveOverUnderSeconds,
  parseDuration,
  plannedEnd,
  plannedOverUnderSeconds,
  remainingSeconds,
  segmentDurations,
  totalDurationSeconds,
  utcToZonedInput,
  zonedInputToUtc,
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

  it("computes the planned end", () => {
    expect(plannedEnd(items, start)).toBe(start + 210_000);
    expect(plannedEnd(items, null)).toBeNull();
  });

  it("converts datetime-local values in a time zone to UTC and back", () => {
    // New York is UTC-5 in December and UTC-4 in July.
    expect(zonedInputToUtc("2026-12-18T14:00", "America/New_York")).toBe(start);
    expect(zonedInputToUtc("2026-07-01T14:00", "America/New_York")).toBe(Date.parse("2026-07-01T18:00:00Z"));
    expect(zonedInputToUtc("2026-12-18T19:00", "UTC")).toBe(start);
    expect(zonedInputToUtc("not a date", "UTC")).toBeNull();
    expect(utcToZonedInput(start, "America/New_York")).toBe("2026-12-18T14:00");
    expect(utcToZonedInput(start, "Asia/Tokyo")).toBe("2026-12-19T04:00");
  });

  it("handles the spring-forward gap and fall-back overlap", () => {
    // 2:30 AM doesn't exist on 2026-03-08 in New York; it lands an hour later in wall time.
    const gap = zonedInputToUtc("2026-03-08T02:30", "America/New_York")!;
    expect(utcToZonedInput(gap, "America/New_York")).toBe("2026-03-08T03:30");
    // 1:30 AM happens twice on 2026-11-01; either instant round-trips to the same wall time.
    const overlap = zonedInputToUtc("2026-11-01T01:30", "America/New_York")!;
    expect(utcToZonedInput(overlap, "America/New_York")).toBe("2026-11-01T01:30");
  });

  it("formats clock times in a time zone", () => {
    expect(formatClock(start, "America/New_York")).toBe("2:00:00 PM");
    expect(formatClock(start, "UTC", false)).toBe("7:00 PM");
  });

  it("totals each segment until the next header", () => {
    const withTwo: TimedItem[] = [...items, { id: "h2", kind: "header", duration_seconds: 0 }, { id: "d", kind: "item", duration_seconds: 45 }];
    expect(Object.fromEntries(segmentDurations(withTwo))).toEqual({ h: 210, h2: 45 });
  });
});

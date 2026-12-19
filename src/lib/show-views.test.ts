import { describe, expect, it } from "vitest";
import { formatDuration } from "./timing";
import { cellOf, cellText, columnCellText, formatClockTime, nowNext, overUnderLabel, timerPhase } from "./show-views";

describe("nowNext", () => {
  const items = [
    { id: "h1", kind: "header" as const, title: "Act 1" },
    { id: "a", kind: "item" as const, title: "Open" },
    { id: "h2", kind: "header" as const, title: "Act 2" },
    { id: "b", kind: "item" as const, title: "Speech" },
  ];

  it("finds current, skips headers for next, and names the segment", () => {
    expect(nowNext(items, "a")).toEqual({ currentIndex: 1, nextIndex: 3, segment: "Act 1" });
    expect(nowNext(items, "b")).toEqual({ currentIndex: 3, nextIndex: -1, segment: "Act 2" });
  });

  it("returns -1s when nothing is live or the id is unknown", () => {
    expect(nowNext(items, null)).toEqual({ currentIndex: -1, nextIndex: -1, segment: null });
    expect(nowNext(items, "zzz")).toEqual({ currentIndex: -1, nextIndex: -1, segment: null });
  });
});

describe("timerPhase", () => {
  it("is normal, then warning in the last minute, then over", () => {
    expect(timerPhase(null)).toBe("normal");
    expect(timerPhase(61)).toBe("normal");
    expect(timerPhase(60)).toBe("warning");
    expect(timerPhase(0)).toBe("warning");
    expect(timerPhase(-1)).toBe("over");
  });
});

describe("overUnderLabel", () => {
  it("labels over, under and on time", () => {
    expect(overUnderLabel(65, formatDuration)).toBe("+1:05 over");
    expect(overUnderLabel(-30, formatDuration)).toBe("0:30 under");
    expect(overUnderLabel(0, formatDuration)).toBe("On time");
  });
});

describe("formatClockTime", () => {
  it("formats in the project time zone", () => {
    const ms = Date.UTC(2026, 11, 19, 1, 5, 9); // 7:05:09 PM in Chicago
    expect(formatClockTime(ms, "America/Chicago")).toBe("7:05 PM");
    expect(formatClockTime(ms, "America/Chicago", true)).toBe("7:05:09 PM");
    expect(formatClockTime(ms, "UTC")).toBe("1:05 AM");
  });
});

describe("cells", () => {
  it("reads and stringifies cell values", () => {
    const cells = { c1: "Mic 3", c2: 4, c3: ["Ann", "Bo"], c4: null };
    expect(cellText(cellOf(cells, "c1"))).toBe("Mic 3");
    expect(cellText(cellOf(cells, "c2"))).toBe("4");
    expect(cellText(cellOf(cells, "c3"))).toBe("Ann, Bo");
    expect(cellText(cellOf(cells, "c4"))).toBe("");
    expect(cellText(cellOf(cells, "missing"))).toBe("");
    expect(cellOf(null, "c1")).toBeUndefined();
  });
});

describe("columnCellText", () => {
  it("formats timestamps and over/under", () => {
    const item = { cells: { ts: "2026-12-19T19:05:09Z", n: 3 }, kind: "item", duration_seconds: 60, actual_seconds: 75 };
    expect(columnCellText({ id: "ts", type: "timestamp" }, item, "UTC")).toBe("7:05:09 PM");
    expect(columnCellText({ id: "x", type: "over_under" }, item, "UTC")).toBe("+0:15");
    expect(columnCellText({ id: "x", type: "over_under" }, { ...item, actual_seconds: null }, "UTC")).toBe("");
    expect(columnCellText({ id: "n", type: "number" }, item, "UTC")).toBe("3");
  });
});

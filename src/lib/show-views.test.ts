import { describe, expect, it } from "vitest";
import { formatDuration } from "./timing";
import { cellOf, cellText, estimateClockOffset, formatClockTime, nowNext, overUnderLabel, timerPhase } from "./show-views";

describe("estimateClockOffset", () => {
  it("returns 0 with no samples", () => {
    expect(estimateClockOffset([])).toBe(0);
  });

  it("uses the midpoint of the fastest round trip", () => {
    const samples = [
      { sent: 1000, received: 1600, serverNow: 6000 }, // slow, midpoint 1300
      { sent: 2000, received: 2100, serverNow: 7050 }, // fast, midpoint 2050
    ];
    expect(estimateClockOffset(samples)).toBe(5000);
  });

  it("handles a device clock ahead of the server", () => {
    expect(estimateClockOffset([{ sent: 10_000, received: 10_200, serverNow: 7_100 }])).toBe(-3000);
  });
});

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

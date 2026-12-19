import { describe, expect, it } from "vitest";
import { estimateClockOffset } from "./clock";

describe("estimateClockOffset", () => {
  it("returns null without samples", () => {
    expect(estimateClockOffset([])).toBeNull();
  });

  it("uses the midpoint of the round trip", () => {
    // Local clock is 5s behind the server; 100ms round trip.
    expect(estimateClockOffset([{ sentAt: 1000, receivedAt: 1100, serverTime: 6050 }])).toBe(5000);
  });

  it("prefers the sample with the shortest round trip", () => {
    const offset = estimateClockOffset([
      { sentAt: 0, receivedAt: 900, serverTime: 2000 }, // slow, skewed estimate
      { sentAt: 1000, receivedAt: 1020, serverTime: 3010 },
    ]);
    expect(offset).toBe(2000);
  });

  it("ignores samples with negative or invalid round trips", () => {
    expect(
      estimateClockOffset([
        { sentAt: 100, receivedAt: 50, serverTime: 0 },
        { sentAt: 0, receivedAt: 10, serverTime: Number.NaN },
      ]),
    ).toBeNull();
  });
});

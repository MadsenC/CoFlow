// Clock-offset estimation so every device counts timers from the same server clock.
// Pure functions; the hook in useServerClock.ts takes the samples.

export type ClockSample = {
  /** Local time just before the request, ms. */
  sentAt: number;
  /** Local time when the response arrived, ms. */
  receivedAt: number;
  /** Server time in the response, ms. */
  serverTime: number;
};

/**
 * Offset to add to Date.now() to get server time, from the sample with the shortest
 * round trip (least affected by network delay). Assumes the server read its clock halfway
 * through the round trip. Null when there are no usable samples.
 */
export function estimateClockOffset(samples: ClockSample[]): number | null {
  let best: ClockSample | null = null;
  for (const s of samples) {
    const rtt = s.receivedAt - s.sentAt;
    if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(s.serverTime)) continue;
    if (!best || rtt < best.receivedAt - best.sentAt) best = s;
  }
  if (!best) return null;
  return Math.round(best.serverTime - (best.sentAt + best.receivedAt) / 2);
}

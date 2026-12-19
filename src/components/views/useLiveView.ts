"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRundownPings, useServerClock } from "@/lib/realtime/hooks";
import type { ViewData, ViewLoader } from "./types";

const TICK_MS = 250;

export type LiveView = {
  data: ViewData;
  /** Server-corrected current time in ms, or null until mounted (keeps SSR output stable). */
  now: number | null;
  /** True while the realtime connection is down or the latest refresh failed; the view keeps the last good data. */
  reconnecting: boolean;
  /** True once the loader reports the rundown or link is gone. */
  gone: boolean;
};

/**
 * Keeps a show view current: re-reads the rundown and live state whenever the realtime channel
 * pings a change (also on reconnect, tab wake, and a periodic safety refetch), and ticks a clock
 * corrected to the database clock that stamps item_started_at.
 */
export function useLiveView(initial: ViewData, load: ViewLoader): LiveView {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const clock = useServerClock();
  const inFlight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      again.current = true; // a change arrived mid-request: read once more when it finishes
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        const next = await load();
        if (!next) {
          setGone(true);
          return;
        }
        setData(next);
        setGone(false);
        setFailed(false);
      } while (again.current);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
    }
  }, [load]);

  const status = useRundownPings(initial.rundown.id, refresh);

  useEffect(() => {
    const tick = setInterval(() => setNow(clock.now()), TICK_MS);
    return () => clearInterval(tick);
  }, [clock]);

  return { data, now, reconnecting: failed || status === "reconnecting", gone };
}

/** Keeps the screen awake while a timer or display view is open, where the browser allows it. */
export function useWakeLock() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) lock.release();
      } catch {
        // Denied (battery saver, unsupported context). The view still works.
      }
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      lock?.release();
    };
  }, []);
}

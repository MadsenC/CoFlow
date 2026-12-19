"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRundownPings } from "@/lib/realtime/hooks";
import { estimateClockOffset, type ClockSample } from "@/lib/show-views";
import type { ViewData, ViewLoader } from "./types";

const TICK_MS = 250;
const MAX_SAMPLES = 8;

export type LiveView = {
  data: ViewData;
  /** Server-corrected current time in ms, or null until mounted (keeps SSR output stable). */
  now: number | null;
  /** True while the latest refresh failed; the view keeps showing the last good data. */
  reconnecting: boolean;
  /** True once the loader reports the rundown or link is gone. */
  gone: boolean;
};

/**
 * Keeps a show view current: re-reads the rundown and live state whenever the database pings
 * that it changed (Realtime broadcast, see useRundownPings), on reconnect and tab focus, and
 * ticks a clock corrected for this device's offset from the server.
 */
export function useLiveView(initial: ViewData, load: ViewLoader): LiveView {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState<number | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [gone, setGone] = useState(false);
  const offset = useRef(0);
  const samples = useRef<ClockSample[]>([]);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const sent = Date.now();
    try {
      const next = await load();
      const received = Date.now();
      if (!next) {
        setGone(true);
        return;
      }
      samples.current = [...samples.current, { sent, received, serverNow: next.serverNow }].slice(-MAX_SAMPLES);
      offset.current = estimateClockOffset(samples.current);
      setData(next);
      setGone(false);
      setReconnecting(false);
    } catch {
      setReconnecting(true);
    } finally {
      inFlight.current = false;
    }
  }, [load]);

  const status = useRundownPings(initial.rundown.id, refresh);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now() + offset.current), TICK_MS);
    return () => clearInterval(tick);
  }, []);

  return { data, now, reconnecting: reconnecting || status === "reconnecting", gone };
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

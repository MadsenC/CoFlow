"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { estimateClockOffset, type ClockSample } from "@/lib/show-views";
import type { ViewData, ViewLoader } from "./types";

const POLL_MS = 2000;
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
 * Keeps a show view current: re-reads the rundown and live state every couple of seconds and
 * whenever the tab regains focus, and ticks a clock corrected for this device's offset from the
 * server. The real-time workstream can replace polling with a Realtime subscription here without
 * touching the views.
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

  useEffect(() => {
    const kick = setTimeout(refresh, 0);
    const poll = setInterval(refresh, POLL_MS);
    const tick = setInterval(() => setNow(Date.now() + offset.current), TICK_MS);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    return () => {
      clearTimeout(kick);
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
    };
  }, [refresh]);

  return { data, now, reconnecting, gone };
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

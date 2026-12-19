"use client";

import { useEffect, useState } from "react";
import { formatClockTime, timerPhase, type TimerPhase } from "@/lib/show-views";
import { formatDuration } from "@/lib/timing";

export const phaseText: Record<TimerPhase, string> = {
  normal: "text-white",
  warning: "text-amber-400",
  over: "text-red-500",
};

/** Big countdown digits for the current item. */
export function Countdown({ remaining, className = "" }: { remaining: number | null; className?: string }) {
  return (
    <span className={`font-mono font-semibold tabular-nums ${phaseText[timerPhase(remaining)]} ${className}`}>
      {remaining == null ? "--:--" : formatDuration(remaining)}
    </span>
  );
}

/** Time of day in the project's time zone. Renders a placeholder until mounted. */
export function Clock({ now, timeZone, seconds = true }: { now: number | null; timeZone: string; seconds?: boolean }) {
  return <span className="tabular-nums">{now == null ? "--:--" : formatClockTime(now, timeZone, seconds)}</span>;
}

/** Fixed banner for a dropped connection or a revoked link. */
export function StatusBanner({ reconnecting, gone }: { reconnecting: boolean; gone: boolean }) {
  if (!reconnecting && !gone) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 bg-amber-500 px-4 py-1.5 text-center text-sm font-medium text-black print:hidden">
      {gone ? "This rundown is no longer available." : "Reconnecting… showing the last update."}
    </div>
  );
}

/** Small corner button that toggles full screen; fades when the pointer is idle. */
export function FullscreenButton() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), 3000);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3000);
    };
    window.addEventListener("pointermove", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
    };
  }, []);
  const toggle = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  return (
    <button
      type="button"
      onClick={toggle}
      className={`fixed right-4 bottom-4 rounded-md border border-white/20 px-3 py-1.5 text-sm text-white/70 transition-opacity hover:text-white ${idle ? "opacity-0" : "opacity-100"}`}
    >
      Full screen
    </button>
  );
}

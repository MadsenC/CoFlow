"use client";

import { formatDuration } from "@/lib/timing";
import { plainText } from "@/lib/rich-text";
import { RichText } from "@/components/RichText";
import { deriveShow } from "./derive";
import { Clock, Countdown, FullscreenButton, StatusBanner } from "./parts";
import type { ViewData, ViewLoader } from "./types";
import { useLiveView, useWakeLock } from "./useLiveView";

/** Full-screen speaker timer: the current item's countdown, amber in the last minute, red when long. */
export function TimerView({ initial, load }: { initial: ViewData; load: ViewLoader }) {
  const { data, now, reconnecting, gone } = useLiveView(initial, load);
  const show = deriveShow(data, now);
  useWakeLock();

  return (
    <div className="flex flex-1 flex-col bg-black px-[4vw] py-[3vh] text-white select-none">
      <StatusBanner reconnecting={reconnecting} gone={gone} />
      <p className="truncate text-center text-[clamp(1.25rem,4vw,3.5rem)] font-medium text-white/80">
        {show.current ? <RichText value={show.current.title} /> : data.rundown.name}
      </p>
      <div className="flex flex-1 items-center justify-center">
        {show.isLive ? (
          <Countdown remaining={show.remaining} className="text-[min(26vw,58vh)] leading-none" />
        ) : (
          <div className="text-center">
            <p className="text-[clamp(1.5rem,5vw,4rem)] text-white/60">
              {show.untilStart != null ? "Starts in" : "Waiting for the show to start"}
            </p>
            {show.untilStart != null && (
              <p className="font-mono text-[min(18vw,40vh)] leading-none font-semibold tabular-nums">{formatDuration(show.untilStart)}</p>
            )}
          </div>
        )}
      </div>
      <div className="flex items-end justify-between gap-6 text-[clamp(1rem,2.6vw,2.25rem)] text-white/60">
        <p className="min-w-0 truncate">{show.next ? <>Next: <span className="text-white/90">{plainText(show.next.title)}</span></> : ""}</p>
        <p className="font-mono">
          <Clock now={now} timeZone={data.timeZone} />
        </p>
      </div>
      <FullscreenButton />
    </div>
  );
}

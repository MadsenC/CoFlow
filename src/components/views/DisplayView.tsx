"use client";

import { deriveShow } from "./derive";
import { RichText } from "@/components/RichText";
import { Clock, Countdown, FullscreenButton, StatusBanner } from "./parts";
import type { ViewData, ViewLoader } from "./types";
import { useLiveView, useWakeLock } from "./useLiveView";

/** Now/next display for confidence monitors and backstage screens. */
export function DisplayView({ initial, load }: { initial: ViewData; load: ViewLoader }) {
  const { data, now, reconnecting, gone } = useLiveView(initial, load);
  const show = deriveShow(data, now);
  useWakeLock();

  return (
    <div className="flex flex-1 flex-col bg-neutral-950 px-[5vw] py-[4vh] text-white select-none">
      <StatusBanner reconnecting={reconnecting} gone={gone} />
      <div className="flex items-start justify-between gap-6 text-[clamp(1rem,2.4vw,2rem)] text-white/60">
        <p className="min-w-0 truncate">{show.segment ?? data.rundown.name}</p>
        <p className="font-mono">
          <Clock now={now} timeZone={data.timeZone} seconds={false} />
        </p>
      </div>

      <div className="flex flex-1 flex-col justify-center gap-[2vh]">
        <p className="text-[clamp(0.875rem,1.8vw,1.5rem)] font-semibold tracking-widest text-amber-400 uppercase">Now</p>
        <p className="text-[clamp(2.5rem,8vw,8rem)] leading-tight font-semibold">
          {show.current ? <RichText value={show.current.title} /> : (show.untilStart != null ? "Starting soon" : "Standing by")}
        </p>
        {show.current?.notes && (
          <p className="line-clamp-3 text-[clamp(1.25rem,3vw,2.75rem)] whitespace-pre-line text-white/70"><RichText value={show.current.notes} /></p>
        )}
      </div>

      <div className="flex items-end justify-between gap-8 border-t border-white/15 pt-[3vh]">
        <div className="min-w-0">
          <p className="text-[clamp(0.875rem,1.8vw,1.5rem)] font-semibold tracking-widest text-white/50 uppercase">Next</p>
          <p className="truncate text-[clamp(1.5rem,4.5vw,4.5rem)] font-medium text-white/90">{show.next ? <RichText value={show.next.title} /> : "—"}</p>
        </div>
        {show.isLive && <Countdown remaining={show.remaining} className="text-[clamp(2.5rem,8vw,8rem)] leading-none" />}
      </div>
      <FullscreenButton />
    </div>
  );
}

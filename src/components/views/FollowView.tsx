"use client";

import { useEffect, useRef, useState } from "react";
import { RichText } from "@/components/RichText";
import { cellOf, cellText, formatClockTime, overUnderLabel } from "@/lib/show-views";
import { formatDuration } from "@/lib/timing";
import { deriveShow } from "./derive";
import { Clock, Countdown, StatusBanner } from "./parts";
import type { ViewData, ViewLoader } from "./types";
import { useLiveView } from "./useLiveView";

/**
 * Read-only rundown that follows the show caller: the current item is highlighted and kept in
 * view, the next item gets a softer highlight. Scrolling away pauses following until "Follow".
 */
export function FollowView({ initial, load }: { initial: ViewData; load: ViewLoader }) {
  const { data, now, reconnecting, gone } = useLiveView(initial, load);
  const show = deriveShow(data, now);
  const [following, setFollowing] = useState(true);
  const currentRow = useRef<HTMLTableRowElement>(null);
  const currentId = show.current?.id ?? null;

  useEffect(() => {
    if (following && currentId) currentRow.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [following, currentId]);

  useEffect(() => {
    const stop = () => setFollowing(false);
    const onKey = (e: KeyboardEvent) => ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key) && stop();
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const tz = data.timeZone;
  const time = (msValue: number | null) => (msValue == null ? "" : formatClockTime(msValue, tz));

  return (
    <div className="flex-1">
      <StatusBanner reconnecting={reconnecting} gone={gone} />
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="mr-auto min-w-0">
          <p className="truncate text-xs text-muted">{data.projectName}</p>
          <h1 className="truncate text-lg font-semibold">{data.rundown.name}</h1>
        </div>
        <Stat label="Time">
          <Clock now={now} timeZone={tz} />
        </Stat>
        {show.isLive ? (
          <Stat label="Remaining">
            <span className="rounded bg-surface-3 px-2 py-0.5">
              <Countdown remaining={show.remaining} />
            </span>
          </Stat>
        ) : show.untilStart != null ? (
          <Stat label="Starts in">{formatDuration(show.untilStart)}</Stat>
        ) : null}
        {show.overUnder != null && (
          <Stat label={show.isLive ? "Over/under" : "Planned"}>
            <span className={show.overUnder > 0 ? "text-live" : show.overUnder < 0 ? "text-ok" : ""}>
              {overUnderLabel(show.overUnder, formatDuration)}
            </span>
          </Stat>
        )}
      </header>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="text-left text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-2 font-medium">Start</th>
              <th className="px-2 py-2 font-medium">Title</th>
              <th className="px-2 py-2 text-right font-medium">Dur</th>
              {data.columns.map((c) => (
                <th key={c.id} className="px-2 py-2 font-medium">{c.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, idx) => {
              if ((item as { hidden?: boolean }).hidden) return null; // hidden rows stay out of show views
              const timing = show.timings[idx];
              const isCurrent = idx === show.currentIndex;
              const isNext = idx === show.nextIndex;
              const isPast = show.isLive && idx < show.currentIndex;
              if (item.kind === "header") {
                return (
                  <tr key={item.id} ref={isCurrent ? currentRow : undefined} className="border-b border-line bg-surface-2">
                    <td colSpan={3 + data.columns.length} className="px-4 py-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                      <RichText value={item.title} />
                    </td>
                  </tr>
                );
              }
              const projected = timing.projectedStart != null && !isCurrent ? timing.projectedStart : null;
              return (
                <tr
                  key={item.id}
                  ref={isCurrent ? currentRow : undefined}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`border-b border-line align-top ${isCurrent ? "bg-warn/15 shadow-[inset_4px_0_0] shadow-amber-500" : isNext ? "bg-warn/10" : ""} ${isPast ? "text-faint" : ""}`}
                >
                  <td className="px-4 py-2 font-mono whitespace-nowrap tabular-nums">
                    {item.hide_time ? null : time(timing.plannedStart) || formatDuration(timing.offsetSeconds)}
                    {projected != null && projected !== timing.plannedStart && (
                      <div className="text-xs text-muted">≈ {time(projected)}</div>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <div className="font-medium"><RichText value={item.title} /></div>
                    {item.notes && <div className="mt-0.5 text-xs whitespace-pre-line text-muted"><RichText value={item.notes} /></div>}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {isCurrent ? <span className="rounded bg-surface-3 px-1.5 py-0.5"><Countdown remaining={show.remaining} /></span> : formatDuration(item.duration_seconds)}
                  </td>
                  {data.columns.map((c) => (
                    <td key={c.id} className="px-2 py-2 whitespace-pre-line"><RichText value={cellText(cellOf(item.cells, c.id))} /></td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {data.items.length === 0 && <p className="px-4 py-8 text-sm text-muted">This rundown has no items yet.</p>}
      </div>

      {!following && show.isLive && (
        <button
          type="button"
          onClick={() => setFollowing(true)}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-fg px-5 py-2.5 text-sm font-medium text-bg shadow-lg"
        >
          Follow
        </button>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="text-right">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-mono text-base font-semibold tabular-nums">{children}</p>
    </div>
  );
}

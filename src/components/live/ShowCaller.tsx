"use client";
// Live show page: the caller cues items; everyone else follows the current item automatically.

import { type ComponentProps, useCallback, useEffect, useRef, useState } from "react";
import { plainText } from "@/lib/rich-text";
import { RichText } from "@/components/RichText";
import type { RundownLiveState } from "@/lib/database.types";
import { cuePointers, isTypingTarget } from "@/lib/realtime/cue";
import { useNow, useRundownSync, useServerClock } from "@/lib/realtime/hooks";
import type { PresenceUser } from "@/lib/realtime/presence";
import type { LiveSnapshot } from "@/lib/realtime/snapshot";
import { createClient } from "@/lib/supabase/client";
import {
  computeTimings,
  elapsedSeconds,
  formatDuration,
  liveOverUnderSeconds,
  plannedOverUnderSeconds,
  remainingSeconds,
  totalDurationSeconds,
} from "@/lib/timing";
import { ConnectionBanner } from "./ConnectionBanner";
import { formatClock, formatOverUnder } from "./format";
import { PresenceAvatars } from "./PresenceAvatars";

type Props = {
  initial: LiveSnapshot;
  me: PresenceUser;
  /** Owner or editor: may take control and cue. */
  canCall: boolean;
  timeZone: string;
  /** Display names of workspace members by user id, for "X is calling". */
  names: Record<string, string>;
};

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

function cellText(value: unknown): string {
  if (value == null) return "";
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

export function ShowCaller({ initial, me, canCall, timeZone, names }: Props) {
  const { rundown, columns, items, live, status, peers, applyLive } = useRundownSync(initial, me);
  const clock = useServerClock();
  const now = useNow(clock);
  const ready = now > 0;
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  const showStarted = Boolean(live?.show_started_at);
  const { currentId, nextId } = cuePointers(items, live?.current_item_id ?? null, showStarted);
  const callerId = live?.caller_id ?? null;
  const iAmCaller = callerId === me.userId;
  const mayCue = canCall && (iAmCaller || callerId === null);
  const callerName = callerId ? (peers.find((p) => p.userId === callerId)?.name ?? names[callerId] ?? "Someone") : null;

  const scheduledStart = rundown.scheduled_start ? Date.parse(rundown.scheduled_start) : null;
  const liveForTiming = ready && live && currentId ? live : null;
  const timings = computeTimings(items, scheduledStart, liveForTiming, now);
  const current = items.find((i) => i.id === currentId) ?? null;
  const next = items.find((i) => i.id === nextId) ?? null;
  const visibleColumns = columns.filter((c) => !c.hidden);

  const remaining = liveForTiming ? remainingSeconds(items, liveForTiming, now) : null;
  const elapsed = liveForTiming ? elapsedSeconds(liveForTiming, now) : null;
  const currentDuration = current?.duration_seconds ?? 0;
  const progress = elapsed != null && currentDuration > 0 ? Math.min(1, Math.max(0, elapsed / currentDuration)) : elapsed != null ? 1 : 0;
  const overUnder =
    live && showStarted
      ? liveForTiming
        ? liveOverUnderSeconds(items, liveForTiming, now)
        : live.accumulated_offset_seconds
      : plannedOverUnderSeconds(items, scheduledStart, rundown.target_end ? Date.parse(rundown.target_end) : null);

  let projectedEnd: number | null = null;
  if (liveForTiming && remaining != null) {
    const index = items.findIndex((i) => i.id === currentId);
    const after = totalDurationSeconds(items.slice(index + 1));
    projectedEnd = now + (Math.max(0, remaining) + after) * 1000;
  } else if (!showStarted && scheduledStart != null) {
    projectedEnd = scheduledStart + totalDurationSeconds(items) * 1000;
  }

  const call = useCallback(
    async (request: () => PromiseLike<{ data: RundownLiveState | null; error: { message: string } | null }>) => {
      setError(null);
      const { data, error } = await request();
      if (error) setError(error.message);
      else if (data) applyLive(data);
    },
    [applyLive],
  );
  const rid = rundown.id;
  const goNext = useCallback(() => call(() => createClient().rpc("live_next", { rid })), [call, rid]);
  const goBack = useCallback(() => call(() => createClient().rpc("live_back", { rid })), [call, rid]);
  const cue = (target: string | null) => call(() => createClient().rpc("live_cue", { rid, target }));
  const takeControl = () => call(() => createClient().rpc("live_take_control", { rid }));
  const releaseControl = () => call(() => createClient().rpc("live_release_control", { rid }));
  const reset = () => call(() => createClient().rpc("live_reset", { rid }));

  // Space = Next, Shift+Space = Back, for whoever may cue. Never while typing.
  useEffect(() => {
    if (!mayCue) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (e.repeat) return;
      void (e.shiftKey ? goBack() : goNext());
    };
    // Stop a focused button from also being "clicked" by the space bar.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTypingTarget(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [mayCue, goNext, goBack]);

  // Follow: keep the current item in view until the person scrolls away themselves.
  useEffect(() => {
    if (following && currentId) rowRefs.current.get(currentId)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [following, currentId]);
  useEffect(() => {
    const stopFollowing = () => setFollowing(false);
    const onKey = (e: KeyboardEvent) => SCROLL_KEYS.has(e.key) && !isTypingTarget(e.target) && stopFollowing();
    window.addEventListener("wheel", stopFollowing, { passive: true });
    window.addEventListener("touchmove", stopFollowing, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", stopFollowing);
      window.removeEventListener("touchmove", stopFollowing);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="min-h-screen bg-surface-2">
      <ConnectionBanner status={status} />

      <section className="sticky top-0 z-10 border-b border-line bg-surface/95 px-6 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
              {current ? (
                <>
                  <span className="size-2 animate-pulse rounded-full bg-live" aria-hidden />
                  <span className="text-live">On now</span>
                </>
              ) : (
                <span className="text-muted">{showStarted ? "Show ended" : "Not started"}</span>
              )}
            </p>
            <h2 className="mt-1 truncate text-3xl font-semibold tracking-tight">{plainText(current?.title ?? "") || (current ? "Untitled" : rundown.name)}</h2>
            <p className="mt-1 truncate text-sm text-muted">
              {next ? <>Next: {plainText(next.title) || "Untitled"}</> : current ? "Last item" : null}
            </p>
          </div>

          <dl className="flex gap-8 font-mono tabular-nums">
            <Stat label="Elapsed" value={elapsed != null ? formatDuration(elapsed) : "–:––"} />
            <Stat
              label="Remaining"
              value={remaining != null ? formatDuration(remaining) : "–:––"}
              big
              className={remaining != null && remaining < 0 ? "text-live" : remaining != null && remaining <= 30 ? "text-warn" : "text-accent"}
            />
            <Stat
              label="Over/under"
              value={overUnder != null ? formatOverUnder(overUnder) : "–"}
              className={overUnder != null && overUnder > 0 ? "text-live" : overUnder != null && overUnder < 0 ? "text-ok" : ""}
            />
            <Stat label={showStarted ? "Projected end" : "Planned end"} value={formatClock(projectedEnd, timeZone) || "–"} />
          </dl>
        </div>

        <div className="mx-auto mt-4 flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <PresenceAvatars peers={peers} callerId={callerId} />
            <span className="text-muted">
              {iAmCaller ? "You are calling the show." : callerName ? `${callerName} is calling the show.` : "Nobody is calling the show."}
            </span>
          </div>

          {canCall && (
            <div className="flex flex-wrap items-center gap-2">
              {mayCue ? (
                <>
                  <CallerButton onClick={goBack} disabled={!showStarted} title="Shift + Space">
                    Back
                  </CallerButton>
                  <CallerButton onClick={goNext} disabled={!nextId && !currentId} primary title="Space">
                    {currentId && !nextId ? "End show" : showStarted ? "Next" : "Start show"}
                  </CallerButton>
                  {currentId && nextId && <CallerButton onClick={() => cue(null)}>End show</CallerButton>}
                  {showStarted && !currentId && <CallerButton onClick={reset}>Reset</CallerButton>}
                  {iAmCaller && <CallerButton onClick={releaseControl}>Release control</CallerButton>}
                </>
              ) : (
                <CallerButton onClick={takeControl} primary>
                  Take control
                </CallerButton>
              )}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="mx-auto mt-2 max-w-6xl text-sm text-live">
            {error}
          </p>
        )}
              {current && elapsed != null && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-surface-3" role="progressbar" aria-label="Item progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className={`h-full transition-[width] duration-1000 ease-linear ${remaining != null && remaining < 0 ? "bg-live" : "bg-accent"}`} style={{ width: `${progress * 100}%` }} />
          </div>
        )}
      </section>

      <ol className="mx-auto max-w-6xl px-6 py-6">
        {items.map((item, index) => {
          if ((item as { hidden?: boolean }).hidden) return null; // hidden rows stay out of show views
          const t = timings[index];
          const isCurrent = item.id === currentId;
          const isNext = item.id === nextId;
          if (item.kind === "header") {
            return (
              <li key={item.id} className="mt-6 mb-2 border-b border-line-strong pb-1 text-sm font-semibold tracking-wide text-fg uppercase">
                {plainText(item.title) || "Segment"}
              </li>
            );
          }
          return (
            <li
              key={item.id}
              ref={(el) => {
                if (el) rowRefs.current.set(item.id, el);
                else rowRefs.current.delete(item.id);
              }}
              aria-current={isCurrent ? "step" : undefined}
              className={`mb-1 grid grid-cols-[6rem_6rem_4rem_1fr_auto] items-start gap-4 rounded-lg border px-4 py-3 ${
                isCurrent
                  ? "border-live bg-live/10 ring-2 ring-live"
                  : isNext
                    ? "border-warn/50 bg-warn/10"
                    : "border-line bg-surface"
              }`}
            >
              <span className="font-mono text-sm tabular-nums text-muted" title="Planned start">
                {formatClock(t.plannedStart, timeZone) || `+${formatDuration(t.offsetSeconds)}`}
              </span>
              <span className="font-mono text-sm tabular-nums text-fg" title="Projected start">
                {formatClock(t.projectedStart, timeZone)}
              </span>
              <span className="font-mono text-sm tabular-nums">{formatDuration(item.duration_seconds)}</span>
              <div className="min-w-0">
                <p className="font-medium">{item.title ? <RichText value={item.title} /> : "Untitled"}</p>
                {item.notes && <p className="mt-0.5 text-sm whitespace-pre-line text-muted"><RichText value={item.notes} /></p>}
                {visibleColumns.length > 0 && (
                  <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
                    {visibleColumns.map((c) => {
                      const text = cellText((item.cells as Record<string, unknown> | null)?.[c.id]);
                      return text ? (
                        <div key={c.id} className="flex gap-1">
                          <dt className="font-medium text-muted">{c.name}:</dt>
                          <dd><RichText value={text} /></dd>
                        </div>
                      ) : null;
                    })}
                  </dl>
                )}
              </div>
              {mayCue && !isCurrent ? (
                <button type="button" onClick={() => cue(item.id)} className="rounded-md border border-line-strong px-2 py-1 text-xs hover:bg-surface-3">
                  Cue
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
        {items.length === 0 && <li className="text-sm text-muted">This rundown has no items yet.</li>}
      </ol>

      {!following && currentId && (
        <button
          type="button"
          onClick={() => setFollowing(true)}
          className="fixed right-6 bottom-6 rounded-full bg-live px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-live/85"
        >
          Follow
        </button>
      )}
    </div>
  );
}

function Stat({ label, value, className = "", big }: { label: string; value: string; className?: string; big?: boolean }) {
  return (
    <div>
      <dt className="font-sans text-xs text-muted">{label}</dt>
      <dd className={`${big ? "text-4xl leading-none" : "mt-1.5 text-xl"} font-semibold ${className}`}>{value}</dd>
    </div>
  );
}

function CallerButton({ primary, className = "", ...props }: ComponentProps<"button"> & { primary?: boolean }) {
  return (
    <button
      type="button"
      className={`rounded-md px-4 py-2 text-sm font-medium disabled:opacity-40 ${
        primary ? "bg-live text-white hover:bg-live/85" : "border border-line-strong bg-surface hover:bg-surface-3"
      } ${className}`}
      {...props}
    />
  );
}

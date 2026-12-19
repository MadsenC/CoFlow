"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RichText } from "@/components/RichText";
import { plainText } from "@/lib/rich-text";
import { formatDuration } from "@/lib/timing";
import { deriveShow } from "./derive";
import { Countdown, FullscreenButton, StatusBanner } from "./parts";
import type { ViewData, ViewLoader } from "./types";
import { useLiveView, useWakeLock } from "./useLiveView";

type Prefs = { size: number; speed: number; mirror: boolean; follow: boolean };
const DEFAULT_PREFS: Prefs = { size: 56, speed: 3, mirror: false, follow: true };
const PREFS_KEY = "coflow:prompter";

function textOf(item: ViewData["items"][number], source: string | null): string {
  if (!source) return item.notes;
  const cells = item.cells && typeof item.cells === "object" && !Array.isArray(item.cells) ? (item.cells as Record<string, unknown>) : {};
  const v = cells[source];
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

/**
 * Teleprompter: each item's script (its notes, or a chosen column) in large type. Scrolls on its
 * own at an adjustable speed, can be mirrored for beam-splitter glass, and jumps to the live cue.
 * Keys: Space play/pause, ↑/↓ speed, +/− text size, M mirror.
 */
export function PrompterView({ initial, load, source: sourceProp, canPickSource = false }: { initial: ViewData; load: ViewLoader; source: string | null; canPickSource?: boolean }) {
  const { data, now, reconnecting, gone } = useLiveView(initial, load);
  const show = deriveShow(data, now);
  const router = useRouter();
  useWakeLock();
  const source = canPickSource ? sourceProp : (data.prompterColumn ?? null);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [playing, setPlaying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after mount so SSR and client match
      if (raw) setPrefsState({ ...DEFAULT_PREFS, ...JSON.parse(raw) });
    } catch {}
  }, []);
  const setPrefs = (patch: Partial<Prefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  // Auto-scroll: pixels per second grows with speed.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = 0;
    const step = (t: number) => {
      const el = scroller.current;
      if (el) el.scrollTop += ((t - last) / 1000) * prefs.speed * 18;
      last = t;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, prefs.speed]);

  // Jump to the live item when the cue changes.
  const currentId = show.current?.id ?? null;
  useEffect(() => {
    if (!prefs.follow || !currentId) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-item="${currentId}"]`);
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - scroller.current.clientHeight * 0.25, behavior: "smooth" });
  }, [currentId, prefs.follow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,select,textarea")) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowUp") setPrefs({ speed: Math.min(10, prefs.speed + 1) });
      else if (e.key === "ArrowDown") setPrefs({ speed: Math.max(1, prefs.speed - 1) });
      else if (e.key === "+" || e.key === "=") setPrefs({ size: Math.min(140, prefs.size + 6) });
      else if (e.key === "-") setPrefs({ size: Math.max(24, prefs.size - 6) });
      else if (e.key.toLowerCase() === "m") setPrefs({ mirror: !prefs.mirror });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const items = data.items.filter((i) => !i.hidden);
  const btn = "rounded-full border border-white/20 px-3 py-1.5 text-sm text-white/90 transition hover:bg-white/10 aria-pressed:bg-white aria-pressed:text-black";

  return (
    <div className="flex h-dvh flex-col bg-black text-white">
      <StatusBanner reconnecting={reconnecting} gone={gone} />
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2.5 text-sm">
        <span className="mr-2 truncate font-semibold">{data.rundown.name}</span>
        <button type="button" className={btn} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
          {playing ? "Pause" : "Scroll"} <span className="text-white/50">Space</span>
        </button>
        <label className="flex items-center gap-2 text-white/70">
          Speed
          <input type="range" min={1} max={10} value={prefs.speed} onChange={(e) => setPrefs({ speed: Number(e.target.value) })} className="w-24 accent-white" />
        </label>
        <label className="flex items-center gap-2 text-white/70">
          Size
          <input type="range" min={24} max={140} step={2} value={prefs.size} onChange={(e) => setPrefs({ size: Number(e.target.value) })} className="w-24 accent-white" />
        </label>
        <button type="button" className={btn} aria-pressed={prefs.mirror} onClick={() => setPrefs({ mirror: !prefs.mirror })}>
          Mirror
        </button>
        <button type="button" className={btn} aria-pressed={prefs.follow} onClick={() => setPrefs({ follow: !prefs.follow })}>
          Follow live
        </button>
        {canPickSource && (
          <label className="flex items-center gap-2 text-white/70">
            Script
            <select
              value={source ?? ""}
              onChange={(e) => router.replace(e.target.value ? `?col=${e.target.value}` : "?")}
              className="rounded-md border border-white/20 bg-black px-2 py-1 text-white"
            >
              <option value="">Notes</option>
              {data.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="ml-auto flex items-center gap-3">
          {show.isLive && (
            <span className="flex items-center gap-2 text-white/70">
              <span className="size-2 animate-pulse rounded-full bg-red-500" aria-hidden />
              <Countdown remaining={show.remaining} className="text-lg" />
            </span>
          )}
        </span>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" style={{ transform: prefs.mirror ? "scaleX(-1)" : undefined }}>
        <div className="mx-auto max-w-5xl px-[6vw] pt-[25vh] pb-[70vh]" style={{ fontSize: prefs.size, lineHeight: 1.35 }}>
          {items.map((item) => {
            const isCurrent = item.id === currentId;
            if (item.kind === "header") {
              return (
                <div key={item.id} data-item={item.id} className="mt-[1.2em] mb-[0.4em] text-[0.4em] font-semibold tracking-widest text-white/50 uppercase">
                  {plainText(item.title)}
                </div>
              );
            }
            const text = textOf(item, source);
            return (
              <section key={item.id} data-item={item.id} className={`relative mb-[0.9em] transition-opacity ${currentId && !isCurrent ? "opacity-60" : ""}`}>
                {isCurrent && <span className="absolute top-[0.15em] -left-[0.9em] text-red-500" aria-label="On now">▶</span>}
                <div className="mb-[0.2em] text-[0.38em] font-medium text-white/50">
                  {plainText(item.title) || "Untitled"} · {formatDuration(item.duration_seconds)}
                </div>
                {text ? <RichText value={text} className="block whitespace-pre-wrap" /> : <span className="text-white/25">—</span>}
              </section>
            );
          })}
        </div>
      </div>
      <FullscreenButton />
    </div>
  );
}

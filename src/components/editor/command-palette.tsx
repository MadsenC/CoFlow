"use client";
// ⌘K / Ctrl+K command palette: jump to any row or run an editor action by typing.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type Command = { id: string; label: string; group: string; hint?: string; keywords?: string; run: () => void };

/** Every word of the query must appear in the label, hint or keywords. */
export function matchCommands(commands: Command[], query: string, limit = 50): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice(0, limit);
  const scored: { c: Command; score: number }[] = [];
  for (const c of commands) {
    const label = c.label.toLowerCase();
    const hay = `${label} ${c.hint ?? ""} ${c.keywords ?? ""}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    scored.push({ c, score: label.startsWith(words[0]!) ? 0 : label.includes(words[0]!) ? 1 : 2 });
  }
  return scored
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((s) => s.c);
}

export function CommandPalette({ commands }: { commands: Command[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setQuery("");
        setIndex(0);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const results = useMemo(() => matchCommands(commands, query), [commands, query]);
  const active = Math.min(index, Math.max(0, results.length - 1));

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;
  const run = (c: Command | undefined) => {
    if (!c) return;
    setOpen(false);
    // Let the palette unmount (and give focus back) before the command moves focus itself.
    setTimeout(c.run, 0);
  };
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/25 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl animate-pop-in overflow-hidden rounded-2xl border border-line-strong bg-surface-2 text-fg shadow-2xl shadow-black/30"
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-faint" aria-hidden>
            <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(results[active]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
            }}
            placeholder="Jump to a row or type a command…"
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-results"
            aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined}
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 font-sans text-[10px] text-faint">Esc</kbd>
        </div>
        <ul ref={list} id="command-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No matches.</li>}
          {results.map((c, i) => {
            const header = i === 0 || results[i - 1]!.group !== c.group ? c.group : null;
            return (
              <li key={c.id} role="presentation">
                {header && <div className="px-3 pt-2 pb-1 text-[10px] font-semibold tracking-widest text-faint uppercase">{header}</div>}
                <div
                  id={`cmd-${c.id}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  onMouseMove={() => i !== active && setIndex(i)}
                  onClick={() => run(c)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${i === active ? "bg-accent/12 text-fg" : "text-fg/90"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="shrink-0 text-xs text-faint">{c.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-4 border-t border-line px-4 py-2 text-[11px] text-faint">
          <span>↑↓ to move</span>
          <span>↵ to run</span>
          <span className="ml-auto">⌘K to toggle</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

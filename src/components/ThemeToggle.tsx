"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";
const KEY = "coflow-theme";

/** Runs before paint (inlined in <head>) so the page never flashes the wrong theme. */
export const themeScript = `(function(){try{var t=localStorage.getItem("${KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<Theme, string> = { system: "Auto", light: "Light", dark: "Dark" };
const ICON: Record<Theme, string> = { system: "◐", light: "☀", dark: "☾" };

/** Cycles Auto → Light → Dark. Auto follows the device setting. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(KEY);
    // Read the saved choice once on mount; the server can't know it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(stored === "light" || stored === "dark" ? stored : "system");
  }, []);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const current = theme ?? "system";
  return (
    <button
      type="button"
      onClick={() => {
        const next = NEXT[current];
        localStorage.setItem(KEY, next);
        apply(next);
        setTheme(next);
      }}
      title={`Theme: ${LABEL[current]}. Click to switch.`}
      aria-label={`Theme: ${LABEL[current]}. Click to switch.`}
      className={`inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-fg ${className}`}
    >
      <span aria-hidden>{ICON[current]}</span>
      <span className="hidden sm:inline">{LABEL[current]}</span>
    </button>
  );
}

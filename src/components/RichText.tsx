"use client";
// Renders cell text with CoFlow's inline formatting (see src/lib/rich-text.ts). Never uses HTML injection.
import type { CSSProperties } from "react";
import { parseRich, type TextColor } from "@/lib/rich-text";

export const TEXT_COLOR_HEX: Record<TextColor, { fg: string; bg: string; ink: string }> = {
  red: { fg: "#e5484d", bg: "#e5484d", ink: "#ffffff" },
  orange: { fg: "#f76b15", bg: "#f76b15", ink: "#ffffff" },
  yellow: { fg: "#d6a100", bg: "#ffc53d", ink: "#1c1917" },
  green: { fg: "#30a46c", bg: "#30a46c", ink: "#ffffff" },
  blue: { fg: "#0090ff", bg: "#0090ff", ink: "#ffffff" },
  purple: { fg: "#a65ce0", bg: "#8e4ec6", ink: "#ffffff" },
  gray: { fg: "#8b8d98", bg: "#6f6e77", ink: "#ffffff" },
};

/** Span texts with "- " at the start of a line shown as a bullet. */
function bulletTexts(spans: { text: string; href?: string }[]): string[] {
  const out: string[] = [];
  let atLineStart = true;
  for (const s of spans) {
    let text = s.text;
    if (!s.href) {
      text = text.replace(/\n- /g, "\n• ");
      if (atLineStart && text.startsWith("- ")) text = `• ${text.slice(2)}`;
    }
    out.push(text);
    atLineStart = s.text.endsWith("\n");
  }
  return out;
}

const SIZE_CLASS = { big: "text-[1.25em] leading-tight", small: "text-[0.82em]" } as const;

export function RichText({ value, className = "" }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  const spans = parseRich(value);
  const texts = bulletTexts(spans);
  return (
    <span className={className}>
      {spans.map((s, i) => {
        const text = texts[i]!;
        const style: CSSProperties = {};
        if (s.color) style.color = TEXT_COLOR_HEX[s.color].fg;
        if (s.highlight) {
          style.backgroundColor = TEXT_COLOR_HEX[s.highlight].bg;
          style.color = s.color ? style.color : TEXT_COLOR_HEX[s.highlight].ink;
          style.boxDecorationBreak = "clone";
          style.WebkitBoxDecorationBreak = "clone";
        }
        const cls = [s.bold && "font-bold", s.italic && "italic", s.underline && "underline underline-offset-2", s.highlight && "rounded-[3px] px-1", s.size && SIZE_CLASS[s.size]]
          .filter(Boolean)
          .join(" ");
        if (s.href && s.image)
          return (
            // eslint-disable-next-line @next/next/no-img-element -- user-supplied remote images of any host
            <img key={i} src={s.href} alt={s.text} loading="lazy" referrerPolicy="no-referrer" className="my-0.5 inline-block max-h-24 max-w-full rounded-md border border-line align-middle" />
          );
        if (s.href)
          return (
            <a
              key={i}
              href={s.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              // Open the link without putting the cell into edit mode.
              onMouseDown={(e) => e.preventDefault()}
              className={`${cls} text-accent underline underline-offset-2 hover:opacity-80`}
              style={style}
            >
              {text}
            </a>
          );
        return cls || s.color || s.highlight ? (
          <span key={i} className={cls} style={style}>
            {text}
          </span>
        ) : (
          text
        );
      })}
    </span>
  );
}

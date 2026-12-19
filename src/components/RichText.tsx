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

export function RichText({ value, className = "" }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  const spans = parseRich(value);
  return (
    <span className={className}>
      {spans.map((s, i) => {
        const style: CSSProperties = {};
        if (s.color) style.color = TEXT_COLOR_HEX[s.color].fg;
        if (s.highlight) {
          style.backgroundColor = TEXT_COLOR_HEX[s.highlight].bg;
          style.color = s.color ? style.color : TEXT_COLOR_HEX[s.highlight].ink;
          style.boxDecorationBreak = "clone";
          style.WebkitBoxDecorationBreak = "clone";
        }
        const cls = [s.bold && "font-bold", s.italic && "italic", s.underline && "underline underline-offset-2", s.highlight && "rounded-[3px] px-1"].filter(Boolean).join(" ");
        return cls || s.color || s.highlight ? (
          <span key={i} className={cls} style={style}>
            {s.text}
          </span>
        ) : (
          s.text
        );
      })}
    </span>
  );
}

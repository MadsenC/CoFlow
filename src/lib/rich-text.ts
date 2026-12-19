// Lightweight inline formatting for rundown cells, stored as plain text so it stays searchable,
// diffable and safe (nothing is ever rendered as HTML):
//   **bold**   *italic*   __underline__   {red}colored text{/}   {bg:yellow}highlighted{/}
//   {big}larger{/}   {small}smaller{/}   [link text](https://…)   ![image](https://…)
//   Lines starting with "- " show as bullets.
// Markers nest. Unknown or unclosed markers are shown as typed. Only http(s) links render.

export const TEXT_COLORS = ["red", "orange", "yellow", "green", "blue", "purple", "gray"] as const;
export type TextColor = (typeof TEXT_COLORS)[number];

export type TextSize = "big" | "small";
export type Span = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: TextColor;
  highlight?: TextColor;
  size?: TextSize;
  /** A link (or, with `image`, an image source). Always http(s). */
  href?: string;
  image?: boolean;
};

const LINK = /^(!?)\[([^\]\n]*)\]\((https?:\/\/[^\s()]+)\)/;

type Style = Omit<Span, "text">;
const isColor = (c: string): c is TextColor => (TEXT_COLORS as readonly string[]).includes(c);

/** Splits formatted cell text into styled spans. */
export function parseRich(input: string): Span[] {
  const spans: Span[] = [];
  const stack: { style: Style; close: string }[] = [];
  const current = (): Style => Object.assign({}, ...stack.map((s) => s.style));
  let buffer = "";
  const flush = () => {
    if (buffer) spans.push({ text: buffer, ...current() });
    buffer = "";
  };

  let i = 0;
  while (i < input.length) {
    const rest = input.slice(i);
    const top = stack.at(-1);
    if (top && rest.startsWith(top.close)) {
      flush();
      stack.pop();
      i += top.close.length;
      continue;
    }
    const link = LINK.exec(rest);
    if (link) {
      flush();
      const image = link[1] === "!";
      spans.push({ ...current(), text: link[2] || (image ? "image" : link[3]!), href: link[3], ...(image ? { image: true } : {}) });
      i += link[0].length;
      continue;
    }
    const opener = matchOpener(rest, input, i, stack);
    if (opener) {
      flush();
      stack.push({ style: opener.style, close: opener.close });
      i += opener.length;
      continue;
    }
    buffer += input[i];
    i += 1;
  }
  flush();
  // Unclosed markers: re-parse with them treated as text, by falling back to the raw input.
  if (stack.length) return [{ text: input }];
  return merge(spans);
}

function matchOpener(rest: string, input: string, at: number, stack: { close: string }[]) {
  const closes = (close: string, len: number) => input.indexOf(close, at + len) !== -1;
  if (rest.startsWith("**") && !stack.some((s) => s.close === "**") && closes("**", 2)) return { style: { bold: true }, close: "**", length: 2 };
  if (rest.startsWith("__") && !stack.some((s) => s.close === "__") && closes("__", 2)) return { style: { underline: true }, close: "__", length: 2 };
  if (rest.startsWith("*") && !rest.startsWith("**") && !stack.some((s) => s.close === "*") && closes("*", 1)) return { style: { italic: true }, close: "*", length: 1 };
  const m = /^\{(bg:)?([a-z]+)\}/.exec(rest);
  if (m && !m[1] && (m[2] === "big" || m[2] === "small") && closes("{/}", m[0].length)) return { style: { size: m[2] as TextSize }, close: "{/}", length: m[0].length };
  if (m && isColor(m[2]!) && closes("{/}", m[0].length)) {
    return { style: m[1] ? { highlight: m[2] as TextColor } : { color: m[2] as TextColor }, close: "{/}", length: m[0].length };
  }
  return null;
}

function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const prev = out.at(-1);
    if (prev && !prev.href && !s.href && sameStyle(prev, s)) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

const sameStyle = (a: Span, b: Span) =>
  a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color && a.highlight === b.highlight && a.size === b.size;

/** The text without any formatting markers, for search, export and show views that want plain text. */
export function plainText(input: string): string {
  return parseRich(input)
    .map((s) => s.text)
    .join("");
}

export type Format =
  | "bold"
  | "italic"
  | "underline"
  | { color: TextColor }
  | { highlight: TextColor }
  | { size: TextSize }
  | { link: string }
  | { image: string }
  | { case: "upper" | "lower" | "title" }
  | "list";

/** A safe http(s) URL from what someone typed, or null. Adds https:// when no scheme is given. */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href.replace(/[()]/g, (c) => encodeURIComponent(c));
  } catch {
    return null;
  }
}

// Marker tokens and link targets, which case changes must leave alone.
const TOKENS = /(\*\*|__|\*|\{(?:bg:)?[a-z]+\}|\{\/\}|\]\([^)]*\))/;

function changeCase(text: string, mode: "upper" | "lower" | "title"): string {
  return text
    .split(TOKENS)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      if (mode === "upper") return part.toUpperCase();
      if (mode === "lower") return part.toLowerCase();
      return part.toLowerCase().replace(/(^|[\s\-/(["“])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
    })
    .join("");
}

/** Adds "- " to each line touched by the selection, or removes it if every line has it. */
function toggleList(text: string, start: number, end: number): { text: string; start: number; end: number } {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", Math.max(end, start) - (end > start && text[end - 1] === "\n" ? 1 : 0));
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const all = lines.every((l) => l.startsWith("- "));
  const next = lines.map((l) => (all ? l.slice(2) : l.startsWith("- ") ? l : `- ${l}`)).join("\n");
  return { text: text.slice(0, lineStart) + next + text.slice(lineEnd), start: lineStart, end: lineStart + next.length };
}

/** Wraps `text[start, end)` in the markers for `format`. With an empty selection, wraps the whole text. */
export function applyFormat(text: string, start: number, end: number, format: Format): { text: string; start: number; end: number } {
  if (format === "list") return toggleList(text, start, end);
  if (typeof format === "object" && ("link" in format || "image" in format)) {
    const url = "link" in format ? format.link : format.image;
    const label = text.slice(start, end).replace(/[[\]\n]/g, "") || ("link" in format ? url.replace(/^https?:\/\//, "") : "image");
    const token = `${"image" in format ? "!" : ""}[${label}](${url})`;
    return { text: text.slice(0, start) + token + text.slice(end), start: start + token.length, end: start + token.length };
  }
  if (start === end) {
    start = 0;
    end = text.length;
  }
  if (typeof format === "object" && "case" in format) {
    const changed = changeCase(text.slice(start, end), format.case);
    return { text: text.slice(0, start) + changed + text.slice(end), start, end: start + changed.length };
  }
  const [open, close] =
    format === "bold"
      ? ["**", "**"]
      : format === "italic"
        ? ["*", "*"]
        : format === "underline"
          ? ["__", "__"]
          : "color" in format
            ? [`{${format.color}}`, "{/}"]
            : "size" in format
              ? [`{${format.size}}`, "{/}"]
              : [`{bg:${(format as { highlight: TextColor }).highlight}}`, "{/}"];
  const inner = text.slice(start, end);
  return { text: text.slice(0, start) + open + inner + close + text.slice(end), start: start + open.length, end: end + open.length };
}

/** Removes every formatting marker from `text[start, end)` (or the whole text when the selection is empty). */
export function clearFormat(text: string, start: number, end: number): { text: string; start: number; end: number } {
  if (start === end) return { text: plainText(text), start: 0, end: plainText(text).length };
  const cleaned = text.slice(start, end).replace(/\*\*|__|\{(bg:)?[a-z]+\}|\{\/\}|\*/g, "");
  return { text: text.slice(0, start) + cleaned + text.slice(end), start, end: start + cleaned.length };
}

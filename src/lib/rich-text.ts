// Lightweight inline formatting for rundown cells, stored as plain text so it stays searchable,
// diffable and safe (nothing is ever rendered as HTML):
//   **bold**   *italic*   __underline__   {red}colored text{/}   {bg:yellow}highlighted{/}
// Markers nest. Unknown or unclosed markers are shown as typed.

export const TEXT_COLORS = ["red", "orange", "yellow", "green", "blue", "purple", "gray"] as const;
export type TextColor = (typeof TEXT_COLORS)[number];

export type Span = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; color?: TextColor; highlight?: TextColor };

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
  if (m && isColor(m[2]!) && closes("{/}", m[0].length)) {
    return { style: m[1] ? { highlight: m[2] as TextColor } : { color: m[2] as TextColor }, close: "{/}", length: m[0].length };
  }
  return null;
}

function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const prev = out.at(-1);
    if (prev && sameStyle(prev, s)) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

const sameStyle = (a: Span, b: Span) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color && a.highlight === b.highlight;

/** The text without any formatting markers, for search, export and show views that want plain text. */
export function plainText(input: string): string {
  return parseRich(input)
    .map((s) => s.text)
    .join("");
}

export type Format = "bold" | "italic" | "underline" | { color: TextColor } | { highlight: TextColor };

/** Wraps `text[start, end)` in the markers for `format`. With an empty selection, wraps the whole text. */
export function applyFormat(text: string, start: number, end: number, format: Format): { text: string; start: number; end: number } {
  if (start === end) {
    start = 0;
    end = text.length;
  }
  const [open, close] =
    format === "bold" ? ["**", "**"] : format === "italic" ? ["*", "*"] : format === "underline" ? ["__", "__"] : "color" in format ? [`{${format.color}}`, "{/}"] : [`{bg:${format.highlight}}`, "{/}"];
  const inner = text.slice(start, end);
  return { text: text.slice(0, start) + open + inner + close + text.slice(end), start: start + open.length, end: end + open.length };
}

/** Removes every formatting marker from `text[start, end)` (or the whole text when the selection is empty). */
export function clearFormat(text: string, start: number, end: number): { text: string; start: number; end: number } {
  if (start === end) return { text: plainText(text), start: 0, end: plainText(text).length };
  const cleaned = text.slice(start, end).replace(/\*\*|__|\{(bg:)?[a-z]+\}|\{\/\}|\*/g, "");
  return { text: text.slice(0, start) + cleaned + text.slice(end), start, end: start + cleaned.length };
}

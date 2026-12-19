// CSV read/write for rundown export and import (RFC 4180: quoted fields, "" escapes, CRLF or LF).

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function escapeField(value: string): string {
  // A leading =, +, - or @ makes spreadsheets run the cell as a formula; prefix a quote mark.
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(escapeField).join(",")).join("\r\n") + "\r\n";
}

export type ImportedRow = { kind: "item" | "header"; title: string; duration_seconds: number; notes: string; cells: Record<string, string> };
export type ImportPlan = { rows: ImportedRow[]; extraColumns: string[] };

const TITLE = ["item", "title", "name", "segment", "cue"];
const DURATION = ["duration", "length", "dur", "time allotted"];
const NOTES = ["notes", "note", "description"];
const TYPE = ["type", "kind", "row type"];
const SKIP = ["#", "no", "number", "start", "end", "planned start", "start time", "end time", "clock"];

/** Map a parsed CSV (first row = headers) onto rundown rows. Unknown headers become extra columns. */
export function planImport(table: string[][], parse: (s: string) => number | null): ImportPlan {
  const [head, ...body] = table;
  if (!head) return { rows: [], extraColumns: [] };
  const names = head.map((h) => h.trim());
  const lower = names.map((h) => h.toLowerCase());
  const find = (keys: string[]) => lower.findIndex((h) => keys.includes(h));
  const ti = find(TITLE) >= 0 ? find(TITLE) : 0;
  const di = find(DURATION);
  const ni = find(NOTES);
  const ki = find(TYPE);
  const extra = names.map((n, i) => ({ n, i })).filter(({ n, i }) => n && ![ti, di, ni, ki].includes(i) && !SKIP.includes(lower[i]));
  const rows = body.slice(0, 2000).map((r) => {
    const type = ki >= 0 ? (r[ki] ?? "").trim().toLowerCase() : "";
    const kind: "item" | "header" = ["segment", "header", "group", "section"].includes(type) ? "header" : "item";
    const cells: Record<string, string> = {};
    for (const { n, i } of extra) if ((r[i] ?? "").trim()) cells[n] = r[i].trim();
    return {
      kind,
      title: (r[ti] ?? "").trim().slice(0, 500),
      duration_seconds: di >= 0 ? (parse((r[di] ?? "").trim()) ?? 0) : 0,
      notes: ni >= 0 ? (r[ni] ?? "").trim() : "",
      cells,
    };
  });
  return { rows, extraColumns: extra.map((e) => e.n) };
}

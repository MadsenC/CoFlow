// Client-side rundown export: CSV (spreadsheets) and Word (.doc, HTML that Word opens).
// PDF goes through the print view, where the browser's "Save as PDF" keeps the layout.
import { toCsv } from "@/lib/csv";
import { plainText } from "@/lib/rich-text";
import { cellOf, cellText } from "@/lib/show-views";
import { formatClock, formatDuration } from "@/lib/timing";
import type { EditorColumn, EditorItem } from "./rundown-state";

export type ExportInput = {
  name: string;
  items: EditorItem[];
  columns: EditorColumn[];
  numbers: string[];
  starts: (number | null)[];
  timeZone: string;
};

function table({ items, columns, numbers, starts, timeZone }: ExportInput): string[][] {
  const cols = columns.filter((c) => !c.hidden);
  const head = ["#", "Type", "Title", "Duration", "Start", "Notes", ...cols.map((c) => c.name)];
  const body = items.map((item, i) => {
    const start = starts[i];
    return [
      numbers[i] ?? "",
      item.kind === "header" ? "Segment" : "Item",
      plainText(item.title ?? ""),
      item.kind === "item" ? formatDuration(item.duration_seconds ?? 0) : "",
      start == null || item.hide_time ? "" : formatClock(start, timeZone, false),
      plainText(item.notes ?? ""),
      ...cols.map((c) => plainText(cellText(cellOf(item.cells, c.id)))),
    ];
  });
  return [head, ...body];
}

function slug(name: string) {
  return name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "rundown";
}

function download(filename: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function rundownCsv(input: ExportInput): string {
  return toCsv(table(input));
}

export function exportCsv(input: ExportInput) {
  download(`${slug(input.name)}.csv`, "text/csv;charset=utf-8", "\uFEFF" + rundownCsv(input));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

export function rundownWordHtml(input: ExportInput): string {
  const [head, ...rows] = table(input);
  const th = head!.map((h) => `<th>${esc(h)}</th>`).join("");
  const tr = rows
    .map((r, i) => {
      const seg = input.items[i]?.kind === "header";
      return `<tr${seg ? ' class="seg"' : ""}>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`;
    })
    .join("");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(input.name)}</title>
<style>@page{size:landscape;margin:0.5in}body{font-family:Calibri,Arial,sans-serif;font-size:10pt}h1{font-size:16pt}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px 6px;vertical-align:top;text-align:left}th{background:#f2f2f2}tr.seg td{background:#e8eefc;font-weight:bold}</style></head>
<body><h1>${esc(input.name)}</h1><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></body></html>`;
}

export function exportWord(input: ExportInput) {
  download(`${slug(input.name)}.doc`, "application/msword", "\uFEFF" + rundownWordHtml(input));
}

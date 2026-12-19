import { cellOf, cellText, formatClockTime, formatDate, overUnderLabel } from "@/lib/show-views";
import { RichText } from "@/components/RichText";
import { computeTimings, formatDuration, plannedOverUnderSeconds, totalDurationSeconds } from "@/lib/timing";
import { PrintButton } from "./PrintButton";
import type { ViewData } from "./types";

/** Printable run of show (landscape). Use the browser's "Save as PDF" for a PDF. */
export function PrintView({ data }: { data: ViewData }) {
  const tz = data.timeZone;
  const start = data.rundown.scheduled_start ? Date.parse(data.rundown.scheduled_start) : null;
  const target = data.rundown.target_end ? Date.parse(data.rundown.target_end) : null;
  const total = totalDurationSeconds(data.items);
  const overUnder = plannedOverUnderSeconds(data.items, start, target);
  const timings = computeTimings(data.items, start, null, 0);
  const facts: [string, string][] = [
    ["Date", start != null ? formatDate(start, tz) : "Not scheduled"],
    ["Start", start != null ? formatClockTime(start, tz) : "—"],
    ["Planned end", start != null ? formatClockTime(start + total * 1000, tz) : "—"],
    ["Target end", target != null ? formatClockTime(target, tz) : "—"],
    ["Runtime", formatDuration(total)],
    ...(overUnder != null ? [["Over/under", overUnderLabel(overUnder, formatDuration)] as [string, string]] : []),
  ];

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-8 print:max-w-none print:p-0">
      <style>{"@page { size: landscape; margin: 12mm; }"}</style>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-neutral-500">{data.projectName}</p>
          <h1 className="text-2xl font-semibold">{data.rundown.name}</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-1 text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="text-neutral-500">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <table className="w-full border-collapse text-xs">
        <thead className="text-left">
          <tr className="border-y-2 border-neutral-800">
            <th className="w-8 py-1.5 pr-2 font-semibold">#</th>
            <th className="py-1.5 pr-2 font-semibold whitespace-nowrap">Start</th>
            <th className="py-1.5 pr-2 font-semibold">Title</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Dur</th>
            {data.columns.map((c) => (
              <th key={c.id} className="py-1.5 pr-2 font-semibold">{c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(() => {
            let n = 0;
            return data.items.map((item, idx) => {
              if ((item as { hidden?: boolean }).hidden) return null; // hidden rows stay out of show views
              if (item.kind === "header") {
                return (
                  <tr key={item.id} className="break-inside-avoid border-b border-neutral-400 bg-neutral-200 print:bg-neutral-200">
                    <td colSpan={4 + data.columns.length} className="px-1 py-1 font-semibold uppercase"><RichText value={item.title} /></td>
                  </tr>
                );
              }
              const t = timings[idx];
              return (
                <tr key={item.id} className="break-inside-avoid border-b border-neutral-300 align-top">
                  <td className="py-1.5 pr-2 text-neutral-500">{++n}</td>
                  <td className="py-1.5 pr-2 font-mono whitespace-nowrap tabular-nums">
                    {item.hide_time ? null : t.plannedStart != null ? formatClockTime(t.plannedStart, tz) : formatDuration(t.offsetSeconds)}
                  </td>
                  <td className="py-1.5 pr-2">
                    <div className="font-medium"><RichText value={item.title} /></div>
                    {item.notes && <div className="whitespace-pre-line text-neutral-600"><RichText value={item.notes} /></div>}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{formatDuration(item.duration_seconds)}</td>
                  {data.columns.map((c) => (
                    <td key={c.id} className="py-1.5 pr-2 whitespace-pre-line"><RichText value={cellText(cellOf(item.cells, c.id))} /></td>
                  ))}
                </tr>
              );
            });
          })()}
        </tbody>
      </table>
      {data.items.length === 0 && <p className="py-6 text-sm text-neutral-500">This rundown has no items yet.</p>}
    </main>
  );
}

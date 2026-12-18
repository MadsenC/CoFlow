// Placeholder rundown page. The rundown editor workstream replaces this with the live grid.
import { notFound } from "next/navigation";
import { Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { byPosition } from "@/lib/ordering";
import { computeTimings, formatDuration } from "@/lib/timing";

export default async function RundownPage({ params }: PageProps<"/r/[rundownId]">) {
  const { rundownId } = await params;
  const { supabase } = await requireUser();
  const [{ data: rundown }, { data: items }] = await Promise.all([
    supabase.from("rundowns").select("id, name, project_id, scheduled_start").eq("id", rundownId).maybeSingle(),
    supabase.from("rundown_items").select("id, kind, title, duration_seconds, position").eq("rundown_id", rundownId),
  ]);
  if (!rundown) notFound();
  const sorted = (items ?? []).sort(byPosition);
  const timings = computeTimings(sorted, rundown.scheduled_start ? Date.parse(rundown.scheduled_start) : null, null, 0);

  return (
    <Page title={rundown.name} back={{ href: `/p/${rundown.project_id}`, label: "Project" }}>
      <p className="mb-4 text-sm text-neutral-500">Editor coming soon. Items in order:</p>
      <ol className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
        {sorted.map((item, i) => (
          <li key={item.id} className="flex justify-between px-4 py-2 font-mono text-sm">
            <span>{formatDuration(timings[i].offsetSeconds)} {item.title}</span>
            <span>{item.kind === "item" ? formatDuration(item.duration_seconds) : ""}</span>
          </li>
        ))}
      </ol>
    </Page>
  );
}

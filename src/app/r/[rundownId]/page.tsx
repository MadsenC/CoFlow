// Rundown editor page: loads the rundown on the server and hands it to the client grid.
import { notFound } from "next/navigation";
import { RundownEditor } from "@/components/editor/rundown-editor";
import { canEdit, getRole, requireUser } from "@/lib/auth";

export default async function RundownPage({ params }: PageProps<"/r/[rundownId]">) {
  const { rundownId } = await params;
  const { supabase } = await requireUser();
  const [{ data: rundown }, { data: columns }, { data: items }, { data: live }] = await Promise.all([
    supabase
      .from("rundowns")
      .select("id, name, project_id, workspace_id, scheduled_start, target_end, status")
      .eq("id", rundownId)
      .maybeSingle(),
    supabase.from("rundown_columns").select("id, name, type, options, width, position, hidden").eq("rundown_id", rundownId),
    supabase.from("rundown_items").select("id, position, kind, title, duration_seconds, notes, cells, color, hard_start, title_row, floated, locked, hidden").eq("rundown_id", rundownId),
    supabase
      .from("rundown_live_state")
      .select("current_item_id, item_started_at, accumulated_offset_seconds")
      .eq("rundown_id", rundownId)
      .maybeSingle(),
  ]);
  if (!rundown) notFound();

  const [{ data: project }, { data: siblings }, role] = await Promise.all([
    supabase.from("projects").select("name, time_zone").eq("id", rundown.project_id).maybeSingle(),
    supabase.from("rundowns").select("id, name").eq("project_id", rundown.project_id).order("created_at"),
    getRole(rundown.workspace_id),
  ]);

  return (
    <RundownEditor
      initial={{
        rundown: {
          id: rundown.id,
          name: rundown.name,
          scheduled_start: rundown.scheduled_start,
          target_end: rundown.target_end,
          status: rundown.status,
        },
        columns: columns ?? [],
        items: items ?? [],
      }}
      live={live?.current_item_id ? live : null}
      projectHref={`/p/${rundown.project_id}`}
      projectName={project?.name ?? "Project"}
      siblings={siblings ?? []}
      timeZone={project?.time_zone ?? "UTC"}
      editable={canEdit(role)}
    />
  );
}

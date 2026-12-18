import { notFound } from "next/navigation";
import { Button, Input, List, ListLink, Page } from "@/components/ui";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { createRundown } from "./actions";

export default async function ProjectPage({ params }: PageProps<"/p/[projectId]">) {
  const { projectId } = await params;
  const { supabase } = await requireUser();
  const { data: project } = await supabase.from("projects").select("id, name, workspace_id, event_date, venue").eq("id", projectId).maybeSingle();
  if (!project) notFound();
  const [{ data: rundowns }, role] = await Promise.all([
    supabase.from("rundowns").select("id, name, status").eq("project_id", projectId).order("created_at"),
    getRole(project.workspace_id),
  ]);

  return (
    <Page title={project.name} back={{ href: `/w/${project.workspace_id}`, label: "Projects" }}>
      <h2 className="mb-3 text-sm font-medium text-neutral-500">Rundowns</h2>
      <List empty="No rundowns yet.">
        {(rundowns ?? []).map((r) => (
          <ListLink key={r.id} href={`/r/${r.id}`} title={r.name} meta={r.status} />
        ))}
      </List>
      {canEdit(role) && (
        <form action={createRundown.bind(null, projectId)} className="mt-6 flex gap-2">
          <Input name="name" placeholder="New rundown name" required className="flex-1" />
          <Button type="submit">Create rundown</Button>
        </form>
      )}
    </Page>
  );
}

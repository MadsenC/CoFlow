import { notFound } from "next/navigation";
import Link from "next/link";
import { Button, Input, List, Page } from "@/components/ui";
import { duplicateProject, duplicateRundown } from "@/components/views/actions";
import { ViewLinks } from "@/components/views/ViewLinks";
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
    <Page
      title={project.name}
      back={{ href: `/w/${project.workspace_id}`, label: "Projects" }}
      actions={
        canEdit(role) && (
          <form action={duplicateProject.bind(null, projectId)}>
            <button type="submit" className="text-sm text-neutral-500 hover:text-neutral-900">Duplicate project</button>
          </form>
        )
      }
    >
      <h2 className="mb-3 text-sm font-medium text-neutral-500">Rundowns</h2>
      <List empty="No rundowns yet.">
        {(rundowns ?? []).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
            <Link href={`/r/${r.id}`} className="mr-auto font-medium hover:underline">{r.name}</Link>
            <span className="text-sm text-neutral-500">{r.status}</span>
            <ViewLinks rundownId={r.id} />
            {canEdit(role) && (
              <form action={duplicateRundown.bind(null, r.id)}>
                <button type="submit" className="text-sm text-neutral-500 hover:text-neutral-900">Duplicate</button>
              </form>
            )}
          </li>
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

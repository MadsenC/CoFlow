import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Input, List, ListLink, Page } from "@/components/ui";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { createProject } from "./actions";

export default async function WorkspacePage({ params }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const { supabase } = await requireUser();
  const [{ data: workspace }, { data: projects }, role] = await Promise.all([
    supabase.from("workspaces").select("id, name").eq("id", workspaceId).maybeSingle(),
    supabase.from("projects").select("id, name, event_date").eq("workspace_id", workspaceId).order("event_date", { ascending: false, nullsFirst: true }),
    getRole(workspaceId),
  ]);
  if (!workspace) notFound();

  return (
    <Page
      title={workspace.name}
      back={{ href: "/app", label: "Workspaces" }}
      actions={<Link href={`/w/${workspaceId}/members`} className="text-sm underline">Members</Link>}
    >
      <h2 className="mb-3 text-sm font-medium text-neutral-500">Projects</h2>
      <List empty="No projects yet.">
        {(projects ?? []).map((p) => (
          <ListLink key={p.id} href={`/p/${p.id}`} title={p.name} meta={p.event_date ?? undefined} />
        ))}
      </List>
      {canEdit(role) && (
        <form action={createProject.bind(null, workspaceId)} className="mt-6 flex gap-2">
          <Input name="name" placeholder="New project (event) name" required className="flex-1" />
          <Input name="event_date" type="date" />
          <Button type="submit">Create project</Button>
        </form>
      )}
    </Page>
  );
}

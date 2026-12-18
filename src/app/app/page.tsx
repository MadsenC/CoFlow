import { Button, Input, List, ListLink, Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { createWorkspace } from "./actions";

export default async function WorkspacesPage() {
  const { supabase, email } = await requireUser();
  const { data: workspaces } = await supabase.from("workspaces").select("id, name").order("created_at");

  return (
    <Page
      title="Workspaces"
      actions={
        <form action="/auth/signout" method="post" className="flex items-center gap-3 text-sm text-neutral-500">
          {email}
          <button className="underline">Sign out</button>
        </form>
      }
    >
      <List empty="No workspaces yet. Create one to get started.">
        {(workspaces ?? []).map((w) => (
          <ListLink key={w.id} href={`/w/${w.id}`} title={w.name} />
        ))}
      </List>
      <form action={createWorkspace} className="mt-6 flex gap-2">
        <Input name="name" placeholder="New workspace name" required className="flex-1" />
        <Button type="submit">Create workspace</Button>
      </form>
    </Page>
  );
}

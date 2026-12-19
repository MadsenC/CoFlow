import { Card, Initials, Input, Page, SectionTitle, SignOut } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import Link from "next/link";
import { createWorkspace } from "./actions";

export default async function WorkspacesPage() {
  const { supabase, email } = await requireUser();
  const [{ data: workspaces }, { data: projects }] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("created_at"),
    supabase.from("projects").select("workspace_id"),
  ]);
  const list = workspaces ?? [];
  const countOf = (id: string) => (projects ?? []).filter((p) => p.workspace_id === id).length;

  return (
    <Page title="Workspaces" subtitle="Each workspace is a team with its own events, rundowns and members." barRight={<SignOut email={email} />}>
      {list.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">Create your first workspace</h2>
          <p className="mt-1 text-sm text-muted">Usually your company or production team.</p>
          <CreateWorkspace className="mx-auto mt-6 max-w-md" />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((w) => {
              const count = countOf(w.id);
              return (
                <Link key={w.id} href={`/w/${w.id}`} className="group rounded-xl border border-line bg-surface p-5 transition-colors hover:border-accent/60 hover:bg-surface-2">
                  <Initials name={w.name} className="size-11 text-sm" />
                  <h2 className="mt-4 truncate font-semibold group-hover:text-accent">{w.name}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {count} {count === 1 ? "event" : "events"}
                  </p>
                </Link>
              );
            })}
          </div>
          <div className="mt-10">
            <SectionTitle>New workspace</SectionTitle>
            <CreateWorkspace className="max-w-xl" />
          </div>
        </>
      )}
    </Page>
  );
}

function CreateWorkspace({ className = "" }: { className?: string }) {
  return (
    <form action={createWorkspace} className={`flex gap-2 ${className}`}>
      <Input name="name" placeholder="Workspace name" required className="flex-1" />
      <SubmitButton pendingLabel="Creating…">Create workspace</SubmitButton>
    </form>
  );
}

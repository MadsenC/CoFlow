import { Card, Initials, Page, SignOut } from "@/components/ui";
import { Chip } from "@/components/studio/Section";
import { isPlatformAdmin, requireUser } from "@/lib/auth";
import Link from "next/link";

export default async function WorkspacesPage() {
  const { supabase, email } = await requireUser();
  const [{ data: workspaces }, { data: projects }, admin] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("created_at"),
    supabase.from("projects").select("workspace_id"),
    isPlatformAdmin(),
  ]);
  const list = workspaces ?? [];
  const countOf = (id: string) => (projects ?? []).filter((p) => p.workspace_id === id).length;

  return (
    <Page
      title="Workspaces"
      subtitle="Each workspace is a team with its own events, rundowns and members."
      barRight={
        <div className="flex items-center gap-4">
          {admin && (
            <Link href="/admin" className="rounded-full px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg">
              Admin
            </Link>
          )}
          <SignOut email={email} />
        </div>
      }
    >
      {list.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">No workspaces yet</h2>
          <p className="mt-1 text-sm text-muted">
            {admin
              ? "You're not in any workspace. Create customer organizations from Admin."
              : "Your account isn't in a workspace yet. Ask your organization's CoFlow owner to add you."}
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((w) => {
            const count = countOf(w.id);
            return (
              <Link key={w.id} href={`/w/${w.id}`} className="group animate-row-in rounded-2xl border border-line bg-bg p-5 transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lg hover:shadow-black/5">
                <div className="flex items-start justify-between">
                  <Initials name={w.name} className="size-11 rounded-xl text-sm" />
                  <span className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden>
                    →
                  </span>
                </div>
                <h2 className="mt-4 truncate font-semibold">{w.name}</h2>
                <div className="mt-2">
                  <Chip label={count === 1 ? "event" : "events"}>{count}</Chip>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </Page>
  );
}

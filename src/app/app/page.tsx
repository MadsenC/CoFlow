import Link from "next/link";
import { List, ListLink, Page } from "@/components/ui";
import { isPlatformAdmin, requireUser } from "@/lib/auth";

export default async function WorkspacesPage() {
  const { supabase, email } = await requireUser();
  const [{ data: workspaces }, admin] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("created_at"),
    isPlatformAdmin(),
  ]);

  return (
    <Page
      title="Workspaces"
      actions={
        <div className="flex items-center gap-3 text-sm text-neutral-500">
          {admin && (
            <Link href="/admin" className="font-medium underline">
              Admin
            </Link>
          )}
          <form action="/auth/signout" method="post" className="flex items-center gap-3">
            {email}
            <button className="underline">Sign out</button>
          </form>
        </div>
      }
    >
      <List
        empty={
          admin
            ? "You're not in any workspace. Create customer organizations from Admin."
            : "Your account isn't in a workspace yet. Ask your organization's CoFlow owner to add you."
        }
      >
        {(workspaces ?? []).map((w) => (
          <ListLink key={w.id} href={`/w/${w.id}`} title={w.name} />
        ))}
      </List>
    </Page>
  );
}

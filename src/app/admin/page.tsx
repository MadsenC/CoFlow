import { Button, Input, List, ListLink, Page } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import type { AdminWorkspaceSummary } from "@/lib/database.types";
import { createOrganization } from "./actions";

export default async function AdminPage() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.rpc("admin_workspaces");
  const orgs = (data ?? []) as AdminWorkspaceSummary[];

  return (
    <Page title="Customer organizations" back={{ href: "/app", label: "Workspaces" }}>
      <section className="mb-8 rounded-lg border border-neutral-200 p-4">
        <h2 className="mb-1 font-medium">New organization</h2>
        <p className="mb-3 text-sm text-neutral-500">
          The owner gets access right away if they already have an account, otherwise as soon as they sign in with that email.
        </p>
        <form action={createOrganization} className="flex flex-wrap gap-2">
          <Input name="name" placeholder="Organization name, e.g. Texas Tech" required className="min-w-48 flex-1" />
          <Input name="owner_email" type="email" placeholder="Owner email" required className="min-w-48 flex-1" />
          <Input name="plan" placeholder="Plan" defaultValue="standard" className="w-28" />
          <Button type="submit">Create</Button>
        </form>
      </section>
      <List empty="No organizations yet.">
        {orgs.map((o) => (
          <ListLink
            key={o.id}
            href={`/admin/${o.id}`}
            title={o.name}
            meta={`${o.plan} · ${o.members} member${o.members === 1 ? "" : "s"}${o.invites ? ` · ${o.invites} invited` : ""} · ${o.projects} project${o.projects === 1 ? "" : "s"}`}
          />
        ))}
      </List>
    </Page>
  );
}

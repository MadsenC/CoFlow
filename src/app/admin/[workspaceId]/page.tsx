import { notFound } from "next/navigation";
import { Button, Input, Page, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import type { AdminWorkspace } from "@/lib/database.types";
import { removeOrganizationMember, setOrganizationMember, updateOrganization } from "../actions";

const ROLES = ["owner", "editor", "viewer"] as const;

export default async function AdminOrganizationPage({ params }: PageProps<"/admin/[workspaceId]">) {
  const { workspaceId } = await params;
  const { supabase } = await requireAdmin();
  const { data } = await supabase.rpc("admin_workspace", { ws: workspaceId });
  const org = data as AdminWorkspace | null;
  if (!org) notFound();
  const setMember = setOrganizationMember.bind(null, workspaceId);

  return (
    <Page title={org.name} back={{ href: "/admin", label: "Organizations" }}>
      <form action={updateOrganization.bind(null, workspaceId)} className="mb-8 flex flex-wrap gap-2">
        <Input name="name" defaultValue={org.name} required aria-label="Name" className="min-w-48 flex-1" />
        <Input name="plan" defaultValue={org.plan} aria-label="Plan" className="w-28" />
        <Button type="submit">Save</Button>
      </form>

      <h2 className="mb-3 font-medium">Users</h2>
      {org.members.length + org.invites.length === 0 ? (
        <p className="text-sm text-neutral-500">No users yet. Add an owner below.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {org.members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                {m.display_name ? `${m.display_name} · ` : ""}
                {m.email}
              </span>
              <div className="flex items-center gap-2">
                <form action={setMember} className="flex gap-2">
                  <input type="hidden" name="email" value={m.email} />
                  <Select name="role" defaultValue={m.role} aria-label="Role">
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </Select>
                  <Button type="submit">Save</Button>
                </form>
                <form action={removeOrganizationMember.bind(null, workspaceId, m.user_id, null)}>
                  <button className="text-sm text-red-600 underline">Remove</button>
                </form>
              </div>
            </li>
          ))}
          {org.invites.map((i) => (
            <li key={i.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span className="text-neutral-500">{i.email} (not signed in yet)</span>
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-500">{i.role}</span>
                <form action={removeOrganizationMember.bind(null, workspaceId, null, i.email)}>
                  <button className="text-sm text-red-600 underline">Cancel</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form action={setMember} className="mt-6 flex flex-wrap gap-2">
        <Input name="email" type="email" placeholder="user@customer.edu" required className="min-w-48 flex-1" />
        <Select name="role" defaultValue="editor" aria-label="Role">
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </Select>
        <Button type="submit">Add user</Button>
      </form>
    </Page>
  );
}

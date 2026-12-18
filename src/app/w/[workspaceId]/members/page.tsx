import { notFound } from "next/navigation";
import { Button, Input, Page, Select } from "@/components/ui";
import { getRole, requireUser } from "@/lib/auth";
import { inviteMember, removeMember, setMemberRole } from "../actions";

const ROLES = ["owner", "editor", "viewer"] as const;

export default async function MembersPage({ params }: PageProps<"/w/[workspaceId]/members">) {
  const { workspaceId } = await params;
  const { supabase, userId } = await requireUser();
  const role = await getRole(workspaceId);
  if (!role) notFound();
  const isOwner = role === "owner";

  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from("workspace_members").select("user_id, role").eq("workspace_id", workspaceId),
    isOwner ? supabase.from("workspace_invites").select("id, email, role").eq("workspace_id", workspaceId) : Promise.resolve({ data: [] }),
  ]);
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = await supabase.from("profiles").select("id, email, display_name").in("id", ids);
  const nameOf = (id: string) => {
    const p = profiles?.find((x) => x.id === id);
    return p?.display_name || p?.email || id;
  };

  return (
    <Page title="Members" back={{ href: `/w/${workspaceId}`, label: "Projects" }}>
      <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
        {(members ?? []).map((m) => (
          <li key={m.user_id} className="flex items-center justify-between gap-3 px-4 py-3">
            <span>{nameOf(m.user_id)}{m.user_id === userId && " (you)"}</span>
            {isOwner ? (
              <div className="flex items-center gap-2">
                <form action={setMemberRole.bind(null, workspaceId, m.user_id)} className="flex gap-2">
                  <Select name="role" defaultValue={m.role}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </Select>
                  <Button type="submit" className="bg-neutral-600">Save</Button>
                </form>
                <form action={removeMember.bind(null, workspaceId, m.user_id)}>
                  <button className="text-sm text-red-600 underline">Remove</button>
                </form>
              </div>
            ) : (
              <span className="text-sm text-neutral-500">{m.role}</span>
            )}
          </li>
        ))}
        {(invites ?? []).map((i) => (
          <li key={i.id} className="flex items-center justify-between px-4 py-3 text-neutral-500">
            <span>{i.email} (invited)</span>
            <span className="text-sm">{i.role}</span>
          </li>
        ))}
      </ul>
      {isOwner && (
        <form action={inviteMember.bind(null, workspaceId)} className="mt-6 flex gap-2">
          <Input name="email" type="email" placeholder="teammate@example.com" required className="flex-1" />
          <Select name="role" defaultValue="editor">
            <option value="editor">editor</option>
            <option value="viewer">viewer</option>
          </Select>
          <Button type="submit">Invite</Button>
        </form>
      )}
    </Page>
  );
}

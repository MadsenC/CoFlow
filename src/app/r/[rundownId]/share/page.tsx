// Guest-link management for a rundown. Owned by the real-time + show caller workstream.
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyLinkButton } from "@/components/live/CopyLinkButton";
import { LiveNav } from "@/components/live/LiveNav";
import { Button, Input, Page, Select } from "@/components/ui";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import type { GuestLink, GuestView } from "@/lib/database.types";
import { createGuestLink, deleteGuestLink, revokeGuestLink } from "./actions";

const VIEW_LABELS: Record<GuestView, string> = {
  follow: "Follow (read-only rundown that tracks the caller)",
  timer: "Speaker timer",
  display: "Display",
};

// Server-rendered once per request; outside render so the purity lint rule holds.
function currentTimeMs() {
  return Date.now();
}

function linkState(link: GuestLink, now: number): { label: string; active: boolean } {
  if (link.revoked_at) return { label: "Revoked", active: false };
  if (link.expires_at && Date.parse(link.expires_at) <= now) return { label: "Expired", active: false };
  if (link.expires_at) return { label: `Expires ${new Date(link.expires_at).toLocaleDateString("en-US", { dateStyle: "medium" })}`, active: true };
  return { label: "Active", active: true };
}

export default async function SharePage({ params }: PageProps<"/r/[rundownId]/share">) {
  const { rundownId } = await params;
  const { supabase } = await requireUser();
  const { data: rundown } = await supabase.from("rundowns").select("id, name, workspace_id").eq("id", rundownId).maybeSingle();
  if (!rundown) notFound();
  const role = await getRole(rundown.workspace_id);

  if (!canEdit(role)) {
    return (
      <Page title={`Share “${rundown.name}”`} back={{ href: `/r/${rundownId}`, label: "Rundown" }}>
        <p className="text-sm text-neutral-600">Only owners and editors can create guest links.</p>
      </Page>
    );
  }

  const { data: links } = await supabase.from("guest_links").select("*").eq("rundown_id", rundownId).order("created_at", { ascending: false });
  const now = currentTimeMs();

  return (
    <Page title={`Share “${rundown.name}”`} back={{ href: `/r/${rundownId}`, label: "Rundown" }} actions={<LiveNav rundownId={rundownId} current="share" />}>
      <p className="mb-6 text-sm text-neutral-600">
        Guest links open one read-only view of this rundown without an account. Anyone with the link can see it until you revoke it or it
        expires. Team members can follow live from{" "}
        <Link href={`/r/${rundownId}/call`} className="underline">
          Call show
        </Link>
        .
      </p>

      <form action={createGuestLink.bind(null, rundownId)} className="mb-8 grid gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-[1fr_1fr_auto_auto]">
        <Input name="label" placeholder="Label, e.g. Stage manager" maxLength={80} />
        <Select name="view" defaultValue="follow" aria-label="View">
          {(Object.keys(VIEW_LABELS) as GuestView[]).map((v) => (
            <option key={v} value={v}>
              {VIEW_LABELS[v]}
            </option>
          ))}
        </Select>
        <Select name="expires" defaultValue="never" aria-label="Expires">
          <option value="never">Never expires</option>
          <option value="1">Expires in 1 day</option>
          <option value="7">Expires in 7 days</option>
          <option value="30">Expires in 30 days</option>
        </Select>
        <Button type="submit">Create link</Button>
      </form>

      {(links ?? []).length === 0 ? (
        <p className="text-sm text-neutral-500">No guest links yet.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {(links ?? []).map((link) => {
            const state = linkState(link, now);
            const path = `/g/${link.token}`;
            return (
              <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {link.label || "Untitled link"} <span className="text-sm font-normal text-neutral-500">· {link.view}</span>
                  </p>
                  <p className={`text-xs ${state.active ? "text-emerald-700" : "text-neutral-500"}`}>{state.label}</p>
                </div>
                {state.active && (
                  <>
                    <Link href={path} target="_blank" className="text-xs text-neutral-600 underline">
                      Open
                    </Link>
                    <CopyLinkButton path={path} />
                    <form action={revokeGuestLink.bind(null, link.id)}>
                      <button type="submit" className="rounded-md border border-red-300 px-2 py-1 text-xs text-red-700 hover:bg-red-50">
                        Revoke
                      </button>
                    </form>
                  </>
                )}
                {!state.active && (
                  <form action={deleteGuestLink.bind(null, link.id)}>
                    <button type="submit" className="rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-50">
                      Delete
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

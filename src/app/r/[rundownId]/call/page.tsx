// Show caller and live follow page for members. Owned by the real-time + show caller workstream.
import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveNav } from "@/components/live/LiveNav";
import { ShowCaller } from "@/components/live/ShowCaller";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { fetchLiveSnapshot } from "@/lib/realtime/snapshot";

export default async function CallShowPage({ params }: PageProps<"/r/[rundownId]/call">) {
  const { rundownId } = await params;
  const { supabase, userId, email } = await requireUser();
  const snapshot = await fetchLiveSnapshot(supabase, rundownId);
  if (!snapshot) notFound();

  const workspaceId = snapshot.rundown.workspace_id;
  const [role, { data: project }, { data: members }] = await Promise.all([
    getRole(workspaceId),
    supabase.from("projects").select("id, time_zone").eq("id", snapshot.rundown.project_id).maybeSingle(),
    supabase.from("workspace_members").select("user_id").eq("workspace_id", workspaceId),
  ]);
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, email, display_name")
    .in("id", (members ?? []).map((m) => m.user_id));

  const names: Record<string, string> = {};
  for (const p of profiles ?? []) names[p.id] = p.display_name || p.email.split("@")[0] || "Member";
  const me = { userId, name: names[userId] ?? (email.split("@")[0] || "Me") };

  return (
    <>
      <header className="flex items-center justify-between gap-4 border-b border-neutral-200 bg-white px-6 py-3">
        <div className="min-w-0">
          <Link href={`/p/${snapshot.rundown.project_id}`} className="text-sm text-neutral-500 hover:text-neutral-900">
            ← Project
          </Link>
          <h1 className="truncate text-lg font-semibold">{snapshot.rundown.name}</h1>
        </div>
        <LiveNav rundownId={rundownId} current="call" />
      </header>
      <ShowCaller initial={snapshot} me={me} canCall={canEdit(role)} timeZone={project?.time_zone ?? "UTC"} names={names} />
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Initials, Input, Page, SectionTitle, SignOut, buttonStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { EventActions } from "@/components/events/EventActions";
import { createProject } from "./actions";

export default async function WorkspacePage({ params, searchParams }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const { supabase, email } = await requireUser();
  let projectsQuery = supabase
    .from("projects")
    .select("id, name, event_date, venue, notes, time_zone")
    .eq("workspace_id", workspaceId)
    .order("event_date", { ascending: false, nullsFirst: true });
  if (query) projectsQuery = projectsQuery.ilike("name", `%${query.replace(/[%_]/g, "\\$&")}%`);
  const [{ data: workspace }, { data: projects }, { data: rundowns }, role] = await Promise.all([
    supabase.from("workspaces").select("id, name").eq("id", workspaceId).maybeSingle(),
    projectsQuery,
    supabase.from("rundowns").select("project_id").eq("workspace_id", workspaceId),
    getRole(workspaceId),
  ]);
  if (!workspace) notFound();
  const list = projects ?? [];
  const editable = canEdit(role);
  const cols = editable ? "grid-cols-[1fr_10rem_6rem_2.5rem]" : "grid-cols-[1fr_10rem_6rem]";

  return (
    <Page
      title={workspace.name}
      subtitle="Events"
      crumbs={[{ href: `/w/${workspaceId}`, label: workspace.name }]}
      barRight={<SignOut email={email} />}
      actions={
        <>
          <form className="relative">
            <Input name="q" defaultValue={query} placeholder="Search events" aria-label="Search events" className="w-56 pl-8" />
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden>
              ⌕
            </span>
          </form>
          <Link href={`/w/${workspaceId}/members`} className={buttonStyles.secondary}>
            Members
          </Link>
        </>
      }
    >
      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-muted">
          {query ? `No events match "${query}".` : "No events yet. Create one below to start building rundowns."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className={`grid ${cols} gap-4 border-b border-line px-5 py-2.5 text-xs font-semibold tracking-wider text-muted uppercase max-sm:hidden`}>
            <span>Event</span>
            <span>Date</span>
            <span className="text-right">Rundowns</span>
            {editable && <span className="sr-only">Actions</span>}
          </div>
          <ul className="divide-y divide-line">
            {list.map((p) => {
              const count = (rundowns ?? []).filter((r) => r.project_id === p.id).length;
              return (
                <li key={p.id} className="flex items-center transition-colors hover:bg-surface-2">
                  <Link href={`/p/${p.id}`} className="group grid min-w-0 flex-1 grid-cols-[1fr_10rem_6rem] items-center gap-4 py-3.5 pl-5 max-sm:grid-cols-1">
                    <span className="flex min-w-0 items-center gap-3">
                      <Initials name={p.name} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium group-hover:text-accent">{p.name}</span>
                        {p.venue && <span className="block truncate text-sm text-muted italic">{p.venue}</span>}
                      </span>
                    </span>
                    <span className="text-sm text-muted">{formatEventDate(p.event_date) ?? "No date"}</span>
                    <span className="text-right font-mono text-sm text-muted max-sm:text-left">{count}</span>
                  </Link>
                  {editable && (
                    <div className="flex w-[3.5rem] shrink-0 justify-center pr-2 pl-2">
                      <EventActions event={p} layout="menu" />
                    </div>
                  )}
                  {!editable && <span className="w-5 shrink-0" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {editable && (
        <Card className="mt-10 p-5">
          <SectionTitle>New event</SectionTitle>
          <form action={createProject.bind(null, workspaceId)} className="flex flex-wrap gap-2">
            <Input name="name" placeholder="Event name" required className="min-w-56 flex-1" />
            <Input name="venue" placeholder="Venue (optional)" className="min-w-40 flex-1" />
            <Input name="event_date" type="date" aria-label="Event date" />
            <SubmitButton pendingLabel="Creating…">Create event</SubmitButton>
          </form>
        </Card>
      )}
    </Page>
  );
}

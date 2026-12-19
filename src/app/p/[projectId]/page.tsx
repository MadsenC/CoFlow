import { notFound } from "next/navigation";
import Link from "next/link";
import { Card, Input, Page, SectionTitle, SignOut, buttonStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { duplicateRundown } from "@/components/views/actions";
import { EventActions } from "@/components/events/EventActions";
import { ViewLinks } from "@/components/views/ViewLinks";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { createRundown } from "./actions";

const STATUS_STYLES: Record<string, string> = {
  live: "bg-live/15 text-live",
  done: "bg-surface-3 text-muted",
};

export default async function ProjectPage({ params }: PageProps<"/p/[projectId]">) {
  const { projectId } = await params;
  const { supabase, email } = await requireUser();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, workspace_id, event_date, venue, notes, time_zone")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();
  const [{ data: rundowns }, role, { data: workspace }] = await Promise.all([
    supabase.from("rundowns").select("id, name, status, scheduled_start").eq("project_id", projectId).order("created_at"),
    getRole(project.workspace_id),
    supabase.from("workspaces").select("name").eq("id", project.workspace_id).maybeSingle(),
  ]);
  const editable = canEdit(role);
  const workspaceName = workspace?.name ?? "Workspace";
  const startFmt = new Intl.DateTimeFormat("en-US", { timeZone: project.time_zone, weekday: "short", hour: "numeric", minute: "2-digit" });
  const subtitle = [formatEventDate(project.event_date), project.venue].filter(Boolean).join(" · ");
  const list = rundowns ?? [];

  return (
    <Page
      title={project.name}
      subtitle={subtitle || undefined}
      crumbs={[
        { href: `/w/${project.workspace_id}`, label: workspaceName },
        { href: `/p/${projectId}`, label: project.name },
      ]}
      barRight={<SignOut email={email} />}
      actions={
        editable && <EventActions event={project} layout="buttons" />
      }
    >
      {project.notes && <p className="-mt-4 mb-8 max-w-3xl text-sm whitespace-pre-line text-muted">{project.notes}</p>}
      <SectionTitle>Rundowns</SectionTitle>
      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-muted">
          No rundowns yet. A rundown is one show or session, like &ldquo;Day 1 General Session&rdquo;.
        </p>
      ) : (
        <ul className="grid gap-3">
          {list.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="mr-auto min-w-0">
                  <div className="flex items-center gap-2">
                    <Link href={`/r/${r.id}`} className="truncate text-lg font-semibold hover:text-accent">
                      {r.name}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${STATUS_STYLES[r.status] ?? "bg-surface-3 text-muted"}`}>
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-muted">{r.scheduled_start ? `Starts ${startFmt.format(new Date(r.scheduled_start))}` : "No start time set"}</p>
                </div>
                <ViewLinks rundownId={r.id} />
                <div className="flex items-center gap-2">
                  {editable && (
                    <form action={duplicateRundown.bind(null, r.id)}>
                      <button type="submit" className={buttonStyles.ghost}>
                        Duplicate
                      </button>
                    </form>
                  )}
                  <Link href={`/r/${r.id}/call`} className={buttonStyles.secondary}>
                    Call show
                  </Link>
                  <Link href={`/r/${r.id}`} className={buttonStyles.primary}>
                    Open
                  </Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <Card className="mt-10 p-5">
          <SectionTitle>New rundown</SectionTitle>
          <form action={createRundown.bind(null, projectId)} className="flex gap-2">
            <Input name="name" placeholder="Rundown name" required className="flex-1" />
            <SubmitButton pendingLabel="Creating…">Create rundown</SubmitButton>
          </form>
        </Card>
      )}
    </Page>
  );
}

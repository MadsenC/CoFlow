import { notFound } from "next/navigation";
import Link from "next/link";
import { EmptyState, Input, Page, SignOut, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { Chip, CreatePopover, Section } from "@/components/studio/Section";
import { duplicateRundown } from "@/components/views/actions";
import { EventActions } from "@/components/events/EventActions";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { createRundown } from "./actions";

const STATUS: Record<string, { dot: string; label: string }> = {
  draft: { dot: "bg-faint", label: "Draft" },
  live: { dot: "bg-live animate-pulse", label: "Live" },
  done: { dot: "bg-ok", label: "Done" },
};

const VIEWS = [
  ["follow", "Follow"],
  ["timer", "Timer"],
  ["display", "Display"],
  ["print", "Print"],
] as const;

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
  const startFmt = new Intl.DateTimeFormat("en-US", { timeZone: project.time_zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const list = rundowns ?? [];

  return (
    <Page
      eyebrow="Event"
      title={project.name}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <Chip label="Date">{formatEventDate(project.event_date) ?? "Not set"}</Chip>
          {project.venue && <Chip label="Venue">{project.venue}</Chip>}
          <Chip label="Zone">{project.time_zone}</Chip>
        </span>
      }
      crumbs={[
        { href: `/w/${project.workspace_id}`, label: workspaceName },
        { href: `/p/${projectId}`, label: project.name },
      ]}
      barRight={<SignOut email={email} />}
      actions={
        editable && (
          <>
            <EventActions event={project} layout="buttons" />
            <CreatePopover label="New rundown">
              <form action={createRundown.bind(null, projectId)} className="grid gap-3">
                <h2 className="font-semibold">New rundown</h2>
                <p className="-mt-2 text-sm text-muted">One show or session, like &ldquo;Day 1 General Session&rdquo;.</p>
                <Input name="name" placeholder="Rundown name" required autoFocus />
                <SubmitButton pendingLabel="Creating…" className="justify-self-end rounded-full! px-3.5">
                  Create rundown
                </SubmitButton>
              </form>
            </CreatePopover>
          </>
        )
      }
    >
      {project.notes && (
        <details open className="group/notes mb-6 rounded-2xl border border-line bg-bg">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-[11px] font-semibold tracking-widest text-muted uppercase select-none [&::-webkit-details-marker]:hidden">
            <span className="-rotate-90 transition-transform duration-200 group-open/notes:rotate-0" aria-hidden>
              ⌄
            </span>
            Notes
          </summary>
          <p className="-mt-1 max-w-3xl px-5 pb-4 text-sm whitespace-pre-line text-muted">{project.notes}</p>
        </details>
      )}
      {list.length === 0 ? (
        <EmptyState>
          No rundowns yet. A rundown is one show or session, like &ldquo;Day 1 General Session&rdquo;.
          {editable && " Use New rundown to add one."}
        </EmptyState>
      ) : (
        <Section title="Rundowns" count={list.length}>
          <ul className="divide-y divide-line">
            {list.map((r) => {
              const status = STATUS[r.status] ?? STATUS.draft!;
              return (
                <li key={r.id} className="group flex animate-row-in flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-surface">
                  <div className="mr-auto min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className={`size-2 shrink-0 rounded-full ${status.dot}`} title={status.label} />
                      <Link href={`/r/${r.id}`} className="truncate font-semibold hover:text-accent">
                        {r.name}
                      </Link>
                      {r.status !== "draft" && <span className="text-[10px] font-semibold tracking-wider text-muted uppercase">{status.label}</span>}
                    </div>
                    <div className="mt-1.5 pl-4.5">
                      <Chip label="Start">{r.scheduled_start ? startFmt.format(new Date(r.scheduled_start)) : "Not set"}</Chip>
                    </div>
                  </div>
                  <nav aria-label="Show views" className="flex items-center rounded-full border border-line bg-surface p-0.5 text-sm">
                    {VIEWS.map(([slug, label]) => (
                      <Link key={slug} href={`/r/${r.id}/${slug}`} className="rounded-full px-2.5 py-1 text-muted transition-colors hover:bg-bg hover:text-fg hover:shadow-sm">
                        {label}
                      </Link>
                    ))}
                  </nav>
                  <div className="flex items-center gap-2">
                    {editable && (
                      <form action={duplicateRundown.bind(null, r.id)}>
                        <button type="submit" className={pillStyles.ghost}>
                          Duplicate
                        </button>
                      </form>
                    )}
                    <Link href={`/r/${r.id}/call`} className={pillStyles.secondary}>
                      Call show
                    </Link>
                    <Link href={`/r/${r.id}`} className={pillStyles.primary}>
                      Open
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </Page>
  );
}

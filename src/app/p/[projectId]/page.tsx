import { notFound } from "next/navigation";
import Link from "next/link";
import { EmptyState, Input, Page, Select, SignOut, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { Chip, CreatePopover, Section } from "@/components/studio/Section";
import { duplicateRundown } from "@/components/views/actions";
import { EventActions } from "@/components/events/EventActions";
import { EventLogo } from "@/components/events/EventLogo";
import { CrewList } from "@/components/events/CrewList";
import { EventFiles, type FileWithUrl } from "@/components/events/EventFiles";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { createRundown, setRundownTemplate } from "./actions";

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
    .select("id, name, workspace_id, event_date, venue, notes, time_zone, logo_path")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();
  const [{ data: rundowns }, role, { data: workspace }, { data: crew }, { data: folders }, { data: files }, { data: templates }, { data: eventNames }] = await Promise.all([
    supabase.from("rundowns").select("id, name, status, scheduled_start, is_template").eq("project_id", projectId).order("created_at"),
    getRole(project.workspace_id),
    supabase.from("workspaces").select("name").eq("id", project.workspace_id).maybeSingle(),
    supabase.from("event_crew").select("*").eq("project_id", projectId).order("created_at"),
    supabase.from("event_folders").select("*").eq("project_id", projectId).order("name"),
    supabase.from("event_files").select("*").eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("rundowns").select("id, name, project_id").eq("workspace_id", project.workspace_id).eq("is_template", true).order("name"),
    supabase.from("projects").select("id, name").eq("workspace_id", project.workspace_id),
  ]);
  // Storage is private: hand out short-lived signed links for the logo and files.
  const storage = supabase.storage.from(EVENT_FILES_BUCKET);
  const paths = [...(files ?? []).map((f) => f.storage_path), ...(project.logo_path ? [project.logo_path] : [])];
  const { data: signed } = paths.length ? await storage.createSignedUrls(paths, 60 * 60) : { data: [] };
  const urlOf = (path: string) => signed?.find((s) => s.path === path)?.signedUrl ?? null;
  const filesWithUrls: FileWithUrl[] = (files ?? []).map((f) => ({ ...f, url: urlOf(f.storage_path) }));
  const logoUrl = project.logo_path ? urlOf(project.logo_path) : null;
  const editable = canEdit(role);
  const workspaceName = workspace?.name ?? "Workspace";
  const startFmt = new Intl.DateTimeFormat("en-US", { timeZone: project.time_zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const list = rundowns ?? [];

  return (
    <Page
      eyebrow="Event"
      title={project.name}
      leading={<EventLogo name={project.name} url={logoUrl} workspaceId={project.workspace_id} projectId={projectId} editable={editable} />}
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
                <label className="grid gap-1 text-sm">
                  <span className="text-muted">Start from</span>
                  <Select name="template" defaultValue="">
                    <option value="">Blank rundown</option>
                    {(templates ?? []).length > 0 && (
                      <optgroup label="Templates">
                        {(templates ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.project_id !== projectId ? ` (${eventNames?.find((e) => e.id === t.project_id)?.name ?? "another event"})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </Select>
                  {(templates ?? []).length === 0 && <span className="text-xs text-faint">Mark a rundown as a template from its ⋯ menu to start new rundowns from it.</span>}
                </label>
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
                      {r.is_template && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-accent uppercase">Template</span>}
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
                    <Link href={`/r/${r.id}/call`} className={pillStyles.secondary}>
                      Call show
                    </Link>
                    <Link href={`/r/${r.id}`} className={pillStyles.primary}>
                      Open
                    </Link>
                    {editable && (
                      <details className="group/menu relative">
                        <summary aria-label={`More actions for ${r.name}`} className={`${pillStyles.ghost} size-8 list-none px-0 [&::-webkit-details-marker]:hidden`}>
                          ⋯
                        </summary>
                        <div className="absolute right-0 z-30 mt-1 w-52 animate-pop-in rounded-xl border border-line-strong bg-surface-2 p-1.5 shadow-2xl shadow-black/20">
                          <form action={duplicateRundown.bind(null, r.id)}>
                            <button type="submit" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-3">
                              Duplicate
                            </button>
                          </form>
                          <form action={setRundownTemplate.bind(null, projectId, r.id, !r.is_template)}>
                            <button type="submit" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-3">
                              {r.is_template ? "Remove from templates" : "Save as template"}
                            </button>
                          </form>
                        </div>
                      </details>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      <Section title="Files" count={filesWithUrls.length}>
        <EventFiles workspaceId={project.workspace_id} projectId={projectId} folders={folders ?? []} files={filesWithUrls} editable={editable} timeZone={project.time_zone} />
      </Section>
      <Section title="Crew" count={(crew ?? []).length}>
        <CrewList projectId={projectId} crew={crew ?? []} editable={editable} />
      </Section>
    </Page>
  );
}

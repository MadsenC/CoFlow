import { notFound } from "next/navigation";
import Link from "next/link";
import { EmptyState, Input, Page, Select, SignOut, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { Chip, CreatePopover, Section } from "@/components/studio/Section";
import { duplicateRundown } from "@/components/views/actions";
import { EventActions } from "@/components/events/EventActions";
import { EventLogo } from "@/components/events/EventLogo";
import { RundownDetailsButton } from "@/components/events/RundownDetails";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { gameNames, groupByGame } from "@/lib/event-games";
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

type RundownRow = {
  id: string;
  name: string;
  status: string;
  scheduled_start: string | null;
  is_template: boolean;
  game_name: string | null;
  show_date: string | null;
};
type Template = { id: string; name: string; label: string };

/** "Sat, Oct 16" for a Postgres date, without shifting it across time zones. */
function shortDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

export default async function ProjectPage({ params }: PageProps<"/p/[projectId]">) {
  const { projectId } = await params;
  const { supabase, email } = await requireUser();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, workspace_id, event_date, venue, notes, time_zone, logo_path")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();
  const [{ data: rundowns }, role, { data: workspace }, { data: templateRows }, { data: eventNames }, logo] = await Promise.all([
    supabase.from("rundowns").select("id, name, status, scheduled_start, is_template, game_name, show_date").eq("project_id", projectId).order("created_at"),
    getRole(project.workspace_id),
    supabase.from("workspaces").select("name").eq("id", project.workspace_id).maybeSingle(),
    supabase.from("rundowns").select("id, name, project_id").eq("workspace_id", project.workspace_id).eq("is_template", true).order("name"),
    supabase.from("projects").select("id, name").eq("workspace_id", project.workspace_id),
    // Storage is private: hand out a short-lived signed link for the logo.
    project.logo_path ? supabase.storage.from(EVENT_FILES_BUCKET).createSignedUrl(project.logo_path, 60 * 60) : null,
  ]);
  const logoUrl = logo?.data?.signedUrl ?? null;
  const editable = canEdit(role);
  const workspaceName = workspace?.name ?? "Workspace";
  const startFmt = new Intl.DateTimeFormat("en-US", { timeZone: project.time_zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const list: RundownRow[] = rundowns ?? [];
  const { ungrouped, games } = groupByGame(list);
  const names = gameNames(list);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: project.time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const templates: Template[] = (templateRows ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    label: t.project_id === projectId ? t.name : `${t.name} (${eventNames?.find((e) => e.id === t.project_id)?.name ?? "another event"})`,
  }));
  const datedGames = games.filter((g) => g.date);
  const range = datedGames.length ? [datedGames[0]!.date!, datedGames[datedGames.length - 1]!.date!] : null;

  const rows = (items: RundownRow[]) => (
    <ul className="divide-y divide-line">
      {items.map((r) => (
        <RundownItem key={r.id} r={r} projectId={projectId} editable={editable} names={names} startFmt={startFmt} />
      ))}
    </ul>
  );

  return (
    <Page
      eyebrow={games.length > 0 ? "Event · Season" : "Event"}
      title={project.name}
      leading={<EventLogo name={project.name} url={logoUrl} workspaceId={project.workspace_id} projectId={projectId} editable={editable} />}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          {project.event_date || !range ? <Chip label="Date">{formatEventDate(project.event_date) ?? "Not set"}</Chip> : null}
          {games.length > 0 && <Chip label={games.length === 1 ? "Game" : "Games"}>{games.length}</Chip>}
          {range && <Chip label="Dates">{range[0] === range[1] ? shortDate(range[0]) : `${shortDate(range[0])} → ${shortDate(range[1])}`}</Chip>}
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
                <p className="-mt-2 text-sm text-muted">One show, like &ldquo;Pregame&rdquo;. For a season, put it in a game so each game&rsquo;s rundowns stay together.</p>
                <NewRundownFields templates={templates} />
                <div className="grid grid-cols-[1fr_9.5rem] gap-2">
                  <label className="grid gap-1 text-sm">
                    <span className="text-muted">Game or session (optional)</span>
                    <Input name="game_name" list="event-games" placeholder="e.g. vs. Baylor" maxLength={120} className="min-w-0" />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span className="text-muted">Date</span>
                    <Input name="show_date" type="date" className="min-w-0" />
                  </label>
                </div>
                <datalist id="event-games">
                  {names.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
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
      {list.length === 0 && (
        <EmptyState>
          No rundowns yet. Use this event for one show, or for a whole season: give each rundown a game (like &ldquo;vs. Baylor&rdquo;) and they&rsquo;re grouped by game.
          {editable && " Start with New rundown."}
        </EmptyState>
      )}
      {ungrouped.length > 0 && (
        <Section title={games.length > 0 ? "Other rundowns" : "Rundowns"} count={ungrouped.length}>
          {rows(ungrouped)}
        </Section>
      )}
      {games.length > 0 && <h2 className="mt-8 mb-3 text-[11px] font-semibold tracking-widest text-muted uppercase">Games &amp; sessions</h2>}
      {games.map((g) => {
        const past = !!g.date && g.date < today;
        return (
          <Section
            key={g.key}
            title={g.name ?? (g.date ? shortDate(g.date) : "Game")}
            count={g.rundowns.length}
            defaultOpen={!past}
            meta={
              <>
                {g.date && g.name && <Chip label="Date">{shortDate(g.date)}</Chip>}
                {past && <span className="text-[10px] font-semibold tracking-wider text-faint uppercase">Past</span>}
                {g.date === today && <span className="text-[10px] font-semibold tracking-wider text-live uppercase">Today</span>}
              </>
            }
          >
            {rows(g.rundowns)}
            {editable && (
              <details className="group/add border-t border-dashed border-line">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm text-muted transition-colors select-none hover:text-fg [&::-webkit-details-marker]:hidden">
                  <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-current transition-transform group-open/add:rotate-45">+</span>
                  Add a rundown to {g.name ?? "this game"}
                </summary>
                <form action={createRundown.bind(null, projectId)} className="flex animate-fade-in flex-wrap items-end gap-2 px-5 pb-4">
                  <input type="hidden" name="game_name" value={g.name ?? ""} />
                  <input type="hidden" name="show_date" value={g.date ?? ""} />
                  <div className="grid min-w-64 flex-1 grid-cols-[1fr_14rem] gap-2">
                    <NewRundownFields templates={templates} compact />
                  </div>
                  <SubmitButton pendingLabel="Creating…" className="rounded-full! px-3.5">
                    Create
                  </SubmitButton>
                </form>
              </details>
            )}
          </Section>
        );
      })}
    </Page>
  );
}

/** Name and "start from template" fields, shared by the New rundown forms. */
function NewRundownFields({ templates, compact }: { templates: Template[]; compact?: boolean }) {
  const select = (
    <Select name="template" defaultValue="" aria-label="Start from" className="min-w-0">
      <option value="">Blank rundown</option>
      {templates.length > 0 && (
        <optgroup label="Templates">
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </optgroup>
      )}
    </Select>
  );
  if (compact)
    return (
      <>
        <Input name="name" placeholder="Rundown name, e.g. Pregame" required aria-label="Rundown name" className="min-w-0" />
        {select}
      </>
    );
  return (
    <>
      <Input name="name" placeholder="Rundown name" required autoFocus />
      <label className="grid gap-1 text-sm">
        <span className="text-muted">Start from</span>
        {select}
        {templates.length === 0 && <span className="text-xs text-faint">Mark a rundown as a template from its ⋯ menu to start new rundowns from it.</span>}
      </label>
    </>
  );
}

function RundownItem({ r, projectId, editable, names, startFmt }: { r: RundownRow; projectId: string; editable: boolean; names: string[]; startFmt: Intl.DateTimeFormat }) {
  const status = STATUS[r.status] ?? STATUS.draft!;
  return (
    <li className="group flex animate-row-in flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-surface">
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
            <div className="absolute right-0 z-30 mt-1 w-56 animate-pop-in rounded-xl border border-line-strong bg-surface-2 p-1.5 shadow-2xl shadow-black/20">
              <RundownDetailsButton projectId={projectId} rundown={r} games={names} />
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
}

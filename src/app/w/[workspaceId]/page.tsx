import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, Input, Page, SignOut, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { Chip, CreatePopover, DateTile, Section } from "@/components/studio/Section";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { EventActions, type EventSummary } from "@/components/events/EventActions";
import { createProject } from "./actions";
import { gameSchedule } from "@/lib/event-games";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";

/** Today's date ("2027-01-21") in a time zone, to split events into upcoming and past. */
function todayIn(timeZone: string, now: Date) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export default async function WorkspacePage({ params, searchParams }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const { supabase, email } = await requireUser();
  let projectsQuery = supabase
    .from("projects")
    .select("id, name, event_date, venue, notes, time_zone, logo_path")
    .eq("workspace_id", workspaceId)
    .order("event_date", { ascending: true, nullsFirst: false });
  if (query) projectsQuery = projectsQuery.ilike("name", `%${query.replace(/[%_]/g, "\\$&")}%`);
  const [{ data: workspace }, { data: projects }, { data: rundowns }, role] = await Promise.all([
    supabase.from("workspaces").select("id, name").eq("id", workspaceId).maybeSingle(),
    projectsQuery,
    supabase.from("rundowns").select("project_id, game_name, show_date").eq("workspace_id", workspaceId),
    getRole(workspaceId),
  ]);
  if (!workspace) notFound();
  const list = projects ?? [];
  const logoPaths = list.flatMap((p) => (p.logo_path ? [p.logo_path] : []));
  const { data: signed } = logoPaths.length ? await supabase.storage.from(EVENT_FILES_BUCKET).createSignedUrls(logoPaths, 60 * 60) : { data: [] };
  const logoOf = (p: { logo_path: string | null }) => (p.logo_path ? (signed?.find((s) => s.path === p.logo_path)?.signedUrl ?? null) : null);
  const editable = canEdit(role);
  const now = new Date();
  // A season (no single date, rundowns grouped into games) shows its next game, or its last once it's over.
  const infos = new Map(
    list.map((p) => {
      const own = (rundowns ?? []).filter((r) => r.project_id === p.id);
      const schedule = gameSchedule(own, todayIn(p.time_zone, now));
      const date = p.event_date ?? schedule.next ?? schedule.last;
      const past = !!date && date < todayIn(p.time_zone, now);
      return [p.id, { rundowns: own.length, games: schedule.games, next: schedule.next, date, past } satisfies EventInfo];
    }),
  );
  const infoOf = (p: EventRow) => infos.get(p.id)!;
  const byDate = (a: EventRow, b: EventRow) => {
    const [x, y] = [infoOf(a).date, infoOf(b).date];
    if (x === y) return a.name.localeCompare(b.name);
    if (!x) return 1;
    if (!y) return -1;
    return x < y ? -1 : 1;
  };
  const upcoming = list.filter((p) => !infoOf(p).past).sort(byDate);
  const past = list.filter((p) => infoOf(p).past).sort((a, b) => byDate(b, a));
  const total = list.length;
  const rundownTotal = (rundowns ?? []).length;

  return (
    <Page
      eyebrow="Workspace"
      title={workspace.name}
      subtitle={query ? `${total} ${total === 1 ? "event matches" : "events match"} “${query}”` : `${total} ${total === 1 ? "event" : "events"} · ${rundownTotal} ${rundownTotal === 1 ? "rundown" : "rundowns"}`}
      crumbs={[{ href: `/w/${workspaceId}`, label: workspace.name }]}
      barRight={<SignOut email={email} />}
      actions={
        <>
          <form className="relative">
            <Input name="q" defaultValue={query} placeholder="Search events" aria-label="Search events" className="w-56 rounded-full! border-line bg-bg pl-9" />
            <svg viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-faint" aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </form>
          <Link href={`/w/${workspaceId}/members`} className={pillStyles.secondary}>
            Members
          </Link>
          {editable && (
            <CreatePopover label="New event">
              <form action={createProject.bind(null, workspaceId)} className="grid gap-3">
                <h2 className="font-semibold">New event</h2>
                <Input name="name" placeholder="Event or season, e.g. 2027 Football" required autoFocus />
                <div className="grid grid-cols-2 gap-2">
                  <Input name="venue" placeholder="Venue (optional)" className="min-w-0" />
                  <Input name="event_date" type="date" aria-label="Event date" className="min-w-0" />
                </div>
                <SubmitButton pendingLabel="Creating…" className="justify-self-end rounded-full! px-3.5">
                  Create event
                </SubmitButton>
              </form>
            </CreatePopover>
          )}
        </>
      }
    >
      {total === 0 ? (
        <EmptyState>
          {query ? (
            <>
              No events match &ldquo;{query}&rdquo;.{" "}
              <Link href={`/w/${workspaceId}`} className="font-medium text-accent hover:underline">
                Clear search
              </Link>
            </>
          ) : editable ? (
            "No events yet. Use New event for a single show or a whole season, then add rundowns to it."
          ) : (
            "No events yet."
          )}
        </EmptyState>
      ) : (
        <>
          {upcoming.length > 0 && (
            <Section title="Upcoming" count={upcoming.length}>
              <EventRows events={upcoming} infoOf={infoOf} logoOf={logoOf} editable={editable} />
            </Section>
          )}
          {past.length > 0 && (
            <Section title="Past" count={past.length} defaultOpen={upcoming.length === 0 || !!query}>
              <EventRows events={past} infoOf={infoOf} logoOf={logoOf} editable={editable} />
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

type EventRow = EventSummary & { logo_path: string | null };

type EventInfo = { rundowns: number; games: number; next: string | null; date: string | null; past: boolean };

/** "Sat, Oct 16" for a Postgres date, without shifting it across time zones. */
const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

function EventRows({ events, infoOf, logoOf, editable }: { events: EventRow[]; infoOf: (p: EventRow) => EventInfo; logoOf: (p: EventRow) => string | null; editable: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {events.map((p) => {
        const info = infoOf(p);
        const count = info.rundowns;
        const when =
          info.games > 0 && !p.event_date
            ? [`${info.games} ${info.games === 1 ? "game" : "games"}`, info.next ? `next ${shortDate(info.next)}` : info.date ? `ended ${shortDate(info.date)}` : null]
            : [formatEventDate(p.event_date) ?? "No date"];
        const logo = logoOf(p);
        return (
          <li key={p.id} className="group flex animate-row-in items-center gap-2 pr-3 transition-colors hover:bg-surface">
            <Link href={`/p/${p.id}`} className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pl-5">
              <DateTile date={info.date} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  {logo && (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={logo} alt="" className="size-5 shrink-0 rounded object-contain" />
                  )}
                  <span className="truncate font-medium">{p.name}</span>
                </span>
                <span className="block truncate text-sm text-muted">{[...when, p.venue].filter(Boolean).join(" · ")}</span>
              </span>
              <Chip label={count === 1 ? "rundown" : "rundowns"} className="max-sm:hidden">
                {count}
              </Chip>
              <span className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden>
                →
              </span>
            </Link>
            {editable ? <EventActions event={p} layout="menu" /> : <span className="w-2" />}
          </li>
        );
      })}
    </ul>
  );
}

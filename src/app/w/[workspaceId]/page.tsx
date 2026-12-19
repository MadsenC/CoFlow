import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, Input, Page, SignOut, pillStyles } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { Chip, CreatePopover, DateTile, Section } from "@/components/studio/Section";
import { canEdit, getRole, requireUser } from "@/lib/auth";
import { formatEventDate } from "@/lib/format";
import { EventActions, type EventSummary } from "@/components/events/EventActions";
import { createProject } from "./actions";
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
    supabase.from("rundowns").select("project_id").eq("workspace_id", workspaceId),
    getRole(workspaceId),
  ]);
  if (!workspace) notFound();
  const list = projects ?? [];
  const logoPaths = list.flatMap((p) => (p.logo_path ? [p.logo_path] : []));
  const { data: signed } = logoPaths.length ? await supabase.storage.from(EVENT_FILES_BUCKET).createSignedUrls(logoPaths, 60 * 60) : { data: [] };
  const logoOf = (p: { logo_path: string | null }) => (p.logo_path ? (signed?.find((s) => s.path === p.logo_path)?.signedUrl ?? null) : null);
  const editable = canEdit(role);
  const countOf = (id: string) => (rundowns ?? []).filter((r) => r.project_id === id).length;

  const now = new Date();
  const isPast = (p: EventRow) => !!p.event_date && p.event_date < todayIn(p.time_zone, now);
  const upcoming = list.filter((p) => !isPast(p));
  const past = list.filter(isPast).reverse();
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
                <Input name="name" placeholder="Event name, e.g. Homecoming 2027" required autoFocus />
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
            "No events yet. Use New event to create one, then add rundowns to it."
          ) : (
            "No events yet."
          )}
        </EmptyState>
      ) : (
        <>
          {upcoming.length > 0 && (
            <Section title="Upcoming" count={upcoming.length}>
              <EventRows events={upcoming} countOf={countOf} logoOf={logoOf} editable={editable} />
            </Section>
          )}
          {past.length > 0 && (
            <Section title="Past" count={past.length} defaultOpen={upcoming.length === 0 || !!query}>
              <EventRows events={past} countOf={countOf} logoOf={logoOf} editable={editable} />
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

type EventRow = EventSummary & { logo_path: string | null };

function EventRows({ events, countOf, logoOf, editable }: { events: EventRow[]; countOf: (id: string) => number; logoOf: (p: EventRow) => string | null; editable: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {events.map((p) => {
        const count = countOf(p.id);
        const logo = logoOf(p);
        return (
          <li key={p.id} className="group flex animate-row-in items-center gap-2 pr-3 transition-colors hover:bg-surface">
            <Link href={`/p/${p.id}`} className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pl-5">
              <DateTile date={p.event_date} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  {logo && (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={logo} alt="" className="size-5 shrink-0 rounded object-contain" />
                  )}
                  <span className="truncate font-medium">{p.name}</span>
                </span>
                <span className="block truncate text-sm text-muted">{[formatEventDate(p.event_date) ?? "No date", p.venue].filter(Boolean).join(" · ")}</span>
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

import "server-only";
import { io } from "next/cache";
import type { GuestRundown } from "@/lib/database.types";
import { byPosition } from "@/lib/ordering";
import { withGroupFlags } from "@/lib/timing";
import { createClient } from "@/lib/supabase/server";
import type { ViewData } from "./types";

type Client = Awaited<ReturnType<typeof createClient>>;

/** View data for a signed-in member. RLS limits it to workspaces they belong to; null if not visible. */
export async function memberViewData(supabase: Client, rundownId: string): Promise<ViewData | null> {
  const [{ data: rundown }, { data: columns }, { data: items }, { data: live }] = await Promise.all([
    supabase.from("rundowns").select("id, name, project_id, scheduled_start, target_end, status").eq("id", rundownId).maybeSingle(),
    supabase.from("rundown_columns").select("id, name, type, position").eq("rundown_id", rundownId).eq("hidden", false),
    supabase.from("rundown_items").select("id, kind, title, duration_seconds, notes, cells, position, color, hard_start, title_row, floated, locked, hidden, target_seconds, hide_time, actual_seconds").eq("rundown_id", rundownId),
    supabase.from("rundown_live_state").select("current_item_id, item_started_at, accumulated_offset_seconds").eq("rundown_id", rundownId).maybeSingle(),
  ]);
  if (!rundown) return null;
  const { data: project } = await supabase.from("projects").select("name, time_zone").eq("id", rundown.project_id).maybeSingle();
  await io(); // the Date.now() below must not run during a prerender
  return {
    view: null,
    rundown,
    projectName: project?.name ?? "",
    timeZone: project?.time_zone ?? "UTC",
    columns: (columns ?? []).sort(byPosition),
    items: withGroupFlags((items ?? []).sort(byPosition)),
    live: live ?? null,
    serverNow: Date.now(),
  };
}

/** View data for a guest link, or null if the link is unknown, expired or revoked. */
export async function guestViewData(supabase: Client, token: string): Promise<ViewData | null> {
  const { data } = await supabase.rpc("guest_rundown", { link_token: token });
  if (!data) return null;
  const g = data as unknown as GuestRundown;
  await io(); // the Date.now() below must not run during a prerender
  return {
    view: g.view,
    prompterColumn: g.prompter_column ?? null,
    rundown: g.rundown,
    projectName: g.project?.name ?? "",
    timeZone: g.project?.time_zone ?? "UTC",
    columns: [...g.columns].sort(byPosition),
    items: withGroupFlags([...g.items].sort(byPosition)),
    live: g.live,
    serverNow: Date.now(),
  };
}

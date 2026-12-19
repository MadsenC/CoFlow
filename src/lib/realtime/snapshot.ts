import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Rundown, RundownColumn, RundownItem, RundownLiveState } from "../database.types";
import { byPosition } from "../ordering";

/** Everything a live client needs for one rundown. Items and columns are sorted by position. */
export type LiveSnapshot = {
  rundown: Rundown;
  columns: RundownColumn[];
  items: RundownItem[];
  live: RundownLiveState | null;
};

/** Load a rundown snapshot with any Supabase client (server or browser). Null if not visible. */
export async function fetchLiveSnapshot(supabase: SupabaseClient<Database>, rundownId: string): Promise<LiveSnapshot | null> {
  const [rundown, columns, items, live] = await Promise.all([
    supabase.from("rundowns").select("*").eq("id", rundownId).maybeSingle(),
    supabase.from("rundown_columns").select("*").eq("rundown_id", rundownId),
    supabase.from("rundown_items").select("*").eq("rundown_id", rundownId),
    supabase.from("rundown_live_state").select("*").eq("rundown_id", rundownId).maybeSingle(),
  ]);
  const error = rundown.error ?? columns.error ?? items.error ?? live.error;
  if (error) throw new Error(error.message);
  if (!rundown.data) return null;
  return {
    rundown: rundown.data,
    columns: (columns.data ?? []).sort(byPosition),
    items: (items.data ?? []).sort(byPosition),
    live: live.data,
  };
}

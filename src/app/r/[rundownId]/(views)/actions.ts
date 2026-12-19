"use server";

import { memberViewData } from "@/components/views/data";
import { requireUser } from "@/lib/auth";

/** Fresh view data for polling show views. RLS limits it to the caller's workspaces. */
export async function loadRundownView(rundownId: string) {
  const { supabase } = await requireUser();
  return memberViewData(supabase, rundownId);
}

import "server-only";
import { notFound } from "next/navigation";
import { memberViewData } from "@/components/views/data";
import { requireUser } from "@/lib/auth";
import { loadRundownView } from "./actions";

/** Initial data and a bound polling action for a member's show view, or a 404. */
export async function memberView(rundownId: string) {
  const { supabase } = await requireUser();
  const initial = await memberViewData(supabase, rundownId);
  if (!initial) notFound();
  return { initial, load: loadRundownView.bind(null, rundownId) };
}

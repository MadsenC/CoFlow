"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { GuestView } from "@/lib/database.types";

const VIEWS: GuestView[] = ["follow", "timer", "display", "prompter"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPIRY_DAYS: Record<string, number | null> = { never: null, "1": 1, "7": 7, "30": 30 };

export async function createGuestLink(rundownId: string, formData: FormData) {
  const view = String(formData.get("view")) as GuestView;
  if (!VIEWS.includes(view)) throw new Error("Pick a view for the link");
  const label = String(formData.get("label") ?? "").trim() || null;
  const days = EXPIRY_DAYS[String(formData.get("expires") ?? "never")] ?? null;
  const expires_at = days == null ? null : new Date(Date.now() + days * 86_400_000).toISOString();

  // Column picks: when the "limit" box is ticked, only the ticked columns are shared.
  const limit = formData.get("limit_columns") === "on";
  const picked = formData.getAll("column").map(String).filter((id) => UUID.test(id));
  const column_ids = limit ? picked : null;
  const show_notes = formData.get("show_notes") === "on";
  const prompterRaw = String(formData.get("prompter_column") ?? "");
  const prompter_column = view === "prompter" && UUID.test(prompterRaw) ? prompterRaw : null;

  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("guest_links")
    .insert({ rundown_id: rundownId, view, label, expires_at, created_by: userId, column_ids, show_notes, prompter_column });
  if (error) throw new Error(error.message);
  refresh();
}

export async function revokeGuestLink(linkId: string) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("guest_links").update({ revoked_at: new Date().toISOString() }).eq("id", linkId).is("revoked_at", null);
  if (error) throw new Error(error.message);
  refresh();
}

export async function deleteGuestLink(linkId: string) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("guest_links").delete().eq("id", linkId);
  if (error) throw new Error(error.message);
  refresh();
}

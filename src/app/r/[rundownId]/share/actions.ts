"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { GuestView } from "@/lib/database.types";

const VIEWS: GuestView[] = ["follow", "timer", "display"];
const EXPIRY_DAYS: Record<string, number | null> = { never: null, "1": 1, "7": 7, "30": 30 };

export async function createGuestLink(rundownId: string, formData: FormData) {
  const view = String(formData.get("view")) as GuestView;
  if (!VIEWS.includes(view)) throw new Error("Pick a view for the link");
  const label = String(formData.get("label") ?? "").trim() || null;
  const days = EXPIRY_DAYS[String(formData.get("expires") ?? "never")] ?? null;
  const expires_at = days == null ? null : new Date(Date.now() + days * 86_400_000).toISOString();

  const { supabase, userId } = await requireUser();
  const { error } = await supabase.from("guest_links").insert({ rundown_id: rundownId, view, label, expires_at, created_by: userId });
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

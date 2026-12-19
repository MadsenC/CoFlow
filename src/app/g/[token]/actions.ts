"use server";

import { guestViewData } from "@/components/views/data";
import { createClient } from "@/lib/supabase/server";

/** Fresh view data for a guest link; null once the link is revoked or expired. */
export async function loadGuestView(token: string) {
  return guestViewData(await createClient(), token);
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { parseEventForm } from "@/lib/event-form";

export async function createRundown(projectId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("rundowns").insert({ project_id: projectId, name }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/r/${data.id}`);
}

/** Rename an event or change its date, venue, time zone or notes. RLS limits this to owners and editors. */
export async function updateProject(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const parsed = parseEventForm(formData);
  if ("error" in parsed) return parsed;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("projects").update(parsed.fields).eq("id", projectId).select("workspace_id").maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "You don't have permission to edit this event." };
  revalidatePath(`/p/${projectId}`);
  revalidatePath(`/w/${data.workspace_id}`);
  return {};
}

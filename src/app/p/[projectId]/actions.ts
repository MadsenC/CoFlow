"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { parseEventForm } from "@/lib/event-form";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";
import { isEventPath } from "@/lib/event-files";

type Result = { error?: string };

/** Game or session fields from a rundown form; blank values clear them. */
function gameFields(formData: FormData) {
  const game = String(formData.get("game_name") ?? "").trim().slice(0, 120);
  const date = String(formData.get("show_date") ?? "").trim();
  return { game_name: game || null, show_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null };
}

/**
 * Create a rundown, blank or copied from a template (`template` = a rundown id in the same workspace),
 * optionally inside a game or session of the event.
 */
export async function createRundown(projectId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const template = String(formData.get("template") ?? "");
  if (!name) return;
  const game = gameFields(formData);
  const { supabase } = await requireUser();
  if (template) {
    const { data: id, error } = await supabase.rpc("duplicate_rundown", { src: template, new_name: name, target_project: projectId });
    if (error) throw new Error(error.message);
    // A template's times belong to its own event, so the new rundown starts without them.
    await supabase.from("rundowns").update({ scheduled_start: null, target_end: null, ...game }).eq("id", id);
    redirect(`/r/${id}`);
  }
  const { data, error } = await supabase.from("rundowns").insert({ project_id: projectId, name, ...game }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/r/${data.id}`);
}

/** Rename a rundown or move it to another game or session (or out of one). */
export async function updateRundownDetails(projectId: string, rundownId: string, formData: FormData): Promise<Result> {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Give the rundown a name." };
  if (name.length > 200) return { error: "Keep the name under 200 characters." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("rundowns")
    .update({ name, ...gameFields(formData) })
    .eq("id", rundownId)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "You don't have permission to edit this rundown." };
  revalidatePath(`/p/${projectId}`);
  return {};
}

/** Mark a rundown as a template (or not), so it's offered when creating rundowns anywhere in the workspace. */
export async function setRundownTemplate(projectId: string, rundownId: string, isTemplate: boolean) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("rundowns").update({ is_template: isTemplate }).eq("id", rundownId);
  if (error) throw new Error(error.message);
  revalidatePath(`/p/${projectId}`);
}

/** Set (or clear, with null) the event logo. The previous logo's file is removed. */
export async function setEventLogo(projectId: string, logoPath: string | null): Promise<Result> {
  const { supabase } = await requireUser();
  const { data: project } = await supabase.from("projects").select("workspace_id, logo_path").eq("id", projectId).maybeSingle();
  if (!project) return { error: "Event not found." };
  if (logoPath && !isEventPath(logoPath, project.workspace_id, projectId)) return { error: "That logo isn't in this event." };
  const { data, error } = await supabase.from("projects").update({ logo_path: logoPath }).eq("id", projectId).select("id").maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "You don't have permission to edit this event." };
  if (project.logo_path && project.logo_path !== logoPath) await supabase.storage.from(EVENT_FILES_BUCKET).remove([project.logo_path]);
  revalidatePath(`/p/${projectId}`);
  revalidatePath(`/w/${project.workspace_id}`);
  return {};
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

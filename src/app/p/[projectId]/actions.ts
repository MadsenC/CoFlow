"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { parseEventForm } from "@/lib/event-form";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";
import { isEventPath } from "@/lib/event-files";

type Result = { error?: string };

/** Create a rundown, blank or copied from a template (`template` = a rundown id in the same workspace). */
export async function createRundown(projectId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const template = String(formData.get("template") ?? "");
  if (!name) return;
  const { supabase } = await requireUser();
  if (template) {
    const { data: id, error } = await supabase.rpc("duplicate_rundown", { src: template, new_name: name, target_project: projectId });
    if (error) throw new Error(error.message);
    // A template's times belong to its own event, so the new rundown starts without them.
    await supabase.from("rundowns").update({ scheduled_start: null, target_end: null }).eq("id", id);
    redirect(`/r/${id}`);
  }
  const { data, error } = await supabase.from("rundowns").insert({ project_id: projectId, name }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/r/${data.id}`);
}

/** Mark a rundown as a template (or not), so it's offered when creating rundowns anywhere in the workspace. */
export async function setRundownTemplate(projectId: string, rundownId: string, isTemplate: boolean) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("rundowns").update({ is_template: isTemplate }).eq("id", rundownId);
  if (error) throw new Error(error.message);
  revalidatePath(`/p/${projectId}`);
}

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------
const CREW_FIELDS = ["name", "role", "email", "phone", "notes"] as const;
type CrewField = (typeof CREW_FIELDS)[number];

export async function addCrew(projectId: string, formData: FormData): Promise<Result> {
  const value = (k: CrewField) => String(formData.get(k) ?? "").trim();
  const name = value("name");
  if (!name) return { error: "Add a name." };
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("event_crew")
    .insert({ project_id: projectId, name, role: value("role"), email: value("email"), phone: value("phone") });
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

export async function updateCrew(projectId: string, crewId: string, field: CrewField, value: string): Promise<Result> {
  if (!CREW_FIELDS.includes(field)) return { error: "Unknown field." };
  const text = value.trim();
  if (field === "name" && !text) return { error: "A crew member needs a name." };
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_crew").update({ [field]: text } as Partial<Record<CrewField, string>>).eq("id", crewId);
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

export async function deleteCrew(projectId: string, crewId: string): Promise<Result> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_crew").delete().eq("id", crewId);
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

// ---------------------------------------------------------------------------
// Folders and files. Uploads go straight from the browser to storage (RLS-checked);
// these actions record, move and delete them.
// ---------------------------------------------------------------------------
export async function createFolder(projectId: string, name: string): Promise<Result & { id?: string }> {
  const text = name.trim();
  if (!text) return { error: "Name the folder." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("event_folders").insert({ project_id: projectId, name: text }).select("id").single();
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return { id: data.id };
}

export async function renameFolder(projectId: string, folderId: string, name: string): Promise<Result> {
  const text = name.trim();
  if (!text) return { error: "Name the folder." };
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_folders").update({ name: text }).eq("id", folderId);
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

/** Deletes the folder only; its files move back to the top level. */
export async function deleteFolder(projectId: string, folderId: string): Promise<Result> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_folders").delete().eq("id", folderId);
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

export type UploadedFile = { name: string; storage_path: string; size_bytes: number; mime_type: string };

export async function recordFiles(projectId: string, folderId: string | null, files: UploadedFile[]): Promise<Result> {
  if (files.length === 0) return {};
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_files").insert(
    files.map((f) => ({
      project_id: projectId,
      folder_id: folderId,
      name: f.name.slice(0, 255) || "file",
      storage_path: f.storage_path,
      size_bytes: Math.max(0, Math.round(f.size_bytes)),
      mime_type: f.mime_type.slice(0, 200),
    })),
  );
  if (error) {
    // Don't leave orphaned uploads behind when the record can't be saved.
    await supabase.storage.from(EVENT_FILES_BUCKET).remove(files.map((f) => f.storage_path));
    return { error: error.message };
  }
  revalidatePath(`/p/${projectId}`);
  return {};
}

export async function moveFile(projectId: string, fileId: string, folderId: string | null): Promise<Result> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("event_files").update({ folder_id: folderId }).eq("id", fileId);
  if (error) return { error: error.message };
  revalidatePath(`/p/${projectId}`);
  return {};
}

export async function deleteFile(projectId: string, fileId: string): Promise<Result> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("event_files").delete().eq("id", fileId).select("storage_path").maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "You don't have permission to delete this file." };
  await supabase.storage.from(EVENT_FILES_BUCKET).remove([data.storage_path]);
  revalidatePath(`/p/${projectId}`);
  return {};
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

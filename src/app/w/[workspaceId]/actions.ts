"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { WorkspaceRole } from "@/lib/database.types";

export async function createProject(workspaceId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const eventDate = String(formData.get("event_date") ?? "") || null;
  const venue = String(formData.get("venue") ?? "").trim() || null;
  if (!name) return;
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("projects")
    .insert({ workspace_id: workspaceId, name, event_date: eventDate, venue })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`/p/${data.id}`);
}

export async function inviteMember(workspaceId: string, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const role = String(formData.get("role") ?? "editor") as WorkspaceRole;
  if (!email) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("invite_member", { ws: workspaceId, invite_email: email, invite_role: role });
  if (error) throw new Error(error.message);
  revalidatePath(`/w/${workspaceId}/members`);
}

export async function setMemberRole(workspaceId: string, userId: string, formData: FormData) {
  const role = String(formData.get("role")) as WorkspaceRole;
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("workspace_members")
    .update({ role })
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath(`/w/${workspaceId}/members`);
}

export async function removeMember(workspaceId: string, userId: string) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("workspace_members").delete().eq("workspace_id", workspaceId).eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath(`/w/${workspaceId}/members`);
}

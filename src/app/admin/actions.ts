"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import type { WorkspaceRole } from "@/lib/database.types";

const ROLES: WorkspaceRole[] = ["owner", "editor", "viewer"];
const field = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const roleOf = (f: FormData) => {
  const r = field(f, "role") as WorkspaceRole;
  return ROLES.includes(r) ? r : "editor";
};

export async function createOrganization(formData: FormData) {
  const name = field(formData, "name");
  const ownerEmail = field(formData, "owner_email");
  if (!name || !ownerEmail) return;
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_create_workspace", {
    ws_name: name,
    owner_email: ownerEmail,
    ws_plan: field(formData, "plan") || "standard",
  });
  if (error) throw new Error(error.message);
  redirect(`/admin/${data}`);
}

export async function updateOrganization(workspaceId: string, formData: FormData) {
  const name = field(formData, "name");
  if (!name) return;
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_update_workspace", { ws: workspaceId, ws_name: name, ws_plan: field(formData, "plan") });
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/${workspaceId}`);
}

export async function setOrganizationMember(workspaceId: string, formData: FormData) {
  const email = field(formData, "email");
  if (!email) return;
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_set_member", { ws: workspaceId, member_email: email, member_role: roleOf(formData) });
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/${workspaceId}`);
}

export async function removeOrganizationMember(workspaceId: string, userId: string | null, email: string | null) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_remove_member", { ws: workspaceId, member_user: userId, member_email: email });
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/${workspaceId}`);
}

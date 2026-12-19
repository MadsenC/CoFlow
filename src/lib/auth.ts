import "server-only";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { WorkspaceRole } from "@/lib/database.types";

/** Signed-in user and a server client, or a redirect to /login. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");
  return { supabase, userId: claims.sub, email: (claims.email as string | undefined) ?? "" };
}

/** The current user's role in a workspace, or null if not a member. */
export async function getRole(workspaceId: string): Promise<WorkspaceRole | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("workspace_role_of", { ws: workspaceId });
  return (data as WorkspaceRole | null) ?? null;
}

export const canEdit = (role: WorkspaceRole | null) => role === "owner" || role === "editor";

/** True if the signed-in user is CoFlow staff (a row in platform_admins). */
export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_platform_admin");
  return data === true;
}

/** Signed-in platform admin, or a 404 for everyone else. */
export async function requireAdmin() {
  const user = await requireUser();
  const { data } = await user.supabase.rpc("is_platform_admin");
  if (data !== true) notFound();
  return user;
}

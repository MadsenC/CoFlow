import "server-only";
import { redirect } from "next/navigation";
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

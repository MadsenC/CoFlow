"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

/** Copy a rundown (columns, items, cell values) into the same project, then open the copy. */
export async function duplicateRundown(rundownId: string) {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("duplicate_rundown", { src: rundownId });
  if (error) throw new Error(error.message);
  redirect(`/r/${data}`);
}

/** Copy a project and all of its rundowns, then open the copy. A blank or missing `name` gives "<name> (copy)". */
export async function duplicateProject(projectId: string, formData?: FormData) {
  const name = String(formData?.get("name") ?? "").trim();
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("duplicate_project", name ? { src: projectId, new_name: name } : { src: projectId });
  if (error) throw new Error(error.message);
  redirect(`/p/${data}`);
}

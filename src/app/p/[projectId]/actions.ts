"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export async function createRundown(projectId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("rundowns").insert({ project_id: projectId, name }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/r/${data.id}`);
}

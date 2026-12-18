"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export async function createWorkspace(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("create_workspace", { ws_name: name });
  if (error) throw new Error(error.message);
  redirect(`/w/${data}`);
}

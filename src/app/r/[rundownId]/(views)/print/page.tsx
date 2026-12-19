import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { memberViewData } from "@/components/views/data";
import { PrintView } from "@/components/views/PrintView";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Print · CoFlow" };

export default async function PrintPage({ params }: PageProps<"/r/[rundownId]/print">) {
  const { rundownId } = await params;
  const { supabase } = await requireUser();
  const data = await memberViewData(supabase, rundownId);
  if (!data) notFound();
  return <PrintView data={data} />;
}

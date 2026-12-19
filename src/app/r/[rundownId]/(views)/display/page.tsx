import type { Metadata } from "next";
import { DisplayView } from "@/components/views/DisplayView";
import { memberView } from "../load";

export const metadata: Metadata = { title: "Display · CoFlow" };

export default async function DisplayPage({ params }: PageProps<"/r/[rundownId]/display">) {
  const { rundownId } = await params;
  const { initial, load } = await memberView(rundownId);
  return <DisplayView initial={initial} load={load} />;
}

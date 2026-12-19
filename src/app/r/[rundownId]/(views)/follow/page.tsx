import type { Metadata } from "next";
import { FollowView } from "@/components/views/FollowView";
import { memberView } from "../load";

export const metadata: Metadata = { title: "Follow · CoFlow" };

export default async function FollowPage({ params }: PageProps<"/r/[rundownId]/follow">) {
  const { rundownId } = await params;
  const { initial, load } = await memberView(rundownId);
  return <FollowView initial={initial} load={load} />;
}

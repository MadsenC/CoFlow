import type { Metadata } from "next";
import { TimerView } from "@/components/views/TimerView";
import { memberView } from "../load";

export const metadata: Metadata = { title: "Timer · CoFlow" };

export default async function TimerPage({ params }: PageProps<"/r/[rundownId]/timer">) {
  const { rundownId } = await params;
  const { initial, load } = await memberView(rundownId);
  return <TimerView initial={initial} load={load} />;
}

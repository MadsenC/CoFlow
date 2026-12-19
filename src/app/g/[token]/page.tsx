import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guestViewData } from "@/components/views/data";
import { DisplayView } from "@/components/views/DisplayView";
import { FollowView } from "@/components/views/FollowView";
import { PrompterView } from "@/components/views/PrompterView";
import { TimerView } from "@/components/views/TimerView";
import { createClient } from "@/lib/supabase/server";
import { loadGuestView } from "./actions";

export const metadata: Metadata = { title: "CoFlow", robots: { index: false, follow: false } };

const VIEWS = { follow: FollowView, timer: TimerView, display: DisplayView } as const;

/** Guest link: no account needed. Shows the one view the link was made for. */
export default async function GuestPage({ params }: PageProps<"/g/[token]">) {
  const { token } = await params;
  const initial = await guestViewData(await createClient(), token);
  if (!initial?.view) notFound();
  const load = loadGuestView.bind(null, token);
  if (initial.view === "prompter") return <PrompterView initial={initial} load={load} source={null} />;
  const View = VIEWS[initial.view];
  return <View initial={initial} load={load} />;
}

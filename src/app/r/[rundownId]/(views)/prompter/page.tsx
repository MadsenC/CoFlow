import type { Metadata } from "next";
import { PrompterView } from "@/components/views/PrompterView";
import { memberView } from "../load";

export const metadata: Metadata = { title: "Prompter · CoFlow" };

export default async function PrompterPage({ params, searchParams }: PageProps<"/r/[rundownId]/prompter">) {
  const { rundownId } = await params;
  const { col } = await searchParams;
  const { initial, load } = await memberView(rundownId);
  return <PrompterView initial={initial} load={load} source={typeof col === "string" ? col : null} canPickSource />;
}

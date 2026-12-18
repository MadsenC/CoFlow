// Placeholder guest view. The show views workstream replaces this with follow/timer/display views.
import { notFound } from "next/navigation";
import type { GuestRundown } from "@/lib/database.types";
import { byPosition } from "@/lib/ordering";
import { createClient } from "@/lib/supabase/server";

export default async function GuestPage({ params }: PageProps<"/g/[token]">) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("guest_rundown", { link_token: token });
  if (!data) notFound();
  const guest = data as unknown as GuestRundown;

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-semibold">{guest.rundown.name}</h1>
      <ol className="mt-6 space-y-1">
        {[...guest.items].sort(byPosition).map((i) => (
          <li key={i.id} className={i.id === guest.live?.current_item_id ? "font-semibold" : ""}>{i.title}</li>
        ))}
      </ol>
    </main>
  );
}

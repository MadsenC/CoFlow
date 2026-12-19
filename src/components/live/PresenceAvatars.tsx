import { initials, type PresencePeer } from "@/lib/realtime/presence";

/** Who has this rundown open right now. */
export function PresenceAvatars({ peers, callerId }: { peers: PresencePeer[]; callerId: string | null }) {
  if (peers.length === 0) return null;
  return (
    <ul className="flex -space-x-2" aria-label="People viewing">
      {peers.map((p) => (
        <li
          key={p.userId}
          title={`${p.name}${p.isMe ? " (you)" : ""}${p.userId === callerId ? " · calling the show" : ""}`}
          className={`flex size-8 items-center justify-center rounded-full border-2 text-xs font-semibold ${
            p.userId === callerId ? "border-red-500 bg-red-50 text-red-700" : "border-white bg-neutral-200 text-neutral-700"
          }`}
        >
          {initials(p.name)}
        </li>
      ))}
    </ul>
  );
}

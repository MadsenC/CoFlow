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
            p.userId === callerId ? "border-live bg-live/10 text-live" : "border-white bg-surface-3 text-fg"
          }`}
        >
          {initials(p.name)}
        </li>
      ))}
    </ul>
  );
}

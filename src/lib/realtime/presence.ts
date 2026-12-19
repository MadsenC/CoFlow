// Presence payloads for a rundown channel. Pure functions.

export type PresenceUser = { userId: string; name: string };
/** What a person has selected in the editor: an item and, optionally, a field or column id. */
export type PresenceFocus = { itemId: string; field: string | null };
export type PresencePayload = PresenceUser & { focus: PresenceFocus | null; onlineAt: string };
export type PresencePeer = PresencePayload & { isMe: boolean };

/**
 * One entry per person from a Realtime presenceState() map, keeping their most recently
 * joined tab, sorted with yourself first and then by name.
 */
export function flattenPresence(state: Record<string, PresencePayload[]>, myUserId: string): PresencePeer[] {
  const peers: PresencePeer[] = [];
  for (const entries of Object.values(state)) {
    const latest = entries.reduce<PresencePayload | null>(
      (best, e) => (!best || e.onlineAt > best.onlineAt ? e : best),
      null,
    );
    if (latest?.userId) peers.push({ ...latest, isMe: latest.userId === myUserId });
  }
  return peers.sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name));
}

/** Up to two initials for an avatar. */
export function initials(name: string): string {
  const parts = name.trim().split(/[\s._@-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

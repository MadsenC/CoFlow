import type { ConnectionStatus } from "@/lib/realtime/hooks";

/** Shown while the live connection is down. Data on screen may be stale until it reconnects. */
export function ConnectionBanner({ status }: { status: ConnectionStatus }) {
  if (status === "live") return null;
  return (
    <div role="status" className="sticky top-0 z-20 bg-warn/15 px-4 py-2 text-center text-sm font-medium text-warn">
      {status === "connecting" ? "Connecting to live updates…" : "Reconnecting… changes will appear when the connection is back."}
    </div>
  );
}

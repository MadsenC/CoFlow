"use client";
// React hooks for live rundowns: server clock, ticking time, member sync with presence, and guest sync.

import type { RealtimeChannel, RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GuestRundown, Rundown, RundownColumn, RundownItem, RundownLiveState } from "../database.types";
import { byPosition } from "../ordering";
import { createClient } from "../supabase/client";
import { estimateClockOffset, type ClockSample } from "./clock";
import { flattenPresence, type PresenceFocus, type PresencePayload, type PresencePeer, type PresenceUser } from "./presence";
import { applyRowChange, type RowChange } from "./rows";
import { fetchLiveSnapshot, type LiveSnapshot } from "./snapshot";

export type ConnectionStatus = "connecting" | "live" | "reconnecting";
export type ServerClock = { offsetMs: number; synced: boolean; now: () => number };

const CLOCK_SAMPLES = 5;
const CLOCK_RESYNC_MS = 5 * 60_000;
const PING_SAFETY_POLL_MS = 30_000;

/** Device clock corrected to the database clock, which stamps item_started_at. */
export function useServerClock(): ServerClock {
  const [offsetMs, setOffset] = useState(0);
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    async function sync() {
      const samples: ClockSample[] = [];
      for (let i = 0; i < CLOCK_SAMPLES && !cancelled; i++) {
        const sentAt = Date.now();
        const { data, error } = await supabase.rpc("server_now");
        const receivedAt = Date.now();
        if (!error && data) samples.push({ sentAt, receivedAt, serverTime: Date.parse(data) });
      }
      const offset = estimateClockOffset(samples);
      if (!cancelled && offset != null) {
        setOffset(offset);
        setSynced(true);
      }
    }
    void sync();
    const timer = setInterval(sync, CLOCK_RESYNC_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return useMemo(() => ({ offsetMs, synced, now: () => Date.now() + offsetMs }), [offsetMs, synced]);
}

/** Server-corrected time that re-renders every `intervalMs`. Returns 0 during server rendering. */
export function useNow(clock: ServerClock, intervalMs = 200): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const timer = setInterval(onChange, intervalMs);
      return () => clearInterval(timer);
    },
    [intervalMs],
  );
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(clock.now() / intervalMs) * intervalMs,
    () => 0,
  );
}

/** Tracks channel status, browser offline events, and refetches when the tab wakes or reconnects. */
function useChannelLifecycle(setStatus: (s: ConnectionStatus) => void, refetch: () => void, channel: () => RealtimeChannel | null) {
  useEffect(() => {
    const offline = () => setStatus("reconnecting");
    const online = () => {
      refetch();
      if (channel()?.state === "joined") setStatus("live");
    };
    const visible = () => {
      if (document.visibilityState === "visible") refetch();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [setStatus, refetch, channel]);
}

/** Newer live-state row wins, so a late Realtime echo can't undo an RPC result already applied. */
function newerLive(current: RundownLiveState | null, next: RundownLiveState): RundownLiveState {
  return current && current.updated_at > next.updated_at ? current : next;
}

export type RundownSyncOptions = {
  /** Called for every remote item change, e.g. to flash a cell someone else overwrote. */
  onItemChange?: (change: RealtimePostgresChangesPayload<RundownItem>) => void;
};

/**
 * Live rundown for signed-in members: row changes via postgres_changes (RLS applies), presence
 * on channel `rundown:<id>`, and a full reload on every (re)connect so nothing is missed.
 */
export function useRundownSync(initial: LiveSnapshot, me: PresenceUser, options: RundownSyncOptions = {}) {
  const rundownId = initial.rundown.id;
  const { userId, name } = me;
  const [snapshot, setSnapshot] = useState(initial);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [peers, setPeers] = useState<PresencePeer[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const focusRef = useRef<PresenceFocus | null>(null);
  const onItemChangeRef = useRef(options.onItemChange);
  useEffect(() => {
    onItemChangeRef.current = options.onItemChange;
  });

  const refetch = useCallback(async () => {
    try {
      const next = await fetchLiveSnapshot(createClient(), rundownId);
      if (next) setSnapshot((s) => ({ ...next, live: next.live && s.live ? newerLive(s.live, next.live) : next.live }));
    } catch {
      // Keep showing the last good state; the next reconnect or wake retries.
    }
  }, [rundownId]);

  const track = useCallback(() => {
    const payload: PresencePayload = { userId, name, focus: focusRef.current, onlineAt: new Date().toISOString() };
    return channelRef.current?.track(payload);
  }, [userId, name]);

  useEffect(() => {
    const supabase = createClient();
    const filter = `rundown_id=eq.${rundownId}`;
    let cancelled = false;
    let connected = false;
    const channel = supabase.channel(`rundown:${rundownId}`, { config: { presence: { key: userId } } });
    channelRef.current = channel;

    channel
      .on<RundownItem>("postgres_changes", { event: "*", schema: "public", table: "rundown_items", filter }, (p) => {
        setSnapshot((s) => ({ ...s, items: applyRowChange(s.items, p as RowChange<RundownItem>).sort(byPosition) }));
        onItemChangeRef.current?.(p);
      })
      .on<RundownColumn>("postgres_changes", { event: "*", schema: "public", table: "rundown_columns", filter }, (p) => {
        setSnapshot((s) => ({ ...s, columns: applyRowChange(s.columns, p as RowChange<RundownColumn>).sort(byPosition) }));
      })
      .on<RundownLiveState>("postgres_changes", { event: "UPDATE", schema: "public", table: "rundown_live_state", filter }, (p) => {
        setSnapshot((s) => ({ ...s, live: newerLive(s.live, p.new) }));
      })
      .on<Rundown>("postgres_changes", { event: "UPDATE", schema: "public", table: "rundowns", filter: `id=eq.${rundownId}` }, (p) => {
        setSnapshot((s) => ({ ...s, rundown: p.new }));
      })
      .on("presence", { event: "sync" }, () => {
        setPeers(flattenPresence(channel.presenceState<PresencePayload>(), userId));
      })
      .subscribe((state) => {
        if (cancelled) return;
        if (state === "SUBSCRIBED") {
          connected = true;
          setStatus("live");
          void track();
          void refetch();
        } else {
          setStatus(connected ? "reconnecting" : "connecting");
        }
      });

    return () => {
      cancelled = true;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [rundownId, userId, refetch, track]);

  useChannelLifecycle(setStatus, refetch, useCallback(() => channelRef.current, []));

  /** Share what you have selected with other editors. */
  const setFocus = useCallback(
    (focus: PresenceFocus | null) => {
      focusRef.current = focus;
      void track();
    },
    [track],
  );

  /** Apply a live-state row returned by an RPC without waiting for the Realtime echo. */
  const applyLive = useCallback((live: RundownLiveState) => {
    setSnapshot((s) => ({ ...s, live: newerLive(s.live, live) }));
  }, []);

  return { ...snapshot, status, peers, setFocus, applyLive, refetch };
}

/**
 * Calls `onChange` whenever anything in a rundown changes (items, columns, rundown, live state,
 * guest links). The database sends data-free "changed" pings on topic `rundown-changes:<id>`,
 * so this works for guests too, who can't receive postgres_changes. Bursts are coalesced, and
 * `onChange` also runs on every (re)connect, on wake, and every 30s as a safety net.
 */
export function useRundownPings(rundownId: string, onChange: () => void): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const channelRef = useRef<RealtimeChannel | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedule = useCallback(() => {
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      onChangeRef.current();
    }, 100);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let connected = false;
    const channel = supabase.channel(`rundown-changes:${rundownId}`);
    channelRef.current = channel;
    channel.on("broadcast", { event: "changed" }, schedule).subscribe((state) => {
      if (cancelled) return;
      if (state === "SUBSCRIBED") {
        connected = true;
        setStatus("live");
        schedule();
      } else {
        setStatus(connected ? "reconnecting" : "connecting");
      }
    });
    const poll = setInterval(() => document.visibilityState === "visible" && schedule(), PING_SAFETY_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [rundownId, schedule]);

  useChannelLifecycle(setStatus, schedule, useCallback(() => channelRef.current, []));
  return status;
}

/** Live data for a guest link. `data` becomes null when the link is revoked or expires. */
export function useGuestSync(token: string, initial: GuestRundown) {
  const [data, setData] = useState<GuestRundown | null>(initial);
  const refetch = useCallback(async () => {
    const { data: next, error } = await createClient().rpc("guest_rundown", { link_token: token });
    if (!error) setData((next as unknown as GuestRundown | null) ?? null);
  }, [token]);
  const status = useRundownPings(initial.rundown.id, refetch);
  return { data, status, refetch };
}

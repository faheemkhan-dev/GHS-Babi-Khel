import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

/**
 * Live "X people are typing…" counter for the Results search box.
 *
 * Free-plan friendly:
 *  • LAZY — no Realtime connection exists until a visitor first focuses the
 *    roll number field. Visitors who never touch the field cost nothing.
 *  • Presence only: zero database queries, zero tables.
 *  • ONE shared channel per browser tab (module singleton), however many
 *    search boxes are mounted.
 *  • Once engaged, a visitor stays counted while they search and read their
 *    result card, until they leave the page / close the tab. If the tab is
 *    hidden the connection is dropped, and restored when they come back.
 *  • Fails silently: on any Realtime error the line just hides.
 *  • PEAK-DAY GUARD (result announcement day). Supabase Free allows only
 *    200 concurrent Realtime connections, 100 messages/s and 20 PRESENCE
 *    messages/s for the whole project — and every join/leave is fanned out
 *    to everyone in the room (n joiners → n² messages). Unbounded, a few
 *    hundred students typing roll numbers would throttle Realtime and drop
 *    the exam-attendance / profile channels too. So:
 *      – only a random 25 % of visitors ever join (decided once per load),
 *      – a visitor who finds the room already holding ROOM_CAP people leaves
 *        again at once (the room can never grow past ~ROOM_CAP),
 *      – 2G / data-saver connections never open a socket at all.
 *    The counter therefore shows a small sample, never a made-up number.
 */
const CHANNEL = "results-typing-presence";
const MAX_SHOWN = 99;
const PEER_KEY = `v-${Math.random().toString(36).slice(2, 10)}`;

let channel: RealtimeChannel | null = null;
let ready = false;
let remote = 0;                    // distinct visitors currently counted
const engaged = new Set<symbol>(); // search boxes in this tab that were focused
const listeners = new Set<() => void>();
let syncTimer: number | undefined;

// PERF (per-keystroke websocket fix): `channel.track()` broadcasts over the
// realtime socket. The old engage() sent one broadcast PER KEYSTROKE while a
// student typed their roll number — constant socket traffic exactly when the
// connection was also being asked to load the search. Presence state is a
// boolean ("this visitor is typing"), so per-keystroke updates carry zero
// information; one refresh every 2 s keeps the presence entry alive with
// ~30× less traffic while typing a 6-digit roll number.
// Supabase also allows only 5 presence calls per client per 30 s, so the
// refresh interval is 10 s (3 calls / 30 s) — the old 2 s (15 calls) was over.
const TRACK_THROTTLE_MS = 10_000;
let lastTrackAt = 0;

// ── Peak-day guard ─────────────────────────────────────────────────────────
// Every visitor ALWAYS sees the line for themselves (purely local — no socket,
// no database). SAMPLE_RATE only decides who also opens the shared Realtime
// presence connection to be counted by others; ROOM_CAP still bounds the room.
const SAMPLE_RATE = 0.5;    // share of visitors allowed to join the shared room
const ROOM_CAP = 30;        // a newcomer seeing this many people already leaves
const sampledIn = Math.random() < SAMPLE_RATE;
let blocked = false;        // room was full for this tab → never reconnect
let firstSync = true;       // cap is judged once per connection (newcomers only)

function networkTooSlow(): boolean {
  if (typeof navigator === "undefined") return false;
  const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!c) return false;
  return !!c.saveData || c.effectiveType === "slow-2g" || c.effectiveType === "2g";
}
const usable = () => sampledIn && !blocked && !networkTooSlow();

const emit = () => listeners.forEach(l => l());

function open() {
  if (channel || document.hidden || !usable()) return;
  firstSync = true;
  try {
    const ch = supabase.channel(CHANNEL, { config: { presence: { key: PEER_KEY } } });
    channel = ch;
    ch.on("presence", { event: "sync" }, () => {
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        const state = ch.presenceState() as Record<string, { typing?: boolean }[]>;
        // Room already full when this tab arrived → leave instead of adding
        // to the fan-out (only the first sync of a connection is judged, so
        // people who were there first are never kicked out).
        if (firstSync) {
          firstSync = false;
          if (Object.keys(state).length >= ROOM_CAP) {
            blocked = true;
            try { void ch.untrack(); } catch { /* ignore */ }
            close();
            return;
          }
        }
        remote = Math.min(Object.values(state).filter(l => l.some(p => p.typing)).length, MAX_SHOWN);
        emit();
      }, 80);
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        ready = true;
        if (engaged.size) { lastTrackAt = Date.now(); void ch.track({ typing: true }); }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        ready = false; remote = 0; emit();
      }
    });
  } catch { channel = null; }
}

function close() {
  window.clearTimeout(syncTimer);
  const ch = channel;
  channel = null; ready = false; remote = 0;
  emit();
  if (ch) { try { void supabase.removeChannel(ch); } catch { /* ignore */ } }
}

function onVisibility() {
  if (document.hidden) close();
  else if (engaged.size) open();
}
let visBound = false;

export function useTypingPresence() {
  const id = useRef(Symbol("typing")).current;
  const [, force] = useState(0); // re-render this box after release()

  const count = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => remote,
    () => 0,
  );

  // Re-render when this tab is turned away (room full).
  const isBlocked = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => blocked,
    () => true,
  );

  /** Call when the roll number field is focused / used. */
  const engage = useCallback(() => {
    // Always mark this box as engaged FIRST — the visitor sees
    // "1 person is typing…" immediately, even when they are not allowed to
    // open the shared socket (sampled out / room full / slow network).
    // That path costs nothing: no connection, no database query.
    if (!engaged.has(id)) { engaged.add(id); emit(); }
    if (!usable()) return;
    if (!visBound) { document.addEventListener("visibilitychange", onVisibility); visBound = true; }
    open();
    if (ready && channel) {
      const t = Date.now();
      if (t - lastTrackAt >= TRACK_THROTTLE_MS) {
        lastTrackAt = t;
        try { void channel.track({ typing: true }); } catch { /* ignore */ }
      }
    }
  }, [id]);

  /** Call on Reset: this visitor stops being counted (and the line disappears)
   *  until they focus / type in the roll number field again. */
  const release = useCallback(() => {
    engaged.delete(id);
    if (engaged.size === 0) {
      // Tell everyone else we stopped typing, then free the connection.
      try { void channel?.untrack(); } catch { /* ignore */ }
      close();
    }
    emit();
    force(n => n + 1);
  }, [id]);

  // Leaving the page (unmount) releases this visitor.
  useEffect(() => () => {
    engaged.delete(id);
    if (engaged.size === 0) close();
  }, [id]);

  const isEngaged = engaged.has(id);
  // Others' count only comes from the shared room; if this tab is not part of
  // it (sampled out / room full / slow network) it counts just the visitor
  // themselves, which is always true. Never an invented number.
  const roomCount = isBlocked || !sampledIn || networkTooSlow() ? 0 : count;
  // Optimistic: the visitor sees themselves counted instantly on focus,
  // before the first Presence sync arrives.
  const shown = isEngaged ? Math.max(roomCount, 1) : 0;
  return { count: shown, engaged: isEngaged, engage, release };
}

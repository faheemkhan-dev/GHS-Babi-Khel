import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { WifiOff } from "lucide-react";
import { SkeletonPage } from "./SkeletonPages";

// ─────────────────────────────────────────────────────────────────────────────
// RouteLoadingFallback — the <Suspense> fallback shown while any lazy-loaded
// page chunk is being fetched.
//
// SKELETON EDITION: instead of a spinning circle it now paints a page-shaped
// skeleton (gray blocks mirroring the page that is coming — navbar strip,
// hero, card grid). A skeleton communicates structure, not just "waiting",
// and the layout never jumps when the real page replaces it.
//
// The status machinery is unchanged and still matters on slow connections:
//   • first seconds:   the skeleton pulses silently (no text — the shape
//                       itself says "loading")
//   • taking longer:   a slim inline hint appears at the top: "Still loading
//                       this page…"
//   • device offline:  "You're offline — this page will load automatically
//                       once your connection is back." (+ a way back Home)
//
// It listens BOTH to browser online/offline events AND to the status events
// broadcast by importWithRecovery ("ghs-route-load-status"), so the message
// always matches what the import machinery is actually doing.
// ─────────────────────────────────────────────────────────────────────────────

const ROUTE_LOAD_STATUS_EVENT = "ghs-route-load-status";

type FallbackState = "loading" | "slow" | "offline";

export default function RouteLoadingFallback() {
  const navigate = useNavigate();
  const [state, setState] = useState<FallbackState>(() =>
    typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "loading"
  );

  useEffect(() => {
    const startedAt = Date.now();

    // Promote the silent skeleton to "slow connection…" after a few seconds,
    // so a slow fetch never looks like a frozen app.
    const slowCheck = window.setInterval(() => {
      if (Date.now() - startedAt > 5000) {
        setState((prev) => (prev === "loading" ? "slow" : prev));
      }
    }, 1000);

    const goOffline = () => setState("offline");
    const goOnline = () => setState((prev) => (prev === "offline" ? "loading" : prev));

    const onRouteLoadStatus = (event: Event) => {
      const status = (event as CustomEvent<{ status?: string }>).detail?.status;
      if (status === "offline-wait") {
        setState("offline");
      } else if (status === "retrying") {
        setState((prev) => (prev === "offline" ? "loading" : prev));
      } else if (status === "slow-retry") {
        setState((prev) => (prev === "loading" ? "slow" : prev));
      }
    };

    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    window.addEventListener(ROUTE_LOAD_STATUS_EVENT, onRouteLoadStatus);
    return () => {
      window.clearInterval(slowCheck);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
      window.removeEventListener(ROUTE_LOAD_STATUS_EVENT, onRouteLoadStatus);
    };
  }, []);

  // ── Offline: keep it explicit — a skeleton can't say "no connection" ──
  if (state === "offline") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="flex flex-col items-center gap-4 text-center max-w-sm">
          <img
            src="/icon-96.png"
            alt=""
            className="w-12 h-12 rounded-xl ring-1 ring-border object-cover"
            aria-hidden
          />
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground/70">
            GHS Babi Khel
          </p>
          <WifiOff className="w-8 h-8 text-destructive" />
          <p className="text-sm text-muted-foreground font-medium leading-relaxed">
            You're offline — this page will load automatically once your connection is back.
          </p>
          <button
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm font-semibold hover:bg-muted transition-all"
          >
            Back to Homepage (works offline)
          </button>
        </div>
      </div>
    );
  }

  // ── Loading / slow: page-shaped skeleton + slim status hint when slow ──
  return (
    <div className="relative min-h-screen">
      <SkeletonPage />
      {state === "slow" && (
        <p
          role="status"
          className="fixed inset-x-0 bottom-4 mx-auto w-fit max-w-[90vw] rounded-full border border-border/70 bg-card/95 px-4 py-2 text-center text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm"
        >
          Slow connection — still loading this page…
        </p>
      )}
    </div>
  );
}

import { useEffect, useState, type ReactNode, type ComponentType } from "react";

/* ── MotionProvider — LazyMotion without blocking the boot path ─────────────
   PERF (Lighthouse TBT/LCP fix, 2026-12): App.tsx used to statically import
   { LazyMotion, domAnimation } from "framer-motion", which pulled the whole
   137 KB vendor-motion chunk into the ENTRY graph — so every visitor's
   browser downloaded, parsed and evaluated framer-motion BEFORE first paint
   (measured: 820 ms of scripting on a throttled mobile CPU, the single
   largest removable cost in the Lighthouse bootup-time audit).

   This provider instead:
     1. renders the children IMMEDIATELY, with no LazyMotion wrapper;
     2. kicks off a dynamic import("framer-motion") right after mount
        (fetched in the background — never blocking first paint);
     3. once the module arrives (browser idle, ~1-2 s), re-wraps the
        children in <LazyMotion features={domAnimation}>.

   During the short provider-less window:
     • full `motion` components (Navbar, NavSearchDropdown, …) animate
       exactly as before — the full framer-motion library they belong to
       is simply part of the page chunk that imports them, and `motion`
       never needs a LazyMotion parent;
     • lightweight `m` components render STATIC (no entrance animations)
       for a moment — framer-motion's documented non-strict behaviour
       for m without LazyMotion: it renders un-animated and logs a dev
       warning instead of throwing. Deliberately NO `strict` prop here.

   Net effect: the hero/first paint no longer waits on 137 KB of animation
   engine, and animations come alive once the library lands. Nothing on the
   page depends on an animation to become VISIBLE — every m.reveal starts
   at opacity 0 only inside LazyMotion's feature-driven mount, which simply
   means the content shows immediately (better for LCP, not worse). */
export default function MotionProvider({ children }: { children: ReactNode }) {
  // The LazyMotion wrapper component, once framer-motion has arrived.
  const [Provider, setProvider] = useState<ComponentType<{ children: ReactNode }> | null>(null);

  useEffect(() => {
    let alive = true;
    import("framer-motion")
      .then(({ LazyMotion, domAnimation }) => {
        if (!alive) return;
        // Wrap lazily so the children keep rendering while the chunk loads.
        setProvider(() => (props: { children: ReactNode }) => (
          <LazyMotion features={domAnimation}>{props.children}</LazyMotion>
        ));
      })
      .catch(() => {
        /* framer-motion chunk failed to load (offline first visit): children
           keep rendering without LazyMotion — m components simply stay
           un-animated, which is exactly the degraded-but-working behaviour
           we want. Never crash the app over an animation library. */
      });
    return () => { alive = false; };
  }, []);

  if (Provider) return <Provider>{children}</Provider>;
  return <>{children}</>;
}

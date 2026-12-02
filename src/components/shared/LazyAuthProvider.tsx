import { lazy, Suspense, type ReactNode } from "react";
import { AuthBootContext } from "@/contexts/AuthBootContext";
import { useAuthBoot } from "@/contexts/AuthBootContext";

/* ── LazyAuthProvider — auth off the critical path ───────────────────────────
   PERF (entry-graph diet, 2026-12): App.tsx used to import AuthProvider (and
   therefore src/lib/supabase.ts → the whole 224 KB vendor-supabase chunk)
   statically, which forced a <link rel="modulepreload"> for supabase on the
   FIRST paint of every visitor — Lighthouse's unused-javascript audit showed
   80% of that chunk unused at load: a public visitor needs no auth code to
   read the homepage, and an admin needs it only after the app has booted.

   This wrapper loads the REAL AuthProvider module with a dynamic import
   immediately after first mount (a micro-task, not a Deferred bucket — auth
   must resolve ASAP for the Navbar's sign-in state and route guards) and
   renders children un-wrapped in the meantime. Consequences during the short
   un-wrapped window:

     • children render normally — public pages never read auth at all;
     • Navbar reads useAuth() via a safe fallback context (see
       src/contexts/AuthBootContext.tsx): user=null, loading=true — exactly
       the state a cold boot already shows for the first second, so the UI is
       indistinguishable from before for public visitors;
     • by the time a human could tap "Sign In" or navigate to /admin, the
       real AuthProvider has mounted and taken over.

   Net effect: vendor-supabase leaves the entry modulepreload list; the
   browser fetches it in parallel AFTER first paint instead of before it. */

// The real AuthProvider, loaded on demand.
const RealAuthProvider = lazy(() =>
  import("@/contexts/AuthContext").then((m) => ({ default: m.AuthProvider }))
);

export default function LazyAuthProvider({ children }: { children: ReactNode }) {
  const boot = useAuthBoot();
  return (
    <AuthBootContext.Provider value={boot}>
      <Suspense fallback={null}>
        <RealAuthProvider>{children}</RealAuthProvider>
      </Suspense>
    </AuthBootContext.Provider>
  );
}

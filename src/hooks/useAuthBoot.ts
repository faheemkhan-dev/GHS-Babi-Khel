import { useContext } from "react";
import { AuthContext } from "@/contexts/AuthContext";
import { AuthBootContext } from "@/contexts/AuthBootContext";

/* ── useAuth — real context with a pre-supabase fallback ──────────────────────
   Returns the REAL AuthContext value when the real AuthProvider has mounted,
   and the AuthBootContext fallback while it is still loading (see
   LazyAuthProvider.tsx for the architecture). This module exists so every
   consumer of the old `useAuth` export gets one hook that is safe at every
   point of the boot sequence.

   Both hooks are called unconditionally (rules-of-hooks): when the real
   context is present its value wins; the boot value is computed anyway and
   simply discarded — it is a cheap object literal + two localStorage reads
   on a synchronous path.

   PERF NOTE: this module DOES import AuthContext (and therefore supabase).
   It is only ever imported by modules that genuinely need the auth VALUE at
   render time — Navbar, route guards, admin tabs — and those live in page
   chunks, not the entry chunk (AdminProtectedRoute was made lazy for exactly
   this reason; Navbar's chunk loads with the page). */
export function useAuth() {
  const real = useContext(AuthContext);
  const boot = useContext(AuthBootContext);
  return real ?? boot ?? bootFallback();
}

// Last-resort default (called before LazyAuthProvider mounts its provider —
// only possible if a consumer renders outside the app tree, e.g. a stray
// test render). Same shape as the boot value.
function bootFallback() {
  return {
    user: null,
    session: null,
    profile: null,
    loading: true,
    hasCachedSession: false,
    sessionPending: false,
    signOut: async () => {},
    refreshProfile: async () => {},
  };
}

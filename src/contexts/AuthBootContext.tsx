import { createContext, useContext } from "react";
import type { Profile } from "@/contexts/AuthContext";

/* ── AuthBootContext — the pre-supabase auth state ───────────────────────────
   PERF companion to LazyAuthProvider: while the real AuthProvider (and the
   224 KB vendor-supabase chunk it needs) is still loading, useAuth() would
   throw "useAuth must be used within AuthProvider". This boot context gives
   those call sites the SAME shape with the exact state a cold boot already
   presents for its first moments:

     user: null, session: null, profile: cached-profile-or-null (read from
     localStorage synchronously so a signed-in admin's navbar renders its
     admin controls without waiting), loading: true, sessionPending:
     hasCachedSession(), hasCachedSession: boolean, signOut: no-op,
     refreshProfile: no-op.

   When RealAuthProvider mounts it provides the REAL AuthContext value and
   this fallback is shadowed — consumers read the genuine one from then on.

   The profile cache read mirrors AuthContext's own readCachedProfile()
   (same localStorage key, same shape). */

interface BootAuthValue {
  user: null;
  session: null;
  profile: Profile | null;
  loading: boolean;
  hasCachedSession: boolean;
  sessionPending: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const PROFILE_CACHE_KEY = "ghsbk_profile_cache";

function readCachedProfileBoot(): Profile | null {
  try {
    const raw = localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { userId?: string; profile?: Profile };
    return cached.profile ?? null;
  } catch {
    return null;
  }
}

function hasCachedSessionBoot(): boolean {
  try {
    return (
      Object.keys(localStorage).some(
        (k) => k.startsWith("sb-") && k.endsWith("-auth-token")
      ) || false
    );
  } catch {
    return false;
  }
}

export const AuthBootContext = createContext<BootAuthValue | null>(null);

export function useAuthBoot(): BootAuthValue {
  const ctx = useContext(AuthBootContext);
  if (ctx) return ctx;
  // Called before LazyAuthProvider mounted its boot context (should not
  // happen — LazyAuthProvider always provides it). Degrade safely.
  return {
    user: null,
    session: null,
    profile: readCachedProfileBoot(),
    loading: true,
    hasCachedSession: hasCachedSessionBoot(),
    sessionPending: hasCachedSessionBoot(),
    signOut: async () => {},
    refreshProfile: async () => {},
  };
}

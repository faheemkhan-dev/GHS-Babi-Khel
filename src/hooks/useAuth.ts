/**
 * useAuth — re-exported with a boot-phase fallback.
 *
 * All components that import { useAuth } from "@/hooks/useAuth" consume the
 * single shared AuthContext (fixes the old double-redirect bugs — see the
 * original notes in AuthContext.tsx).
 *
 * 2026-12 PERF NOTE: the real AuthProvider (and the 224 KB vendor-supabase
 * chunk it needs) now loads AFTER first paint via LazyAuthProvider. Until
 * it mounts, useAuth() returns the AuthBootContext fallback: user=null,
 * loading=true, profile from the localStorage cache — the same state a cold
 * boot shows for its first moments anyway. Public visitors never notice;
 * signed-in admins see their cached profile (admin controls in the navbar)
 * immediately and the live session takes over the moment supabase lands.
 *
 * IMPORTANT: this module MUST NOT `export * from "@/contexts/AuthContext"` —
 * that would drag the whole supabase client back into every importer's chunk.
 * The Profile type import below is erased at compile time and does not pull
 * the module into the runtime graph.
 */
export type { Profile } from "@/contexts/AuthContext";
export { useAuth } from "@/hooks/useAuthBoot";

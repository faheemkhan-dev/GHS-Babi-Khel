import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ═══════════════════════════════════════════════════════════════════════════
   SkeletonPages — page-shaped skeleton screens.

   WHY: the site used to show a small spinning circle ("Loading…") whenever a
   page chunk or a page's data was still arriving. A spinner communicates
   *waiting*; a skeleton communicates *structure* — gray blocks shaped exactly
   like the page that is coming, so the layout never jumps when the real
   content lands (no CLS, calmer perceived performance, works on slow 2G/3G
   links where this school's visitors often are).

   Every skeleton here mirrors an actual page family of GHS Babi Khel:
     • SkeletonPage        — generic public page (hero + card list) — the
                             <Suspense> fallback for lazy route chunks.
     • SkeletonAdminShell  — the admin dashboard layout (sidebar + header +
                             stat cards + table) for the auth guard.
     • SkeletonAuthPage    — centered auth card (sign-in / reset pages).
     • SkeletonListPage    — card/list pages (Notices, Teachers, Records).
     • SkeletonSearchPage  — search-card pages (Results, Roll-no slip).
   Blocks are .sk-block (gray + GPU-safe opacity pulse — see index.css; the
   site disables Tailwind's animate-pulse globally for Android Chrome, so the
   pulse comes from the .sk-block keyframes) and .sk-stagger offsets phases
   so a list of blocks doesn't blink in perfect unison.
   ═══════════════════════════════════════════════════════════════════════════ */

const Bar = ({ className }: { className?: string }) => (
  <div className={cn("sk-block h-3.5 rounded-sm", className)} />
);

const Box = ({ className, i = 0, children }: { className?: string; i?: number; children?: ReactNode }) => (
  <div
    className={cn("sk-block rounded-xl", className)}
    style={{ "--sk-i": i } as CSSProperties}
  >
    {children}
  </div>
);

/* ── Generic public page ────────────────────────────────────────────────────
   Mirrors the public site: page hero (title + subtitle lines) then a grid of
   content cards. Used as the route-chunk Suspense fallback. */
export function SkeletonPage() {
  return (
    <div className="min-h-screen bg-background" role="status" aria-label="Loading page">
      {/* top navigation strip */}
      <div className="border-b border-border/60 bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Bar className="h-7 w-9 rounded-md" />
          <Bar className="h-7 w-32 rounded-md sm:w-64" />
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:py-12">
        {/* hero */}
        <div className="space-y-3 text-center">
          <Bar className="mx-auto h-8 w-2/3 max-w-md sm:h-10" />
          <Bar className="mx-auto h-3.5 w-1/2 max-w-sm" />
        </div>

        {/* cards grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Box key={i} i={i} className="sk-stagger h-44 sm:h-52" />
          ))}
        </div>

        {/* wide content band */}
        <Box className="sk-stagger h-56 sm:h-64" />
      </div>
    </div>
  );
}

/* ── Admin dashboard shell ──────────────────────────────────────────────────
   Shown by AdminProtectedRoute while the admin session/profile resolves:
   desktop rail + content header + stat cards + table rows. */
export function SkeletonAdminShell() {
  return (
    <div className="flex min-h-screen bg-secondary/50" role="status" aria-label="Loading admin dashboard">
      {/* sidebar rail (desktop only — matches AdminLayout's 264px) */}
      <aside className="hidden w-[264px] shrink-0 border-r border-border/70 bg-card lg:block">
        <div className="space-y-5 p-4">
          <Bar className="h-9 w-40 rounded-lg" />
          <div className="space-y-2">
            {[...Array(7)].map((_, i) => (
              <div key={i} className="sk-block sk-stagger h-8 rounded-lg" style={{ "--sk-i": i } as CSSProperties} />
            ))}
          </div>
          <div className="space-y-2 pt-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="sk-block sk-stagger h-8 rounded-lg" style={{ "--sk-i": i } as CSSProperties} />
            ))}
          </div>
        </div>
      </aside>

      {/* main column */}
      <div className="min-w-0 flex-1">
        {/* mobile header */}
        <div className="flex h-14 items-center justify-between border-b border-border/70 bg-card px-3 lg:hidden">
          <Bar className="h-8 w-8 rounded-lg" />
          <Bar className="h-8 w-36 rounded-lg" />
        </div>

        <div className="mx-auto max-w-[1600px] space-y-5 p-3 sm:p-4 md:p-6">
          {/* page header */}
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-2">
              <Bar className="h-6 w-44 sm:h-8 sm:w-64" />
              <Bar className="h-3 w-56 sm:w-80" />
            </div>
            <Bar className="h-8 w-24 shrink-0 rounded-none sm:w-32" />
          </div>

          {/* stat cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <Box key={i} i={i} className="sk-stagger h-24" />
            ))}
          </div>

          {/* table card */}
          <Box className="sk-stagger overflow-hidden p-0">
            <div className="space-y-3 p-4">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Bar className="h-9 w-9 shrink-0 rounded-full" />
                  <Bar className="h-4 flex-1" />
                  <Bar className="hidden h-4 w-24 sm:block" />
                  <Bar className="hidden h-4 w-16 md:block" />
                </div>
              ))}
            </div>
          </Box>
        </div>
      </div>
    </div>
  );
}

/* ── Auth pages (centered card) ───────────────────────────────────────────── */
export function SkeletonAuthPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-secondary/60 p-4" role="status" aria-label="Loading">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border/60 bg-card p-6 shadow-sm sm:p-8">
        <div className="flex justify-center">
          <Bar className="h-12 w-12 rounded-xl" />
        </div>
        <Bar className="mx-auto h-5 w-2/3" />
        <div className="space-y-3">
          <Box className="h-11" />
          <Box className="h-11" />
        </div>
        <Box className="sk-stagger h-11 rounded-none" />
        <Bar className="mx-auto h-3 w-1/2" />
      </div>
    </div>
  );
}

/* ── Card/list pages (Notices, Teachers, Student Records …) ───────────────── */
export function SkeletonListPage({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading list">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Bar className="h-6 w-40 sm:h-8 sm:w-56" />
          <Bar className="h-3 w-48" />
        </div>
        <Bar className="h-8 w-28 shrink-0 rounded-none" />
      </div>
      <Box className="h-16" />
      <div className="space-y-2.5">
        {[...Array(rows)].map((_, i) => (
          <Box key={i} i={i} className="sk-stagger h-20 sm:h-24" />
        ))}
      </div>
    </div>
  );
}

/* ── Search pages (Results, Roll-no slip, Track …) ────────────────────────── */
export function SkeletonSearchPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4" role="status" aria-label="Loading search">
      <div className="space-y-2.5 text-center">
        <Bar className="mx-auto h-7 w-56 sm:h-9 sm:w-80" />
        <Bar className="mx-auto h-3 w-40" />
      </div>
      <Box className="space-y-0 p-5">
        <div className="space-y-3">
          <Box className="h-11 rounded-xl" />
          <Box className="h-11 rounded-xl" />
          <Box className="sk-stagger h-11 rounded-none" />
        </div>
      </Box>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[...Array(3)].map((_, i) => (
          <Box key={i} i={i} className="sk-stagger h-16" />
        ))}
      </div>
    </div>
  );
}

export default SkeletonPage;

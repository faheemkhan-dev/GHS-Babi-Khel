import { Suspense, useEffect, lazy } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startActivityTracking } from "@/lib/idlePolling";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
// PERF (LCP/TBT, 2026-12): framer-motion is NO LONGER statically imported
// here. It used to drag the whole 137 KB vendor-motion chunk into the ENTRY
// graph, so every visitor parsed + evaluated the animation engine before
// first paint (measured 820 ms of scripting on a throttled mobile CPU in
// Lighthouse's bootup-time audit). MotionProvider below loads it with a
// dynamic import AFTER first paint instead.
import MotionProvider from "./components/shared/MotionProvider";
import ErrorBoundary from "./components/shared/ErrorBoundary";
// PERF (entry diet): OfflineBanner statically imported framer-motion +
// lucide-react (WifiOff), which kept BOTH vendor chunks modulepreloaded on
// every first paint even though the banner only renders when the browser
// goes offline. It is now a lazy chunk fetched when its Deferred bucket
// mounts — zero cost while online, identical behaviour when offline.
const OfflineBanner = lazy(() =>
  import("./components/shared/OfflineBanner").then((m) => ({ default: m.default }))
);
import RouteLoadingFallback from "./components/shared/RouteLoadingFallback";
import RouteErrorBoundary from "./components/shared/RouteErrorBoundary";
import RouteProgressBar from "./components/shared/RouteProgressBar";
// Global MCQ-timer siren controller — fires the red flash + air-raid siren
// when the admin's MCQ timer reaches zero, NO MATTER which page the user
// is on (admin, public, auth — anywhere). See the component file for full
// design notes (background-tab handling, wake lock, mobile-locked behavior).
import { usePageTracker } from "./hooks/usePageTracker";
import ScrollToTopOnNavigate from "./components/shared/ScrollToTopOnNavigate";
import SiteSchema from "./components/seo/SiteSchema";
// PERF (entry diet): RouteSEOInjector + SiteSchema both statically imported
// useSchoolSettings → the supabase client → 224 KB vendor chunk into the
// ENTRY graph, though both components only mount after their Deferred
// buckets. RouteSEOInjector (the heavier one — it also carries the FAQ
// dataset and per-route JSON-LD builders) is now lazy; SiteSchema stays
// static for now (tiny, and its 2 s bucket is early) but see
// useSchoolSettings for how the supabase import got made lazy instead.
const RouteSEOInjector = lazy(() =>
  import("./components/seo/RouteSEOInjector").then((m) => ({ default: m.default }))
);
// PERF (entry diet): AdminProtectedRoute statically imported useAuth →
// AuthContext → lib/supabase → the 224 KB vendor-supabase chunk, keeping
// it modulepreloaded on every public visitor's first paint. The guard only
// ever matters on /admin (itself a lazy route), so it is now a lazy chunk
// loaded exactly when that route renders. useAuth's boot fallback covers
// the brief pre-supabase window with the same "loading=true" state the
// guard already handles.
const AdminProtectedRoute = lazy(() =>
  import("./components/layout/AdminProtectedRoute").then((m) => ({ default: m.default }))
);
// PERF (LCP, 2026-12): AuthProvider (and the 224 KB vendor-supabase chunk
// it pulls in) loads AFTER first paint — LazyAuthProvider renders children
// immediately and mounts the real provider via dynamic import. useAuth()
// consumers read a boot fallback until it arrives (see AuthBootContext).
import LazyAuthProvider from "./components/shared/LazyAuthProvider";
import { startBackgroundRoutePrefetch } from "@/lib/routePrefetch";
import { restoreHomepageCache, persistHomepageCache } from "@/lib/queryPersist";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import Deferred from "./components/shared/Deferred";

// PERF (LCP/TBT, 2026-12) — app-shell widgets become lazy chunks.
// CommandPalette (fuse.js + lucide + framer-motion), the Toaster and the
// PushPrompt only mount after the Deferred delay anyway; statically
// importing them meant their code sat in the ENTRY import graph and was
// parsed/evaluated BEFORE first paint even though none of them renders
// anything visible at boot. Each is now its own on-demand chunk fetched
// at the moment Deferred mounts it — the entry script shrinks by the size
// of all three, and the bootup script-evaluation cost drops accordingly.
// openCommandPalette() (the tiny CustomEvent bus the Navbar's search button
// uses) has been extracted into its own dependency-free module so the
// Navbar never needs the palette chunk loaded to trigger it.
const CommandPalette = lazy(() =>
  import("./components/shared/CommandPalette").then((m) => ({ default: m.default }))
);
const Toaster = lazy(() =>
  import("react-hot-toast").then((m) => ({ default: m.Toaster }))
);
const PushPrompt = lazy(() =>
  import("./components/shared/PushOptIn").then((m) => ({ default: m.PushPrompt }))
);

const PageTracker = () => { usePageTracker(); return null; };

// Restores offline-cached data (notices/teachers/
// school-settings/results) from IndexedDB on cold start so
// Home, About, Contact, Notices, and Results can paint
// instantly even with no network, then keeps that cache updated in the
// background whenever fresh data arrives. Scoped to a small allow-list of
// query keys — see src/lib/queryPersist.ts.
const OfflineCacheBootstrap = ({ queryClient }: { queryClient: QueryClient }) => {
  useEffect(() => {
    restoreHomepageCache(queryClient);
    const stopPersisting = persistHomepageCache(queryClient);
    return stopPersisting;
  }, [queryClient]);
  return null;
};

// Quietly pre-loads the JS for About/Contact/Notices/Results
// AND Admission once the homepage has finished
// its own work, so those pages are already cached and work offline even on
// a person's very first visit — not just after they've manually opened
// each page once while online.
//
// Uses the exact same import() calls App.tsx already uses to lazy-load
// these routes, so this is not a second/duplicate loading mechanism — it's
// just triggering the normal one early, in the background. Each import()
// is an ordinary fetch that the service worker's networkFirstAsset handler
// (see public/sw.js) caches exactly like a real visit would.
//
// Deliberately: only runs when online (no point trying while offline —
// there's nothing to fetch), waits until the browser is idle so it never
// competes with the homepage's own initial load, and silently does
// nothing on failure (this is a nice-to-have, should never visibly break anything).
//
// SPEED: the route list, prioritised order, sequential downloading and
// Data-Saver/2G awareness now live in lib/routePrefetch.ts — shared with
// the navbar's intent prefetch (hover/touch starts downloading a route's
// chunk before the click even completes, so navigation feels instant on
// slow internet). See startBackgroundRoutePrefetch() there.
function prefetchOfflineRoutes() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  startBackgroundRoutePrefetch();
}

const OfflineRoutePrefetch = () => {
  useEffect(() => {
    prefetchOfflineRoutes();
  }, []);
  return null;
};

// Crash-proof route loading (retry / recovery / stale-chunk handling) lives in
// src/lib/lazyWithRetry.ts so the admin dashboard's tabs share the same logic.

const Home             = lazyWithRetry(() => import("./pages/Home"));
const About            = lazyWithRetry(() => import("./pages/About"));
const Teachers         = lazyWithRetry(() => import("./pages/Teachers"));
const Notices          = lazyWithRetry(() => import("./pages/Notices"));
const Results          = lazyWithRetry(() => import("./pages/Results"));
const SignIn           = lazyWithRetry(() => import("./pages/auth/SignIn"));
const ForgotPassword   = lazyWithRetry(() => import("./pages/auth/ForgotPassword"));
const ResetPassword    = lazyWithRetry(() => import("./pages/auth/ResetPassword"));
const AuthCallback     = lazyWithRetry(() => import("./pages/auth/AuthCallback"));
const AdminDashboard   = lazyWithRetry(() => import("./pages/admin/AdminDashboard"));
const RollNoSlip       = lazyWithRetry(() => import("./pages/ExamRollNumbers"));
const NotFound         = lazyWithRetry(() => import("./pages/NotFound"));
const Admission        = lazyWithRetry(() => import("./pages/Admission"));
// Applicant Dashboard + Application View (GHSS-Ghallanai portal flow)
const AdmissionPortal  = lazyWithRetry(() => import("./pages/admission/AdmissionPortal"));
const ApplicationView  = lazyWithRetry(() => import("./pages/admission/ApplicationView"));
const AdmissionVerify  = lazyWithRetry(() => import("./pages/admission/AdmissionVerify"));
const Search           = lazyWithRetry(() => import("./pages/Search"));
const NoticeDetail     = lazyWithRetry(() => import("./pages/NoticeDetail"));
const Contact          = lazyWithRetry(() => import("./pages/Contact"));
const FAQ              = lazyWithRetry(() => import("./pages/FAQ"));
const MeritList        = lazyWithRetry(() => import("./pages/MeritList"));
const Duties           = lazyWithRetry(() => import("./pages/Duties"));

// The route-loading UI lives in src/components/shared/RouteLoadingFallback.tsx —
// it explains offline / slow-connection states instead of a bare spinner,
// and pairs with importWithRecovery() above to make slow/offline navigation
// recoverable instead of crashing into the root ErrorBoundary.

// ✅ OPTIMIZED QueryClient configuration for NO page refreshes:
//
// CRITICAL SETTINGS EXPLAINED:
// 1. refetchOnWindowFocus: false
//    - Prevents data refetching when user switches tabs or windows
//    - This was a major cause of "page feels like it refreshed" because
//      all queries would re-run and update the UI when user returned
//    - Admin dashboard especially has many queries, so tab-switching
//      caused visible flickering and form resets
//
// 2. refetchOnReconnect: false  
//    - Prevents aggressive refetching when connection restores
//    - On slow/flaky networks, this would trigger constantly
//    - User could be mid-edit when connection flickers and data refreshes
//
// 3. Tuned retry counts and delays
//    - Two retries (~3 s of backoff) is enough to ride out a transient
//      mobile blip, and fails fast enough that an offline visitor sees the
//      cached/offline UI quickly instead of a silent multi-second "hang".
//      (The service worker + IndexedDB query cache keep pages rendering
//      with their last-known data while a query retries.)
//
// 4. structuralSharing: enabled (the React Query default — the previous
//    `false` was backwards): with sharing ON, a refetch whose payload is
//    byte-identical to the cached data keeps the SAME object references,
//    so consumers don't re-render. The navbar's countdown polls, the news
//    ticker refetch and the BISE poll run all day on every page — with
//    `false` every one of those identical payloads produced fresh
//    references and re-rendered every consumer, which was a significant
//    part of the constant background CPU on low-end phones.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15 * 60 * 1000, // 15 minutes — data stays fresh longer
      gcTime: 60 * 60 * 1000,    // 1 hour cache — survive long editing sessions
      // CRITICAL: Don't refetch on window focus — prevents "refresh" feeling
      refetchOnWindowFocus: false,
      // CRITICAL: Don't aggressively refetch on reconnect — prevents interrupting edits
      // FIXED: was 'off', which is NOT a valid React Query v5 value (it's a
      // truthy string, so refetch-on-reconnect was actually LEFT ON — every
      // connection flicker on a slow network mass-refetched all queries and
      // interrupted edits). false is the correct "completely off" value.
      refetchOnReconnect: false,
      retry: 2,                   // Fail fast on hard errors; SW cache keeps the UI alive
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000), // Short backoff
      // Structural sharing ON (default): identical refetch payloads keep
      // their object identities → no cascading re-renders on background polls.
      // Keep previous data while refetching — prevents UI flashes
      placeholderData: (previousData) => previousData,
    },
    mutations: {
      retry: 3,                   // More mutation retries
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      // Don't throw errors immediately — let error boundaries handle gracefully
      throwOnError: false,
    },
  },
});

startActivityTracking(queryClient);

const App = () => (
  <ErrorBoundary>
    {/* Global MCQ-timer siren controller. Mounted high in the tree so it
        lives for the entire app lifetime. Renders nothing — it's a
        side-effect-only component that watches localStorage and fires the
        siren + red flash overlay when the MCQ timer hits zero, regardless
        of which page the user is currently on. */}
    {/* PERF (TBT): staggered timeouts — previously every Deferred here used
        the 2 s default, so on a throttled mobile CPU all the shell widgets
        mounted in ONE idle window right after paint (one burst of long tasks
        that dominated Lighthouse TBT). Buckets: 2 s (visible/interactive
        soon), 4 s, 6 s, 10 s (rarely used). */}
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <LazyAuthProvider>
        <OfflineCacheBootstrap queryClient={queryClient} />
        <OfflineRoutePrefetch />
        {/* PERF (LCP/TBT): replaced <LazyMotion strict> with MotionProvider,
            which dynamically imports framer-motion AFTER first paint. */}
        <MotionProvider>
          <Deferred timeout={2000}><SiteSchema /></Deferred>
          <Deferred timeout={2000}>
          <Suspense fallback={null}>
          <Toaster
            position="top-right"
            toastOptions={{ duration: 3000 }}
            containerStyle={{ top: 16 }}
          />
          </Suspense>
          </Deferred>
          <Deferred timeout={4000}>
            <Suspense fallback={null}><OfflineBanner /></Suspense>
          </Deferred>
          {/* Slim top progress bar for in-app route transitions (chunk events).
              Mounted ABOVE the router so it can never be unmounted by the
              Suspense fallback or a route swap. */}
          <Deferred timeout={4000}><RouteProgressBar /></Deferred>
          <BrowserRouter
            future={{
              // ✅ THE CORE FIX for "whole page reloads on slow internet":
              //
              // Route updates are wrapped in React.startTransition, which means
              // when the user taps a link whose page chunk hasn't downloaded yet,
              // React KEEPS THE CURRENT PAGE fully visible and interactive while
              // the chunk arrives — it no longer unmounts the whole app into the
              // white full-screen RouteLoadingFallback (the "fake reload" users
              // saw on slow connections; that fallback now only appears on the
              // very first document load, where there is genuinely nothing else
              // to show). The finished page swaps in the moment it's ready —
              // same-document navigation, zero reloads, zero lost context.
              v7_startTransition: true,
            }}
          >
            <ScrollToTopOnNavigate />
            <PageTracker />
            <Deferred timeout={4000}>
              <Suspense fallback={null}><RouteSEOInjector /></Suspense>
            </Deferred>
            {/* ⌘K / Ctrl+K command palette — global, works from any route.
                Mounted once here (not per-page) so its open state and
                localStorage-backed recent searches persist across
                navigation. Lazy chunk: fetched only when Deferred mounts it
                (10 s bucket) — its fuse.js/lucide/framer-motion code no
                longer sits in the entry graph. */}
            <Deferred timeout={10000}>
              <Suspense fallback={null}><CommandPalette /></Suspense>
            </Deferred>
            {/* Web Push: gentle opt-in prompt + daily subscription refresh.
                Lazy chunk, same reason as the palette above. */}
            <Deferred timeout={10000}>
              <Suspense fallback={null}><PushPrompt /></Suspense>
            </Deferred>
            {/* (Lantern Mode · Hujra ambience layer removed along with the
                lantern theme — the site ships System/Bright + Dark only.) */}
            {/* Academic Universe (3D WebGL background) removed — it was
                causing CPU hangs/stuttering on public pages. Component
                files left on disk; see chat for deletion locations. */}
            <RouteErrorBoundary>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/"                     element={<Home />} />
                <Route path="/about"                element={<About />} />
                <Route path="/contact"              element={<Contact />} />
                <Route path="/teachers"             element={<Teachers />} />
                <Route path="/duties"               element={<Duties />} />
                <Route path="/notices"              element={<Notices />} />
                <Route path="/notices/:id"          element={<NoticeDetail />} />
                <Route path="/search"               element={<Search />} />
                <Route path="/results"              element={<Results />} />
                <Route path="/merit-list"           element={<MeritList />} />
                <Route path="/auth/signin"          element={<SignIn />} />
                <Route path="/auth/forgot-password" element={<ForgotPassword />} />
                <Route path="/auth/reset-password"  element={<ResetPassword />} />
                <Route path="/auth/callback"         element={<AuthCallback />} />
                <Route
                  path="/admin"
                  element={
                    <Suspense fallback={null}>
                      <AdminProtectedRoute>
                        <AdminDashboard />
                      </AdminProtectedRoute>
                    </Suspense>
                  }
                />
                <Route path="/roll-no-slip"            element={<RollNoSlip />} />
                <Route path="/admission"               element={<Admission />} />
                <Route path="/admission/portal"          element={<AdmissionPortal />} />
                <Route path="/admission/application/:id" element={<ApplicationView />} />
                <Route path="/admission/verify"          element={<AdmissionVerify />} />
                <Route path="/faq"                    element={<FAQ />} />
                <Route path="*"                        element={<NotFound />} />
              </Routes>
            </Suspense>
            </RouteErrorBoundary>
          </BrowserRouter>
        </MotionProvider>
        </LazyAuthProvider>
      </QueryClientProvider>
    </HelmetProvider>
  </ErrorBoundary>
);

export default App;

// api/_lib/origin-guard.js — shared cross-site embedding guard (2026-12)
// ═══════════════════════════════════════════════════════════════════════════
// THE PROBLEM THIS SOLVES
//   The site's public-data JSON endpoints (ai-data feed, FAQ, word-of-day,
//   BISE proxy relay, AI chat) used to send `Access-Control-Allow-Origin: *`.
//   That let ANY third-party website fetch them from a visitor's browser and
//   republish the school's live results/notices/merit lists/duty draw on
//   someone else's page — the "they connected their website to my website"
//   mirror attack. It also let third parties use the BISE relay and the AI
//   chat quota for free from their own front-ends.
//
// THE RULE (deliberately browser-only)
//   A request is treated as a BROWSER cross-site fetch ONLY when the browser
//   itself says so. Two signals, either is enough:
//     • `Origin` header present AND not one of our own origins — browsers
//       attach Origin to every cross-origin fetch (and same-origin POSTs);
//       plain HTTP clients (curl, Googlebot, GPTBot, ClaudeBot, server
//       scripts, AI agents) never send it.
//     • `Sec-Fetch-Site` header present with a value other than
//       "same-origin"/"none"/"same-site" — Chrome/Edge/Firefox attach this to
//       all fetches; cross-site = the request came from another site's page.
//
//   Server-side crawlers (Googlebot, Bingbot, GPTBot, PerplexityBot, Applebot,
//   DuckAssistBot, plain HTTP libraries) send NEITHER header → always allowed.
//   The site's own pages send Origin=our host / Sec-Fetch-Site: same-origin →
//   allowed. A third-party page's JS cannot strip either header (they're
//   forbidden headers, set by the browser) → blocked.
//
//   Result: zero effect on SEO bots, zero effect on AI tools asking about the
//   school, zero effect on the site itself — and cross-site embedding of the
//   data endpoints becomes impossible in browsers.
//
// HOW TO USE (in a handler, before anything else)
//   if (refuseCrossSite(req)) {
//     res.status(403).json({ ok: false, error: "Cross-site requests are not permitted." });
//     return;
//   }
// ═══════════════════════════════════════════════════════════════════════════

const ALLOWED_ORIGINS = new Set([
  "https://ghsbabikhel.dpdns.org",
  "https://www.ghsbabikhel.dpdns.org",
  // Local development (vite dev + preview servers) — the app fetches /api/*
  // directly during dev and during the prerender/audit passes.
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
]);

function isAllowedOrigin(origin) {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  // Vite dev servers on odd ports (5173..5199) — dev only, harmless.
  if (/^http:\/\/(localhost|127\.0\.0\.1):5(1[7-9][0-9])$/.test(origin)) return true;
  return false;
}

/**
 * True when the request is a cross-site BROWSER fetch that must be refused.
 * Non-browser clients (no Origin AND no Sec-Fetch-Site) always return false —
 * Googlebot, AI crawlers, RSS readers, scripts and curl pass untouched.
 */
export function refuseCrossSite(req) {
  const origin = String(req.headers?.origin || "").trim();
  const secFetchSite = String(req.headers?.["sec-fetch-site"] || "").trim();

  // No browser signals at all → classic server-side client. Allowed.
  if (!origin && !secFetchSite) return false;

  // Sec-Fetch-Site present (browser-class request): same-origin / same-site /
  // none (user typed URL, bookmark, direct nav) are fine.
  if (secFetchSite) {
    const ok =
      secFetchSite === "same-origin" ||
      secFetchSite === "same-site" ||
      secFetchSite === "none";
    if (!ok) return true;
    // Even with an acceptable Sec-Fetch-Site, a foreign Origin contradicts it
    // unless the client is spoofing — trust the stronger signal and refuse.
    if (origin && !isAllowedOrigin(origin)) return true;
    return false;
  }

  // Only Origin present: browsers attach it on cross-origin GETs too.
  if (origin && !isAllowedOrigin(origin)) return true;

  return false;
}

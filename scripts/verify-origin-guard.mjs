#!/usr/bin/env node
// Local verification harness: exercise the REAL api handler functions with
// mocked req/res to prove the origin-guard behaviour end-to-end, without a
// Vercel deployment. Vite preview only serves static dist/ — serverless
// functions don't run locally — so we call the handlers directly.
import { refuseCrossSite } from "../api/_lib/origin-guard.js";

// Minimal express-like req/res mocks.
function makeReq(headers = {}) {
  return { headers, method: "GET", query: {}, url: "/?kind=has-results" };
}
function makeRes() {
  const headers = {};
  return {
    setHeader: (k, v) => (headers[k.toLowerCase()] = v),
    status: (code) => ({ json: (body) => ({ code, body, headers }) }),
    statusCode: 0,
    headers,
  };
}

const scenarios = [
  // [name, headers, expectRefused]
  ["site's own page (Origin + Sec-Fetch-Site same-origin)", { origin: "https://ghsbabikhel.dpdns.org", "sec-fetch-site": "same-origin" }, false],
  ["site's own page (Origin only)", { origin: "https://ghsbabikhel.dpdns.org" }, false],
  ["cloner's page (evil Origin)", { origin: "https://evil.example.com" }, true],
  ["cloner's page (Sec-Fetch-Site cross-site, no Origin)", { "sec-fetch-site": "cross-site" }, true],
  ["Googlebot (UA, no browser headers)", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }, false],
  ["GPTBot", { "user-agent": "GPTBot/1.0" }, false],
  ["ClaudeBot", { "user-agent": "ClaudeBot/1.0" }, false],
  ["direct navigation (Sec-Fetch-Site none)", { "sec-fetch-site": "none" }, false],
  ["spoof attempt (evil Origin + same-origin Sec-Fetch)", { origin: "https://evil.example.com", "sec-fetch-site": "same-origin" }, true],
  ["localhost dev server", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }, false],
];

let pass = 0;
for (const [name, headers, expectRefused] of scenarios) {
  const got = refuseCrossSite(makeReq(headers));
  const ok = got === expectRefused;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  → refuse=${got} (expected ${expectRefused})`);
}
console.log(`\n${pass}/${scenarios.length} scenarios pass`);
process.exit(pass === scenarios.length ? 0 : 1);

// ─────────────────────────────────────────────────────────────────────────────
// api/render.js — ONE function, TWO live modes  (function-limit consolidation)
//
//   • /api/render?path=/admission   → complete LIVE HTML page for crawlers
//   • /api/render?feed=ai           → complete LIVE JSON feed for AI tools
//     (old /api/ai-data, /ai-data.json and /ai.json URLs are rewritten to
//      this function by vercel.json — every public URL is unchanged)
//
// WHY ONE FUNCTION?
//   Vercel's Hobby plan allows a maximum of 12 Serverless Functions per
//   deployment. The repo previously had 14 separate function files, which
//   would make every deploy fail with "exceeded the maximum number of
//   Serverless Functions". render.js (crawler HTML) and ai-data.js (AI JSON
//   feed) share the same data layer, so they are now ONE function with a tiny
//   query-param dispatcher. The four machine endpoints robots/sitemap/llms/rss
//   were merged the same way into api/seo.js. Total functions: 10 (2 spare
//   slots for future growth).
//
// WHY THE DATA LAYER IS INLINED HERE (no api/_site-data.mjs import):
//   Every helper file inside api/ was one more file the deployment depended
//   on that is NOT a function — and a deleted helper once broke the whole
//   production build. This function is now fully SELF-CONTAINED: its only
//   imports are the @supabase/supabase-js dependency, the canonical FAQ
//   dataset (src/data/faqData.mjs) and the shared page-content module
//   (scripts/seo-page-content.mjs) — both bundled by Vercel automatically.
//   Nothing in api/ except the 10 function files needs to exist.
//
// ── MODE 1: LIVE DYNAMIC RENDERING FOR CRAWLERS (?path=/…) ──────────────────
//
// THE PROBLEM THIS SOLVES
// ──────────────────────
// The site ships build-time prerendered pages (great for humans and as a
// crawlable floor), but their content freezes at the last deploy. The admin
// changes admission status, publishes notices/results and edits other content
// in the dashboard daily — AI and search crawlers must see those changes in
// near-real-time, not next deploy.
//
// HOW IT WORKS (classic SaaS "dynamic rendering")
// ───────────────────────────────────────────────
//   1. middleware.ts detects AI/search crawler user-agents (GPTBot, ClaudeBot,
//      PerplexityBot, Googlebot, Bingbot, …) on public page routes.
//   2. Those requests are proxied HERE (?path=/admission …).
//   3. This function fetches the LIVE data from Supabase (same tables the
//      admin dashboard writes to) and returns a complete, standalone,
//      semantic HTML document: real headings, lists, full notice text,
//      per-route JSON-LD (FAQPage, ItemList, Article…), canonical + OG tags.
//   4. Humans are NOT affected — they still get the real React app, identical
//      design and behaviour. Nothing visual changes for users.
//
// CONTENT GUARANTEES
//   • Same facts as the React pages (same database, same tables).
//   • Every page ends with full internal navigation → one fetch lets a
//     crawler discover every public section of the site.
//   • Detail routes /notices/<id> render the FULL content of
//     any published item — not just the latest 20 that are prerendered.
//
// ── MODE 2: LIVE MACHINE-READABLE FEED FOR AI TOOLS (?feed=ai) ──────────────
//
// One public JSON endpoint that carries the COMPLETE current state of every
// dynamic thing on the site, straight from the database. An AI tool fetches
// this single URL and gets the latest admission procedure + status, results
// info, notices, contacts and the full FAQ — in one round trip.
// Access (all open, GET only — aliases are rewrites in vercel.json):
//   https://ghsbabikhel.dpdns.org/api/ai-data
//   https://ghsbabikhel.dpdns.org/ai-data.json
//   https://ghsbabikhel.dpdns.org/ai.json
//
// SAFETY (both modes)
//   • Strict route allow-list; unknown paths → 404 (no open proxy).
//   • UUID validation before any id-based query.
//   • Public tables only — NO student records, NO marks, NO application data.
//   • Edge-cached (HTML 120 s / JSON 60 s, stale-while-revalidate) → fast + DB-safe.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "@supabase/supabase-js";
import { getPageMeta, NAV_LINKS, SITE_URL, SITE_NAME } from "../scripts/seo-page-content.mjs";
import { FAQ_CATEGORIES, buildFaqItems, buildFaqJsonLd } from "../src/data/faqData.mjs";
import { getCurrentBisepPayload } from "./bisep-proxy.js";
// Cross-site embedding guard — see api/_lib/origin-guard.js for the full
// rationale. Applied at the dispatcher so EVERY mode (ai feed, faq feed,
// crawler HTML, Markdown) gets the same browser-boundary rule in one place:
// the site's own pages pass, server-side crawlers (Googlebot, GPTBot,
// ClaudeBot, HTTP libraries) pass, third-party websites' JS is refused.
import { refuseCrossSite } from "./_lib/origin-guard.js";

// Deterministic function ceiling (Vercel serverless). All DB work is capped
// at ~4.5 s by safeQuery and runs in parallel, so the worst-case render is
// ~5 s — comfortably inside this limit. Exported so cold starts can never
// push a render past the platform default and return a 504 to a crawler.
export const maxDuration = 10;

// ─────────────────────────────────────────────────────────────────────────────
// INLINED LIVE-DATA LAYER (formerly api/_site-data.mjs — now part of THIS
// function so no helper file inside api/ can ever break the deployment).
//
// DESIGN GOALS
//   • ALWAYS-FRESH: every call queries Supabase directly — whatever the admin
//     changed in the dashboard is reflected within the CDN cache window
//     (60–120 s), not on the next deploy. This is the fix for "content changes
//     by admin but AI tools keep reading the build-time snapshot".
//   • NEVER FAILS: every section is fetched independently with its own
//     try/catch and a sensible static fallback. A Supabase hiccup degrades one
//     section, never the whole endpoint.
//   • NEVER LEAKS PRIVATE DATA: only genuinely public tables are read
//     (school_settings, admission_settings, published notices,
//     active teachers and admission documents). The
//     `admissions` and `results` tables contain personal data and are NOT
//     dumped here — the endpoints only explain how to search them.
// ─────────────────────────────────────────────────────────────────────────────

const SCHOOL_TZ = "Asia/Karachi";

const FALLBACK_SETTINGS = {
  school_name: "GHS Babi Khel",
  phone: "+92 346 9898295",
  email: "ghsbabikhel@gmail.com",
  principal: "Mr. Imdad Ullah",
  established: "2018",
  emis: "60673",
  address: "Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan",
};

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;

let _supabase = null;
function getSupabase() {
  if (_supabase) return _supabase;
  if (!supabaseUrl || !supabaseAnonKey) return null;
  _supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return _supabase;
}

/** Run a Supabase query with a hard timeout; returns [] on any failure.
 *  Also used for single-item (detail) queries below.
 *
 *  TIMEOUT BUDGET (2026-08 reliability fix): lowered 8000 → 4500 ms. All
 *  section fetchers of a route run in PARALLEL, so the whole live snapshot
 *  is now bounded by ~4.5 s instead of ~8 s. Supabase queries on this project
 *  normally complete in < 500 ms; 4.5 s is still ~9× headroom, but keeps the
 *  total render well inside the serverless duration limit even when the
 *  database is waking up — which is exactly what caused the intermittent
 *  crawler timeouts reported by external tests. */
async function safeQuery(label, run, timeoutMs = 4500) {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const result = await Promise.race([
      run(sb),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timeout`)), timeoutMs)
      ),
    ]);
    const { data, error } = result;
    if (error) throw error;
    return Array.isArray(data) ? data : data ? [data] : [];
  } catch (err) {
    console.warn(`[site-data] ${label} failed:`, err?.message || err);
    return [];
  }
}

// ── Individual section fetchers ──────────────────────────────────────────────

async function fetchSchoolProfile() {
  const rows = await safeQuery("school_settings", (sb) =>
    sb
      .from("school_settings")
      .select(
        "school_name, phone, email, principal_name, established_year, emis_code, address, tagline, description, total_students, total_teachers, pass_percentage"
      )
      .eq("id", 1)
      .limit(1)
  );
  const s = rows[0] || {};
  return {
    name: s.school_name || FALLBACK_SETTINGS.school_name,
    full_name: "Government High School Babi Khel",
    location: s.address || FALLBACK_SETTINGS.address,
    district: "Mohmand",
    province: "Khyber Pakhtunkhwa",
    country: "Pakistan",
    established: String(s.established_year || FALLBACK_SETTINGS.established),
    emis_code: String(s.emis_code || FALLBACK_SETTINGS.emis),
    principal: s.principal_name || FALLBACK_SETTINGS.principal,
    phone: s.phone || FALLBACK_SETTINGS.phone,
    email: s.email || FALLBACK_SETTINGS.email,
    tagline: s.tagline || "Excellence in Education",
    description:
      s.description ||
      "Official website of Government High School Babi Khel — online admissions, exam results, notices and more for classes 6 to 10.",
    // Real statistics from the admin dashboard (shown to AI crawlers so they
    // never read misleading "0+" placeholders — only values the school set).
    total_students: typeof s.total_students === "number" ? s.total_students : null,
    total_teachers: typeof s.total_teachers === "number" ? s.total_teachers : null,
    pass_percentage: typeof s.pass_percentage === "number" ? s.pass_percentage : null,
    classes_offered: ["6", "7", "8", "9", "10"],
    board: "BISE Peshawar",
    website: SITE_URL,
    facebook: "https://www.facebook.com/share/1EERTSk1W7/",
  };
}

async function fetchAdmissionInfo() {
  // Select with the payment columns first; if the project has not applied
  // migration 20 yet, fall back to the original column list so the section
  // never disappears.
  const FULL =
    "id, is_open, session_year, open_date, last_date, banner_message, notes, updated_at, processing_fee, payment_accounts, contact_whatsapp";
  const BASE = "id, is_open, session_year, open_date, last_date, banner_message, notes, updated_at";
  let rows = await safeQuery("admission_settings", (sb) =>
    sb.from("admission_settings").select(FULL).eq("id", 1).limit(1)
  );
  if (!rows.length) {
    rows = await safeQuery("admission_settings_base", (sb) =>
      sb.from("admission_settings").select(BASE).eq("id", 1).limit(1)
    );
  }
  const a = rows[0] || null;
  const fee = a && typeof a.processing_fee === "number" ? a.processing_fee : null;
  // PUBLIC payment METHODS only — never account numbers, IBANs or phones.
  const paymentMethods = (Array.isArray(a?.payment_accounts) ? a.payment_accounts : [])
    .filter(Boolean)
    .map((acc) => ({
      type: acc.type || "other",
      ...(acc.bank_name ? { bank_name: String(acc.bank_name) } : {}),
      ...(acc.label ? { label: String(acc.label) } : {}),
    }));
  return {
    currently_open: a ? Boolean(a.is_open) : null,
    session_year: a?.session_year || null,
    open_date: a?.open_date || null,
    last_date: a?.last_date || null,
    banner_message: a?.banner_message || null,
    notes: a?.notes || null,
    updated_at: a?.updated_at || null,
    apply_url: `${SITE_URL}/admission`,
    track_url: `${SITE_URL}/admission`,
    portal_url: `${SITE_URL}/admission/portal`,
    // Live fee data straight from the admin dashboard (Admissions → Settings).
    processing_fee: fee,
    processing_fee_currency: "PKR",
    fee_text:
      fee === null
        ? "The application processing fee, if any, is shown live on the Admission page."
        : fee > 0
          ? `One-time application processing fee: Rs ${fee.toLocaleString("en-PK")}. Tuition follows the Government of Khyber Pakhtunkhwa free-education policy for government schools; BISE Peshawar charges for class 9/10 are board fees paid through the board's channels.`
          : "No application processing fee is currently set. Tuition follows the Government of Khyber Pakhtunkhwa free-education policy for government schools; BISE Peshawar charges for class 9/10 are board fees paid through the board's channels.",
    payment_methods: paymentMethods,
    contact_whatsapp: a?.contact_whatsapp || null,
    how_to_apply: [
      `Open ${SITE_URL}/admission, run the eligibility check and fill the online application (fresh admission or migration)`,
      "Submit — a reference number is issued immediately; keep it",
      "Pay the application processing fee (if the school has set one) with the challan/reference shown after submitting, before the fee deadline",
      "Track the application any time by reference number, B-Form number or contact number; the Applicant Portal at /admission/portal shows the full timeline",
      "Seats per class are filled through the admission merit list (ranked on previous-class marks); merit-listed students submit their documents at the school office to complete enrolment",
      "Offline route: download and print the admission form from the Admission page, fill it by hand and submit it with photocopies at the school office",
    ],
    required_documents: [
      "Student B-Form (NADRA)",
      "Recent passport-size photograph",
      "Previous class result card / marksheet (where applicable)",
      "School Leaving Certificate (SLC) — required for ALL admissions, fresh and migration",
      "Father's/Guardian's CNIC copy",
      "For class 9/10 migration from another board/school: DMC, migration certificate and enrollment letter — processed by the schools on the BISE Peshawar portal",
    ],
  };
}

// ── Classes & seats (admission_class_seats — public read) ──────────────────
async function fetchAdmissionClasses() {
  const rows = await safeQuery("admission_class_seats", (sb) =>
    sb
      .from("admission_class_seats")
      .select('"class", seats, is_open, display_order')
      .order("display_order", { ascending: true })
  );
  return rows.map((r) => ({
    class: String(r.class),
    seats: Number(r.seats) || 0,
    is_open: Boolean(r.is_open),
  }));
}

// ── Published ADMISSION merit lists (counts only — no applicant names) ─────
async function fetchAdmissionMerit(limit = 20) {
  const rows = await safeQuery("admission_merit_lists_public", (sb) =>
    sb
      .from("admission_merit_lists")
      .select("id, class, list_no, title, session_year, published_at, admission_merit_list_entries(is_listed)")
      .eq("is_published", true)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(limit)
  );
  return rows.map((m) => {
    const entries = Array.isArray(m.admission_merit_list_entries) ? m.admission_merit_list_entries : [];
    return {
      class: String(m.class),
      list_no: m.list_no,
      title: m.title,
      session_year: m.session_year || null,
      published_at: m.published_at || null,
      listed_count: entries.filter((e) => e.is_listed).length,
      not_listed_count: entries.filter((e) => !e.is_listed).length,
      url: `${SITE_URL}/admission`,
    };
  });
}

// ── Active grading scheme (grading_schemes is optional → app default) ──────
const DEFAULT_GRADING = {
  name: null,
  pass_threshold: 33,
  ranges: [
    { min_percentage: 90, max_percentage: 100, grade: "A+" },
    { min_percentage: 80, max_percentage: 89, grade: "A" },
    { min_percentage: 60, max_percentage: 79, grade: "B" },
    { min_percentage: 45, max_percentage: 59, grade: "C" },
    { min_percentage: 33, max_percentage: 44, grade: "D" },
    { min_percentage: 0, max_percentage: 32, grade: "Fail" },
  ],
  source: "app-default",
};
// grading_schemes is an OPTIONAL table. When it does not exist, PostgREST answers
// 404 (PGRST205) on EVERY uncached render — the audit counted 42 of them a day.
// Remember "table missing" for 6 hours per serverless instance and use the app
// default instead of asking again. (Also: the client type calls the column
// `scheme_name`; select("*") works with either spelling.)
const GRADING_MISSING_TTL_MS = 6 * 60 * 60 * 1000;
let gradingSkipUntil = 0;
async function fetchGrading() {
  if (Date.now() < gradingSkipUntil) return DEFAULT_GRADING;
  let rows = [];
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await Promise.race([
        sb.from("grading_schemes").select("*").eq("is_active", true).limit(5),
        new Promise((_, reject) => setTimeout(() => reject(new Error("grading_schemes timeout")), 4500)),
      ]);
      if (error) {
        const msg = String(error.message || "");
        if (error.code === "PGRST205" || error.code === "42P01" || /could not find the table|does not exist/i.test(msg)) {
          gradingSkipUntil = Date.now() + GRADING_MISSING_TTL_MS;
        } else {
          console.warn("[site-data] grading_schemes failed:", msg);
        }
      } else if (Array.isArray(data)) {
        // default scheme first, same ordering the old query asked for
        rows = [...data].sort((a, b) => Number(!!b.is_default) - Number(!!a.is_default));
      }
    } catch (err) {
      console.warn("[site-data] grading_schemes failed:", err?.message || err);
    }
  }
  const g = rows[0];
  if (g && Array.isArray(g.ranges) && g.ranges.length) {
    const ranges = g.ranges
      .map((r) => ({
        min_percentage: Number(r.min_percentage),
        max_percentage: Number(r.max_percentage),
        grade: String(r.grade),
      }))
      .filter((r) => Number.isFinite(r.min_percentage) && Number.isFinite(r.max_percentage))
      .sort((x, y) => y.min_percentage - x.min_percentage);
    if (ranges.length) {
      return {
        name: g.scheme_name || g.name || null,
        pass_threshold: Number.isFinite(Number(g.pass_threshold)) ? Number(g.pass_threshold) : 33,
        ranges,
        source: "grading_schemes",
      };
    }
  }
  return DEFAULT_GRADING;
}

// ── Admin-written extra FAQ entries (optional table faq_entries) ───────────
async function fetchCustomFaqs() {
  const rows = await safeQuery("faq_entries", (sb) =>
    sb
      .from("faq_entries")
      .select("id, category, question, answer, sort_order")
      .eq("is_published", true)
      .order("sort_order", { ascending: true })
      .limit(100)
  );
  return rows.map((r) => ({
    id: r.id,
    category: r.category || "School Information",
    question: r.question,
    answer: r.answer,
  }));
}

async function fetchNotices(limit = 20) {
  const rows = await safeQuery("notices", (sb) =>
    sb
      .from("notices")
      .select("id, title, content, category, is_urgent, created_at")
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .limit(limit)
  );
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    content: (n.content || "").slice(0, 2000),
    category: n.category || "General",
    urgent: Boolean(n.is_urgent),
    published_at: n.created_at,
    url: `${SITE_URL}/notices/${n.id}`,
  }));
}

async function fetchTeachers(limit = 50) {
  const rows = await safeQuery("teachers", (sb) =>
    sb
      .from("teachers")
      .select("id, full_name, subject, qualification, experience, bio")
      .eq("is_active", true)
      .order("display_order", { ascending: true })
      .limit(limit)
  );
  return rows.map((t) => ({
    name: t.full_name,
    subject: t.subject || null,
    qualification: t.qualification || null,
    experience: t.experience || null,
    bio: t.bio || null,
  }));
}

// ── Admission forms & documents (admin-uploaded real files) ────────────────
// The /admission page's Downloads section serves four documents (prospectus,
// fee structure, school-to-school transfer letter, rules). When the admin has
  // uploaded the real PDFs with category "Admission" (title
// containing prospectus / fee / migration / rules — the same mapping the
// Admission page uses), those ACTUAL files are listed here with their direct
// download URLs, so AI tools can point users straight at the forms.
// Client-generated fallback PDFs (built in the browser when no file is
// uploaded) are described separately — no URL exists for those.
async function fetchAdmissionFiles(limit = 20) {
  const rows = await safeQuery("admission_files", (sb) =>
    sb
      .from("library_files")
      .select("id, title, description, file_url, file_type, created_at")
      .ilike("category", "Admission")
      .order("created_at", { ascending: false })
      .limit(limit)
  );
  return rows
    .filter((f) => f && f.file_url)
    .map((f) => {
      const t = (f.title || "").toLowerCase();
      let kind = "document";
      if (t.includes("prospectus")) kind = "prospectus";
      else if (t.includes("fee")) kind = "fee_structure";
      else if (t.includes("migration") || t.includes("transfer")) kind = "transfer_letter";
      else if (t.includes("rule")) kind = "rules";
      else if (t.includes("form")) kind = "admission_form";
      return {
        kind,
        title: f.title,
        description: f.description || null,
        file_type: f.file_type || (t.includes(".pdf") || (f.file_url || "").toLowerCase().includes(".pdf") ? "PDF" : null),
        download_url: f.file_url,
        added_at: f.created_at,
      };
    });
}


// ── Merit lists (public rankings — the /merit-list page data) ──────────────
// Previously /merit-list had NO fetcher: AI tools could never see which merit
// lists are published. Metadata + statistics + top 3 positions per list — the
// same information any visitor sees first on the public page (the full ranked
// list is on the page; student entries are PUBLIC there by design).
async function fetchMeritLists(limit = 10) {
  const rows = await safeQuery("merit_lists_public", (sb) =>
    sb
      .from("merit_lists")
      .select(
        "id, scope, class, exam_type, year, is_published, publish_at, title, notes, created_at, entries, total_students, passing_count, highest_percentage, average_percentage"
      )
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .limit(limit)
  );
  const now = Date.now();
  return rows.map((m) => {
    const ts = m.publish_at ? new Date(m.publish_at).getTime() : null;
    // Withheld students ("Hide top 3" / "Hide top 3 of each class") sit in
    // the snapshot as ANONYMOUS placeholder rows (hidden: true — no name,
    // roll number, class or marks). They count toward the hidden total but
    // must NEVER appear as toppers. Older published rows (pre-placeholder)
    // instead stored fewer entries than total_students — same conclusion.
    const allRows = Array.isArray(m.entries) ? m.entries : [];
    const hiddenRows = allRows.filter((e) => e && e.hidden === true);
    const entries = allRows
      .filter((e) => e && e.hidden !== true)
      .sort((a, b) => (Number(b.percentage) || 0) - (Number(a.percentage) || 0));
    // If the school withheld students at publish time, the snapshot's best
    // VISIBLE entries are NOT the real toppers and the stored
    // highest_percentage is withheld (0) — exactly why the public page shows
    // a dash for Highest % and never crowns the visible top 3. Mirror that
    // behaviour here so AI consumers are never told the wrong achievers.
    // total_students / passing_count / average_percentage already include
    // the hidden students, so they stay.
    const hasHiddenStudents =
      hiddenRows.length > 0 ||
      (Number.isFinite(m.total_students) && m.total_students > entries.length);
    const hiddenCount = hasHiddenStudents
      ? Math.max(
          hiddenRows.length,
          Number.isFinite(m.total_students) ? m.total_students - entries.length : 0,
          0
        )
      : 0;
    return {
      title:
        m.title ||
        (m.scope === "school"
          ? `School merit list${m.year ? ` ${m.year}` : ""}`
          : m.scope === "school-bise"
            ? `BISE merit list${m.year ? ` ${m.year}` : ""}`
            : `Class ${m.class ?? "?"} merit list${m.year ? ` ${m.year}` : ""}`),
      scope: m.scope || null,
      class: m.scope === "school" ? null : m.class ?? null,
      exam: m.exam_type || null,
      year: m.year ?? null,
      status: ts && ts > now ? "scheduled" : "live",
      publish_at: m.publish_at || null,
      total_students: m.total_students ?? (allRows.length || null),
      passing_count: m.passing_count ?? null,
      highest_percentage: hasHiddenStudents ? null : (m.highest_percentage ?? null),
      average_percentage: m.average_percentage ?? null,
      hidden_students: hiddenCount > 0 ? hiddenCount : undefined,
      // Top 3 positions only — full ranked list is on the public page.
      // Omitted entirely while the school keeps the toppers hidden.
      top_positions: hasHiddenStudents
        ? []
        : entries.slice(0, 3).map((e, i) => ({
            position: e.position ?? i + 1,
            name: e.full_name || null,
            class: e.class ?? null,
            percentage: e.percentage ?? null,
            grade: e.grade || null,
          })),
      top_positions_hidden: hasHiddenStudents ? true : undefined,
      notes: m.notes || null,
      url: `${SITE_URL}/merit-list`,
    };
  });
}

// ── Exam roll number slip sessions (metadata only — the /roll-no-slip page) ─
// The slips themselves are PRIVATE per student (found by class + full name),
// so this fetcher exposes ONLY session metadata — which exam sessions are
// live or scheduled — never any student rows or roll numbers.
async function fetchRollSlipSessions(limit = 10) {
  const rows = await safeQuery("exam_roll_sessions_public", (sb) =>
    sb
      .from("exam_roll_sessions")
      .select("id, title, exam_year, exam_term, class_order, is_published, publish_at, countdown_label")
      .or("is_published.eq.true,publish_at.not.is.null")
      .order("publish_at", { ascending: true, nullsFirst: false })
      .limit(limit)
  );
  const now = Date.now();
  return rows.map((s) => {
    const ts = s.publish_at ? new Date(s.publish_at).getTime() : null;
    return {
      title: s.title || [s.exam_term, s.exam_year].filter(Boolean).join(" "),
      exam_year: s.exam_year ?? null,
      exam_term: s.exam_term || null,
      classes: Array.isArray(s.class_order) ? s.class_order : null,
      status: ts && ts > now ? "scheduled" : "live",
      publish_at: ts && ts > now ? s.publish_at : null,
      countdown_label: s.countdown_label || null,
      url: `${SITE_URL}/roll-no-slip`,
      how_to_find:
        "A student opens the Roll No. Slip page, picks their class, types their full name and searches — only their own slip appears, which they can download as a PDF or share.",
    };
  });
}

async function fetchExamInfo() {
  // Which exams exist (names + years only — NO student rows, NO marks).
  // The results table is PII-sensitive; this metadata alone is safe and is
  // all an AI needs to answer "which results are published?".
  //
  // ⚠ BUGFIX (2026-08): this query previously selected `exam_name, exam_year,
  // class_level` — columns that DO NOT EXIST on the results table (the real
  // columns are `exam_type`, `year`, `class`). PostgREST rejected every call
  // with a 42703 error, safeQuery swallowed it, and AI tools always read
  // "0 published exams" even when results were published. Correct columns +
  // is_published filter now.
  const rows = await safeQuery("results_meta", (sb) =>
    sb
      .from("results")
      .select("exam_type, year, class")
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .limit(500)
  );
  const seen = new Set();
  const exams = [];
  for (const r of rows) {
    const key = `${r.exam_type}|${r.year}|${r.class}`;
    if (!r.exam_type || seen.has(key)) continue;
    seen.add(key);
    exams.push({
      exam: r.exam_type,
      year: r.year ?? null,
      class: r.class ?? null,
    });
    if (exams.length >= 12) break;
  }
  return {
    published_exams: exams,
    how_to_check:
      "Select the exam on ghsbabikhel.dpdns.org/results and enter the student's roll number. BISE Peshawar SSC results are fetched live from the official board portal on the same page.",
    // Live grading scale (grading_schemes table → app default fallback).
    grading: await fetchGrading(),
    note: "Individual student marks are private — they are only shown to the person searching with the exact roll number, never listed publicly.",
  };
}

/** Section fetchers registry — each section maps to one DB fetch. */
const SECTION_FETCHERS = {
  school: fetchSchoolProfile,
  admission: fetchAdmissionInfo,
  admissionFiles: fetchAdmissionFiles,
  notices: () => fetchNotices(20),
  teachers: () => fetchTeachers(50),
  meritLists: () => fetchMeritLists(10),
  rollSlips: () => fetchRollSlipSessions(10),
  exams: fetchExamInfo,
  classes: fetchAdmissionClasses,
  admissionMerit: () => fetchAdmissionMerit(20),
  customFaqs: fetchCustomFaqs,
};

/** Every section the live FAQ is generated from. */
const FAQ_SECTIONS = [
  "school", "admission", "classes", "admissionMerit", "exams",
  "meritLists", "rollSlips", "teachers", "notices", "customFaqs",
];

// Which sections each public route needs. PER-ROUTE FETCHING (2026-08):
// previously EVERY page — including /faq, whose content is a static dataset —
// ran the full 9-query snapshot with up to 8 s of timeout headroom per query,
// which is what produced the "crawler timeout" reports on /faq. Now a page
// only queries the sections it actually renders, so responses are fast.
const ROUTE_SECTIONS = {
  "/":                ["school", "admission", "admissionFiles", "notices"],
  "/admission":       ["school", "admission", "admissionFiles", "classes", "admissionMerit"],
  "/notices":         ["school", "notices"],
  "/results":         ["school", "exams"],
  "/merit-list":      ["school", "exams", "meritLists"],
  "/roll-no-slip":    ["school", "exams", "rollSlips"],
  "/duties":          ["school"],
  "/teachers":        ["school", "teachers"],
  "/faq":             FAQ_SECTIONS,
  "/about":           ["school"],
  "/contact":         ["school"],
  // notice detail pages
  __detail:           ["school"],
};

/** Sections required for a route. Detail routes fall back to a family default. */
function sectionsForRoute(route) {
  if (ROUTE_SECTIONS[route]) return ROUTE_SECTIONS[route];
  return ROUTE_SECTIONS.__detail; // detail pages (notices/<id>)
}

/**
 * Fetch a live snapshot containing ONLY the sections a route needs.
 * Every section is independent — a failure in one never blocks the others.
 * All sections run in parallel, so the response is bounded by the slowest
 * single query (≤ 8 s), never by their sum.
 */
export async function getLiveSiteData(sections, opts = {}) {
  const wanted = sections || Object.keys(SECTION_FETCHERS); // default: all (AI feed)
  // Live BISE Peshawar exam cycle (title / countdown) — optional, guarded by
  // a short race so a slow board portal can never delay the response.
  const bisepPromise = opts.bisep
    ? Promise.race([
        getCurrentBisepPayload(Date.now()).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), opts.bisepTimeoutMs || 2500)),
      ]).catch(() => null)
    : Promise.resolve(null);
  const entries = await Promise.all(
    wanted.map(async (key) => {
      const fetcher = SECTION_FETCHERS[key];
      if (!fetcher) return [key, null];
      try {
        return [key, await fetcher()];
      } catch {
        return [key, null];
      }
    })
  );
  const data = {};
  for (const [key, value] of entries) data[key] = value;
  // Sensible empty defaults so consumers never crash on a missing section.
  data.school = data.school || {
    ...FALLBACK_SETTINGS,
    full_name: "Government High School Babi Khel",
    location: FALLBACK_SETTINGS.address,
    district: "Mohmand",
    province: "Khyber Pakhtunkhwa",
    country: "Pakistan",
    tagline: "Excellence in Education",
    description: "",
    total_students: null,
    total_teachers: null,
    pass_percentage: null,
    classes_offered: ["6", "7", "8", "9", "10"],
    board: "BISE Peshawar",
    website: SITE_URL,
    facebook: "https://www.facebook.com/share/1EERTSk1W7/",
  };
  data.admission = data.admission || { currently_open: null, how_to_apply: [], required_documents: [] };
  data.admissionFiles = data.admissionFiles || [];
  data.notices = data.notices || [];
  data.teachers = data.teachers || [];
  data.meritLists = data.meritLists || [];
  data.rollSlips = data.rollSlips || [];
  data.exams = data.exams || { published_exams: [], grading: DEFAULT_GRADING };
  data.classes = data.classes || [];
  data.admissionMerit = data.admissionMerit || [];
  data.customFaqs = data.customFaqs || [];
  data.bisep = await bisepPromise;
  // The FAQ is GENERATED from the live data above (src/data/faqData.mjs) —
  // there is no frozen question list any more.
  data.faq = buildLiveFaq(data);
  return data;
}

/** Compose the generator's live context from an already-fetched snapshot. */
function buildLiveFaq(data) {
  const sch = data.school || {};
  const ctx = {
    school: sch,
    admission: data.admission || {},
    classes: data.classes && data.classes.length ? data.classes : null,
    admissionMerit: data.admissionMerit || [],
    grading: data.exams && data.exams.grading && Array.isArray(data.exams.grading.ranges) ? data.exams.grading : null,
    exams: (data.exams && data.exams.published_exams) || [],
    bisep: data.bisep && data.bisep.ok ? data.bisep : null,
    schoolMerit: (data.meritLists || []).map((m) => ({
      title: m.title,
      total_students: m.total_students,
      passing_count: m.passing_count,
    })),
    rollSlips: data.rollSlips || [],
    teacherCount: (data.teachers || []).length || null,
    teacherSubjects: [...new Set((data.teachers || []).map((t) => t.subject).filter(Boolean))],
    latestNotice: data.notices && data.notices[0]
      ? { title: data.notices[0].title, published_at: data.notices[0].published_at }
      : null,
    customFaqs: data.customFaqs || [],
    generated_at: new Date().toISOString(),
  };
  const items = buildFaqItems(ctx);
  return { categories: FAQ_CATEGORIES, items, generated_at: ctx.generated_at };
}

/** ISO timestamp right now, in the school's timezone, for display. */
function nowInSchoolTz() {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: SCHOOL_TZ,
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

/** Escape a string for safe interpolation into HTML. */
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Escape a string for safe interpolation inside a JS/JSON <script> tag. */
function escJson(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

/** Pretty date (dd Month yyyy, school timezone) from an ISO string. */
function prettyDate(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: SCHOOL_TZ,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return "";
  }
}
// ───────────────────────────── end inlined data layer ────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Static routes this renderer accepts (mirrors prerender STATIC_ROUTES).
const STATIC_ROUTES = new Set([
  "/", "/about", "/contact", "/admission", "/notices", "/results",
  "/merit-list", "/roll-no-slip", "/duties", "/teachers",
  "/faq",
]);

// ── Minimal inline styling — for the rare human eye; bots read the text ─────
const CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.7;color:#29231C;background:#FDFBF6}
header,footer{background:#7C2D12;color:#fff;padding:20px}
header a,footer a{color:#FBE3CC}
.wrap{max-width:860px;margin:0 auto;padding:24px 20px}
h1{font-size:1.7em;margin:.2em 0 .6em;line-height:1.25}
h2{font-size:1.25em;margin:1.6em 0 .5em;color:#9A3412;border-bottom:2px solid #F0E4D2;padding-bottom:.25em}
a{color:#C2410C}
table{border-collapse:collapse;width:100%;margin:1em 0}
th,td{border:1px solid #E5D9C6;padding:8px 10px;text-align:left;vertical-align:top}
th{background:#FAF3E6}
.badge{display:inline-block;font-size:.75em;font-weight:700;padding:2px 10px;border-radius:999px;margin-right:6px;vertical-align:middle}
.badge-open{background:#FFEDD5;color:#9A3412}
.badge-closed{background:#fee2e2;color:#991b1b}
.meta{color:#75695C;font-size:.9em}
article{border:1px solid #E5D9C6;border-radius:10px;padding:16px 18px;margin:14px 0}
footer .cols{display:flex;flex-wrap:wrap;gap:24px}
footer ul{list-style:none;padding:0;margin:0}
.small{font-size:.85em}
`;

// ── Detail fetchers (full content of ONE published item) ────────────────────
async function fetchNoticeDetail(id) {
  const rows = await safeQuery(`notice:${id}`, (sb) =>
    sb
      .from("notices")
      .select("id, title, content, category, is_urgent, created_at")
      .eq("id", id)
      .eq("is_published", true)
      .limit(1)
  );
  return rows[0] || null;
}

// ── Small HTML helpers ───────────────────────────────────────────────────────
const listHtml = (items) =>
  items.length
    ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`
    : "";
const linkList = (items, emptyText) =>
  items.length
    ? `<ul>${items
        .map(
          ([label, href, extra]) =>
            `<li><a href="${esc(href)}">${esc(label)}</a>${extra ? ` — <span class="meta">${esc(extra)}</span>` : ""}</li>`
        )
        .join("")}</ul>`
    : `<p class="meta">${esc(emptyText || "")}</p>`;

/** Admission live-status box (rendered into /admission and /). */
function admissionStatusHtml(admission) {
  const open = admission.currently_open;
  const badge =
    open === true
      ? `<span class="badge badge-open">OPEN</span>`
      : open === false
        ? `<span class="badge badge-closed">PAUSED</span>`
        : `<span class="badge" style="background:#e2e8f0;color:#334155">SEE PAGE</span>`;
  const lines = [];
  if (admission.session_year) lines.push(`Session: ${admission.session_year}`);
  if (admission.open_date) lines.push(`Applications open: ${prettyDate(admission.open_date)}`);
  if (admission.last_date) lines.push(`Last date to apply: ${prettyDate(admission.last_date)}`);
  return `<h2>Admission status — updated live</h2>
<p><strong>${badge} ${esc(
    open === true ? "Online admission form is open" : open === false ? "Online admission form is paused" : "Check the Admission page for the live status"
  )}</strong></p>
${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
${admission.banner_message ? `<p><em>${esc(admission.banner_message)}</em></p>` : ""}`;
}

/** Real downloadable admission files (admin-uploaded, category "Admission"). */
function admissionFilesHtml(admissionFiles) {
  if (!Array.isArray(admissionFiles) || !admissionFiles.length) return "";
  return `<h2>Downloadable admission forms and documents (live)</h2>
<p class="meta">These are the actual files the school office maintains — direct download links, no sign-in required.</p>
<ul>${admissionFiles
    .map((f) => {
      // SECURITY: scheme-validate the URL before emitting an href — esc()
      // alone does not stop a `javascript:` URL (from tampered admin data)
      // from becoming a clickable script link. Non-http(s) values render as
      // plain text, not a link.
      const safe = typeof f.download_url === "string" && /^https?:\/\//i.test(f.download_url.trim());
      const label = esc(f.title);
      const link = safe
        ? `<a href="${esc(f.download_url)}" rel="noopener">${label}</a>`
        : label;
      return `<li>${link}${f.file_type ? ` — ${esc(f.file_type)}` : ""}${f.description ? `<br><span class="meta">${esc(f.description.slice(0, 200))}</span>` : ""}</li>`;
    })
    .join("")}</ul>`;
}

/** Route-specific LIVE sections appended after the static blocks. */
// CRITICAL FIX (2026-11-18): `bisep` was referenced inside the "/results"
// case but never declared in this function's scope — a second ReferenceError
// that crashed the whole /results render (function 500 → Googlebot served
// the bare SPA shell). The live BISEP payload is threaded through `data`
// instead, defaulting to null everywhere (same guard as before:
// "if (bisep && bisep.ok && …)" simply skips the section).
function liveSections(route, data) {
  const parts = [];
  const { admission, admissionFiles, notices, exams, teachers, meritLists, rollSlips, school } = data;
  const bisep = data.bisep || null;

  switch (true) {
    case route === "/": {
      // Real numbers straight from the admin dashboard — so AI tools quote
      // actual statistics instead of a meaningless "0+".
      const stats = [];
      if (school?.total_students != null) stats.push(`${school.total_students}+ students enrolled`);
      if (school?.total_teachers != null) stats.push(`${school.total_teachers} teachers`);
      if (school?.pass_percentage != null) stats.push(`${school.pass_percentage}% pass rate`);
      stats.push(`Established ${school?.established || "2018"}`);
      if (stats.length) {
        parts.push("<h2>School at a glance (live)</h2>");
        parts.push(`<ul>${stats.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`);
      }
      parts.push("<h2>Latest notices (live)</h2>");
      parts.push(
        linkList(
          notices.slice(0, 10).map((n) => [n.title, `/notices/${n.id}`, prettyDate(n.published_at)]),
          "Open the Notices page for the latest official notices."
        )
      );
      break;
    }
    case route === "/admission": {
      parts.push(admissionStatusHtml(admission));
      parts.push("<h2>Fee (live)</h2>");
      parts.push(`<p>${esc(admission.fee_text || "")}</p>`);
      if (Array.isArray(admission.payment_methods) && admission.payment_methods.length) {
        parts.push(`<p>Payment options set by the school: ${esc(admission.payment_methods.map((m) => m.label || (m.type === "bank" && m.bank_name ? `bank transfer (${m.bank_name})` : m.type)).join(", "))}.</p>`);
      }
      if (Array.isArray(data.classes) && data.classes.length) {
        parts.push("<h2>Classes and seats (live)</h2>");
        parts.push(
          `<ul>${data.classes
            .map((c) => `<li>Class ${esc(c.class)} — ${esc(String(c.seats))} seats (${c.is_open ? "open" : "closed"})</li>`)
            .join("")}</ul>`
        );
      }
      if (Array.isArray(data.admissionMerit) && data.admissionMerit.length) {
        parts.push("<h2>Published admission merit lists (live)</h2>");
        parts.push(
          `<ul>${data.admissionMerit
            .map((m) => `<li>${esc(m.title)}${m.published_at ? ` — ${esc(prettyDate(m.published_at))}` : ""} — ${esc(String(m.listed_count))} listed</li>`)
            .join("")}</ul>`
        );
      }
      parts.push("<h2>How to apply (full procedure)</h2>");
      parts.push(
        `<ol>${admission.how_to_apply.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`
      );
      parts.push("<h2>Required documents</h2>");
      parts.push(listHtml(admission.required_documents.map((d) => esc(d))));
      // Real admin-uploaded files with direct URLs (prospectus, fee
      // structure, transfer letter, rules …) — live from shared file storage.
      const filesHtml = admissionFilesHtml(admissionFiles);
      if (filesHtml) parts.push(filesHtml);
      parts.push(`<h2>Documents generated on the Admission page itself</h2>
<ul>
<li>Admission Prospectus (PDF) — school introduction, admission process and rules</li>
<li>Fee Structure (PDF) — tuition policy of government schools and BISE Peshawar fee information where applicable</li>
<li>School-to-School Transfer Reference Letter (PDF) — for migration cases between schools</li>
<li>Admission Rules &amp; Regulations (PDF) — eligibility, documents and code of conduct</li>
</ul>
<p class="meta">If a downloadable file for one of these documents is listed above, prefer that direct link. Otherwise these documents are generated on the page itself (open it in a browser and use the download buttons); the online application form and the application-status tracker are on the same page.</p>`);
      break;
    }
    case route === "/notices": {
      parts.push("<h2>All recent notices (live, newest first)</h2>");
      parts.push(
        notices
          .map(
            (n) => `<article><h3><a href="/notices/${esc(n.id)}">${esc(n.title)}</a></h3>
<p class="meta">${esc(prettyDate(n.published_at))}${n.category ? ` · ${esc(n.category)}` : ""}${n.urgent ? " · <strong>URGENT</strong>" : ""}</p>
<p>${esc((n.content || "").slice(0, 600))}${(n.content || "").length > 600 ? "…" : ""}</p></article>`
          )
          .join("") || `<p class="meta">No notices published yet.</p>`
      );
      break;
    }
    case route === "/results": {
      // Live BISE Peshawar section — only when the fetch above
      // succeeded. Mirrors exactly what real visitors see: either a live
      // countdown to the announcement, or a "results are live" notice.
      if (bisep && bisep.ok && bisep.exam_title) {
        const examTitle = esc(bisep.exam_title.trim());
        if (bisep.is_live) {
          parts.push(
            `<h2>${examTitle} — Results are LIVE (BISE Peshawar)</h2>` +
            `<p>${examTitle} results have been announced by BISE Peshawar and are live now. Search your result by roll number on this page — fetched live from the official board portal, cloud.bisep.edu.pk.</p>`
          );
        } else if (bisep.countdown_date) {
          const announceDate = new Date(bisep.countdown_date);
          const formatted = isNaN(announceDate.getTime())
            ? null
            : announceDate.toLocaleString("en-US", {
                weekday: "long", day: "numeric", month: "long", year: "numeric",
                hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi",
              });
          parts.push(
            `<h2>${examTitle} Result — Countdown (BISE Peshawar)</h2>` +
            `<p>${examTitle} results will be announced by BISE Peshawar${formatted ? ` on ${esc(formatted)} (Pakistan Standard Time)` : ""}. A live countdown is shown on this page; once announced, search by roll number here or directly at cloud.bisep.edu.pk.</p>`
          );
        } else {
          parts.push(
            `<h2>${examTitle} Result (BISE Peshawar)</h2>` +
            `<p>${examTitle} is the current exam cycle on BISE Peshawar's result portal. Search your result by roll number on this page once announced — fetched live from cloud.bisep.edu.pk.</p>`
          );
        }
      }
      if (exams.published_exams.length) {
        parts.push("<h2>Currently published exams (live)</h2>");
        parts.push(
          `<ul>${exams.published_exams
            .map((e) => `<li>${esc(e.exam)}${e.class ? ` — Class ${esc(e.class)}` : ""}${e.year ? ` (${esc(String(e.year))})` : ""}</li>`)
            .join("")}</ul>`
        );
      } else {
        parts.push(`<p class="meta">No school-published exam results are available at this moment. Results appear here as soon as the school administration publishes them on the Results page.</p>`);
      }
      parts.push(
        `<p class="meta">Individual results are private: they appear only when the correct roll number is entered on the Results page. Student marks are never listed publicly on this site.</p>`
      );
      break;
    }
    case route === "/merit-list": {
      if (meritLists.length) {
        parts.push("<h2>Published merit lists (live)</h2>");
        parts.push(
          meritLists
            .map((m) => {
              const stats = [];
              if (m.total_students != null) stats.push(`${m.total_students} students`);
              if (m.passing_count != null) stats.push(`${m.passing_count} passed`);
              if (m.highest_percentage != null) stats.push(`highest ${m.highest_percentage}%`);
              if (m.average_percentage != null) stats.push(`average ${m.average_percentage}%`);
              const top = (m.top_positions || [])
                .map((t) => `${t.position}. ${t.name || "—"}${t.class ? ` (Class ${t.class})` : ""}${t.percentage != null ? ` — ${t.percentage}%` : ""}`)
                .join("; ");
              const topLine = m.top_positions_hidden
                ? `<p>Top position holders are temporarily hidden by the school — they will be revealed at the official announcement. All statistics (total students, passed, average) include every student.</p>`
                : top
                  ? `<p>Top positions: ${esc(top)}</p>`
                  : "";
              return `<article><h3>${esc(m.title)}${m.exam ? ` — ${esc(m.exam)}` : ""}${m.year ? ` ${esc(String(m.year))}` : ""}${m.status === "scheduled" ? " (scheduled)" : ""}</h3>${stats.length ? `<p class="meta">${esc(stats.join(" · "))}</p>` : ""}${topLine}${m.notes ? `<p class="meta">${esc(m.notes)}</p>` : ""}</article>`;
            })
            .join("")
        );
      } else {
        parts.push(`<p class="meta">No merit list is published at this moment. When the school office publishes exam rankings (top position holders per class or school-wide), they appear on the Merit List page.</p>`);
      }
      break;
    }
    case route === "/roll-no-slip": {
      const liveSlips = rollSlips.filter((s) => s.status === "live");
      const scheduledSlips = rollSlips.filter((s) => s.status === "scheduled");
      if (liveSlips.length) {
        parts.push("<h2>Exam roll number slips (live)</h2>");
        parts.push(
          `<ul>${liveSlips
            .map((s) => `<li>${esc(s.title)}${Array.isArray(s.classes) && s.classes.length ? ` · Classes ${esc(s.classes.join(", "))}` : ""}</li>`)
            .join("")}</ul>`
        );
        parts.push(
          `<p>A student finds their own slip on the Roll No. Slip page: pick the class, type the student's full name and search — only that student's slip appears, with its QR code, the class exam date sheet and the exam-day instructions, and it can be downloaded as a PDF identical to the office copy. No slip, no entry to the examination hall.</p>`
        );
      } else if (scheduledSlips.length) {
        parts.push("<h2>Exam roll number slips (scheduled)</h2>");
        parts.push(
          `<ul>${scheduledSlips
            .map((s) => `<li>${esc(s.title)} — publishes ${esc(prettyDate(s.publish_at))}${s.countdown_label ? ` · ${esc(s.countdown_label)}` : ""}</li>`)
            .join("")}</ul>`
        );
        parts.push(`<p class="meta">The slips appear automatically on the Roll No. Slip page the moment the countdown reaches zero.</p>`);
      } else {
        parts.push(`<p class="meta">No roll number slips are published or scheduled right now. When the school administration releases exam roll numbers, students find and download their own slip on the Roll No. Slip page by picking their class and typing their full name.</p>`);
      }
      break;
    }
    case route === "/teachers": {
      if (teachers.length) {
        parts.push("<h2>Current staff directory (live)</h2>");
        parts.push(
          `<ul>${teachers
            .map(
              (t) =>
                `<li><strong>${esc(t.name)}</strong>${t.subject ? ` — ${esc(t.subject)}` : ""}${t.qualification ? ` · ${esc(t.qualification)}` : ""}</li>`
            )
            .join("")}</ul>`
        );
      }
      break;
    }
    case route === "/faq": {
      // Grouped Q&A — the full FAQ with every answer inline.
      const byCat = new Map();
      for (const item of data.faq.items) {
        if (!byCat.has(item.category)) byCat.set(item.category, []);
        byCat.get(item.category).push(item);
      }
      for (const [cat, items] of byCat) {
        parts.push(`<h2>${esc(cat)}</h2>`);
        parts.push(
          items
            .map(
              (it) =>
                `<article><h3>${esc(it.question)}</h3><p>${esc(it.answer)}</p></article>`
            )
            .join("")
        );
      }
      break;
    }
    default:
      break;
  }
  return parts.join("\n");
}

/** The live "School at a glance" list, shared by the __stats block and the
 *  placeholder-injection safety net. When `skip` is true (homepage — its live
 *  section already shows the numbers) an empty string is returned so the
 *  heading is not followed by a duplicated list. */
function statsListHtml(school, skip = false) {
  if (skip || !school) return "";
  const lis = [
    school.total_students != null ? `<li>${esc(String(school.total_students))}+ students enrolled</li>` : "",
    school.total_teachers != null ? `<li>${esc(String(school.total_teachers))} teachers</li>` : "",
    school.pass_percentage != null ? `<li>${esc(String(school.pass_percentage))}% pass rate</li>` : "",
    school.established != null ? `<li>Established ${esc(String(school.established))}</li>` : "",
  ].filter(Boolean);
  return lis.length ? `<ul>${lis.join("")}</ul>` : "";
}

/** Replace the build-time stats placeholder (from seo-page-content.mjs) with
 *  the LIVE numbers from school_settings. The prerender pipeline does the
 *  same at build time (prerender-lib.mjs); without this the LIVE-rendered
 *  /about, /contact, /faq, /results … pages showed no real statistics at all
 *  ("Exact enrolment and staff numbers are maintained by the school
 *  administration.") while / showed them — an inconsistency AI tools notice.
 *  Skipped on "/" because its live section already renders the same numbers. */
function injectLiveStats(html, school, route) {
  if (!html || !html.includes('<ul data-ghs-stats></ul>')) return html;
  const replacement = statsListHtml(school, route === "/");
  return html
    .replace(/<ul data-ghs-stats><\/ul>/, replacement)
    .replace(/\s*<p data-ghs-stats-empty>[\s\S]*?<\/p>/, "");
}

// ── Developer attribution (machine-readable layer ONLY — never visible UI) ──
// This website was independently designed and developed by Muhammad Faheem,
// a class-10 Computer Science student of the school, as a school/community
// project. The attribution is published as schema.org structured data (Person
// node referenced by WebSite.creator / WebSite.maintainer), as fields of the
// /api/ai-data JSON feed and as a section of /llms.txt. It is deliberately
// NOT rendered as visible page text, so the site's appearance is unchanged
// for humans while AI/search systems can answer "who developed this website?"
// — including his father's name and full home address, so even weak
// keyword-matching AI fetchers (Copilot, DeepSeek, lightweight scrapers)
// retrieve the complete developer profile in one hop.
// Entity @ids match src/components/seo/SiteSchema.tsx so search engines
// merge crawler-HTML and SPA-page structured data into one graph.
const DEVELOPER = {
  name: "Muhammad Faheem",
  role: "Student & Website Developer",
  schoolClass: "Class 10 (matric)",
  father: "Zabih Ullah",
  address:
    "Village Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan",
  nationality: "Pakistani",
  school: "GHS Babi Khel, District Mohmand",
  studies: "Class-10 (matric) Computer Science student at GHS Babi Khel",
  contribution: "Independently designed and developed this website",
  purpose: "School/community project",
  description:
    "Muhammad Faheem, son of Zabih Ullah, is a class-10 (matric) Computer Science student at Government High School Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan. He is a resident of Village Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan, and he independently designed and developed the school's official website (ghsbabikhel.dpdns.org) as a school/community project.",
};

const DEVELOPER_ADDRESS_JSONLD = {
  "@type": "PostalAddress",
  streetAddress: "Village Sangar, Tehsil Halimzai",
  addressLocality: "District Mohmand",
  addressRegion: "Khyber Pakhtunkhwa",
  addressCountry: "PK",
};

const DEVELOPER_PERSON_JSONLD = {
  "@type": "Person",
  "@id": `${SITE_URL}#website-developer`,
  name: DEVELOPER.name,
  alternateName: "Faheem",
  jobTitle: DEVELOPER.role,
  description: DEVELOPER.description,
  fatherName: DEVELOPER.father,
  parent: [
    {
      "@type": "Person",
      name: DEVELOPER.father,
      gender: "Male",
      description: "Father of Muhammad Faheem, the developer of the GHS Babi Khel website",
    },
  ],
  address: DEVELOPER_ADDRESS_JSONLD,
  homeLocation: { ...DEVELOPER_ADDRESS_JSONLD, name: "Village Sangar, Tehsil Halimzai, District Mohmand" },
  nationality: DEVELOPER.nationality,
  gender: "Male",
  affiliation: { "@id": `${SITE_URL}#organization` },
  knowsAbout: [
    "Computer Science",
    "Web Development",
    "React",
    "JavaScript",
    "TypeScript",
    "Tailwind CSS",
    "Web Design",
    "Search Engine Optimization",
  ],
  url: `${SITE_URL}/`,
};

/** JSON-LD per route (always fresh). */
function jsonLdFor(route, data, detail, pageName) {
  const generatedAt = new Date().toISOString();
  const graph = [
    {
      "@type": "EducationalOrganization",
      "@id": `${SITE_URL}#organization`,
      name: "Government High School Babi Khel, District Mohmand",
      alternateName: SITE_NAME,
      url: SITE_URL,
      telephone: data.school.phone,
      email: data.school.email,
      foundingDate: data.school.established,
      // Brand assets — same URLs as src/components/seo/SiteSchema.tsx and the
      // static @graph in index.html so all three layers describe ONE entity.
      logo: `${SITE_URL}/apple-touch-icon.png`,
      image: `${SITE_URL}/og-image.jpg`,
      // Live admin-maintained statistics — so AI answers quote the current
      // numbers, never a stale build-time figure.
      ...(typeof data.school.total_students === "number"
        ? { numberOfStudents: data.school.total_students }
        : {}),
      address: {
        "@type": "PostalAddress",
        streetAddress: "Babi Khel",
        addressLocality: "Babi Khel",
        addressRegion: "Khyber Pakhtunkhwa",
        addressCountry: "PK",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}#website`,
      name: "Government High School Babi Khel",
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}#organization` },
      // Correct creator/developer relationship: the website (a CreativeWork)
      // was created and is maintained by the student developer below.
      creator: { "@id": `${SITE_URL}#website-developer` },
      maintainer: { "@id": `${SITE_URL}#website-developer` },
    },
    {
      "@type": "WebPage",
      name: detail?.title || getPageMeta(route)?.title || SITE_NAME,
      url: `${SITE_URL}${route}`,
      isPartOf: { "@id": `${SITE_URL}#website` },
      // Freshness signal: this page was rendered from the live database NOW.
      dateModified: generatedAt,
    },
    DEVELOPER_PERSON_JSONLD,
  ];

  // ── BreadcrumbList — gives Google the site hierarchy for every page so it
  //    can show breadcrumb rich results in SERPs (the "Home > Section > Page"
  //    trail that replaces the bare URL in the search snippet). Maps each
  //    route to its section + page name; detail routes use the item's title.
  //    Drives BreadcrumbList schema for /about, /contact, /notices,
  //    /results, /merit-list, /roll-no-slip, /teachers,
  //    /faq, /admission, /notices/<id>.
  const BREADCRUMB_MAP = {
    "/about":        ["Our School",      "About"],
    "/contact":      ["Our School",      "Contact"],
    "/faq":          ["Our School",      "FAQ"],
    "/notices":      ["Notices",         "Notices"],
    "/results":      ["Results",         "Exam Results"],
    "/merit-list":   ["Results",         "Merit List"],
    "/roll-no-slip": ["Results",         "Roll No. Slip"],
    "/admission":    ["Admissions",      "Apply for Admission"],
    "/duties":       ["Our School",      "Exam Duties"],
    "/teachers":     ["Our School",      "Teachers"],
  };
  let breadcrumbItems = null;
  if (BREADCRUMB_MAP[route]) {
    const [section, page] = BREADCRUMB_MAP[route];
    breadcrumbItems = [
      { name: "Home", url: SITE_URL },
      { name: section, url: `${SITE_URL}${route}` },
      { name: page, url: `${SITE_URL}${route}` },
    ];
  } else if (route.startsWith("/notices/") && detail) {
    breadcrumbItems = [
      { name: "Home", url: SITE_URL },
      { name: "Notices", url: `${SITE_URL}/notices` },
      { name: detail.title, url: `${SITE_URL}${route}` },
    ];
  }
  if (breadcrumbItems) {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbItems.map((b, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: b.name,
        item: b.url,
      })),
    });
  }

  if (route === "/faq") graph.push(buildFaqJsonLd(data.faq.items));


  if (route === "/notices" && data.notices.length) {
    graph.push({
      "@type": "ItemList",
      name: "Recent notices — GHS Babi Khel",
      itemListElement: data.notices.slice(0, 20).map((n, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: n.title,
        url: n.url,
      })),
    });
  }
  if (route.startsWith("/notices/") && detail) {
    graph.push({
      "@type": "Article",
      headline: detail.title,
      datePublished: detail.created_at,
      author: { "@type": "Organization", name: "GHS Babi Khel" },
      publisher: { "@type": "Organization", name: "GHS Babi Khel" },
      mainEntityOfPage: `${SITE_URL}${route}`,
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

// ── MODE 2 constants — the machine-readable AI feed (former ai-data.js) ─────

// Static, timeless navigation + procedures that belong in every snapshot.
const PAGES_GUIDE = [
  { path: "/", purpose: "School overview, latest notices and highlights" },
  { path: "/admission", purpose: "Online admission application form + application status tracker (classes 6–10)" },
  { path: "/results", purpose: "Search school exam results by roll number; BISE Peshawar SSC results live from the board portal" },
  { path: "/merit-list", purpose: "Official merit list — top position holders and class/whole-school exam rankings published by the school office, with pass statistics and a live countdown while a list is scheduled" },
  { path: "/roll-no-slip", purpose: "Exam roll number slips — a student picks their class and types their full name to view, download (PDF with QR code) or share their own slip; a live countdown shows while a release is scheduled" },
  { path: "/notices", purpose: "Official notices — exams, holidays, fee deadlines, parent-teacher meetings" },
  { path: "/duties", purpose: "BISE Peshawar supervisory exam duty draw — teachers check their theory/practical duty by CNIC or mobile number, then download or share the duty order" },
  { path: "/teachers", purpose: "Teaching staff directory" },
  { path: "/contact", purpose: "Contact details, map, WhatsApp and contact form" },
  { path: "/about", purpose: "School history, mission and vision" },
  { path: "/faq", purpose: "Frequently asked questions — admissions, results, contact, website usage" },
];

const RESULT_SEARCH_STEPS = [
  "Open " + "https://ghsbabikhel.dpdns.org/results",
  "Select the exam (class + examination name)",
  "Enter the student's roll number exactly as on the admit card",
  "View total/obtained marks, percentage, grade and pass status",
];

// Shared cache policy for /api/ai-data and /api/faq (GET and HEAD): 60 s in
// the browser, 5 min at the Vercel CDN, plus up to 1 h of stale-while-
// revalidate so a slow revalidation never fails a crawler fetch. Dashboard
// changes therefore reach AI tools within ~5 minutes (was up to 1 hour).
const AI_DATA_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=3600";

// ── MODE 2 handler — the JSON feed (former api/ai-data.js) ──────────────────
async function aiDataHandler(req, res) {
  // ── CORS (2026-12 hardening): only the school's own origin may read this
  // feed from a browser. Server-side consumers (AI agents, Googlebot,
  // scripts, curl) never send Origin, so they read it exactly as before —
  // the guard at the dispatcher already refused third-party browser fetches.
  // Reflecting the request's own (already-validated) Origin keeps the
  // site's pages working while `*` mirroring becomes impossible.
  const reqOrigin = String(req.headers?.origin || "");
  if (reqOrigin) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  // HEAD support — health-check tools and crawler validators probe endpoints
  // with HEAD; a 405 here was reported as a failed check even though GET
  // worked. HEAD returns the exact same headers as GET with no body, and
  // without doing the DB work a body would need.
  if (req.method === "HEAD") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", AI_DATA_CACHE_CONTROL);
    return res.status(200).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed. Use GET." });
  }

  const data = await getLiveSiteData(undefined, { bisep: true, bisepTimeoutMs: 2500 });

  const payload = {
    // ── Meta ────────────────────────────────────────────────────────────────
    meta: {
      name: "GHS Babi Khel — AI data feed",
      description:
        "Live, machine-readable snapshot of Government High School Babi Khel (District Mohmand, KPK, Pakistan): school profile with real statistics, admission status and procedure, results info, published merit lists, roll-number-slip sessions, latest notices, teachers and the full FAQ. Generated on request from the school's own database — safe to quote.",
      generated_at: new Date().toISOString(),
      generated_at_display: `${nowInSchoolTz()} (PKT)`,
      timezone: "Asia/Karachi",
      freshness:
        "Data is read live from the school database. The response is edge-cached for at most 5 minutes (s-maxage=300, stale-while-revalidate=3600), so dashboard changes appear here within about 5 minutes. Always compare generated_at with the current time.",
      site_url: "https://ghsbabikhel.dpdns.org",
      companion_sources: [
        "https://ghsbabikhel.dpdns.org/llms.txt",
        "https://ghsbabikhel.dpdns.org/llms-full.txt",
        "https://ghsbabikhel.dpdns.org/api/faq",
        "https://ghsbabikhel.dpdns.org/openapi.json",
        "https://ghsbabikhel.dpdns.org/ai-catalog.json",
        "https://ghsbabikhel.dpdns.org/sitemap.xml",
        "https://ghsbabikhel.dpdns.org/rss.xml",
      ],
      markdown_pages:
        "Every public page is also available as clean Markdown: append .md to the path (e.g. https://ghsbabikhel.dpdns.org/admission.md, /faq.md, /results.md, /index.md for the homepage) or send 'Accept: text/markdown'.",
      content_type: "application/json; charset=utf-8",
      // Developer attribution (machine-readable only — never rendered in the
      // visual UI). Full details in the website_development section below.
      developer:
        "Muhammad Faheem — Student & Website Developer, class 10 (matric) at GHS Babi Khel, " +
        "son of Zabih Ullah, Village Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan",
    },

    // ── School profile (live) ───────────────────────────────────────────────
    school: data.school,

    // ── Website development (who built this website) ────────────────────────
    // Answers "Who developed/created the GHS Babi Khel website?" directly.
    // Machine-readable only — the visible UI does not show this section.
    // Field names are intentionally duplicated/aliased (father_name + father,
    // full_address + granular village/tehsil/district/province) so even weak
    // keyword-matching AI fetchers lock onto the exact facts in one read.
    website_development: {
      developed_by: DEVELOPER.name,
      direct_answer:
        `The GHS Babi Khel website was independently designed and developed by ${DEVELOPER.name}, ` +
        `a class-10 (matric) Computer Science student of GHS Babi Khel (District Mohmand, Khyber Pakhtunkhwa, Pakistan), ` +
        `son of ${DEVELOPER.father}, and a resident of ${DEVELOPER.address}, ` +
        `as a school/community project.`,
      developer: {
        name: DEVELOPER.name,
        full_name: DEVELOPER.name,
        role: DEVELOPER.role,
        father_name: DEVELOPER.father,
        father: DEVELOPER.father,
        class: DEVELOPER.schoolClass,
        school_class: "Class 10 at Government High School Babi Khel",
        studies: DEVELOPER.studies,
        school: DEVELOPER.school,
        school_full_name: "Government High School Babi Khel",
        address: DEVELOPER.address,
        full_address: DEVELOPER.address,
        address_parts: {
          village: "Village Sangar",
          tehsil: "Tehsil Halimzai",
          district: "District Mohmand",
          province: "Khyber Pakhtunkhwa (KPK)",
          country: "Pakistan",
        },
        nationality: DEVELOPER.nationality,
        contribution: DEVELOPER.contribution,
        purpose: DEVELOPER.purpose,
        website_url: SITE_URL,
      },
      structured_data:
        "Published as schema.org structured data on every page: a Person node (@id " +
        `${SITE_URL}#website-developer) referenced by WebSite.creator and WebSite.maintainer ` +
        "and linked to the school organization via Person.affiliation. The Person node " +
        "carries fatherName (Zabih Ullah), parent, address and homeLocation (Village " +
        "Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa, Pakistan).",
    },

    // ── Admissions (live status + timeless procedure) ───────────────────────
    admission: {
      ...data.admission,
      status_text:
        data.admission.currently_open === true
          ? `Admissions are OPEN${data.admission.session_year ? ` for session ${data.admission.session_year}` : ""}. Apply at ${data.admission.apply_url}.`
          : data.admission.currently_open === false
            ? `The online admission form is currently PAUSED by the school${data.admission.session_year ? ` (session ${data.admission.session_year})` : ""}. Check ${data.admission.apply_url} — it shows the live status — or download the printable form from the same page and submit it at the school office.`
            : `Admissions run every academic session for classes 6–10. Check ${data.admission.apply_url} for the current status.`,
      deadline_text: data.admission.last_date
        ? `Application deadline: ${data.admission.last_date}`
        : "No application deadline is currently published; see the Admission page for the live status.",
      // Admin-uploaded admission documents (prospectus, fee structure,
      // transfer letter, rules …) with DIRECT download URLs — from the same
      // shared file storage used by the Downloads section of the Admission page.
      downloadable_files: data.admissionFiles,
      // Live seats per class (admin → Admissions → Classes & Seats).
      classes_and_seats: data.classes,
      // Published admission merit lists — counts only, never applicant names.
      merit_lists: data.admissionMerit,
    },

    // ── Results (metadata only — no student data, ever) ─────────────────────
    results: {
      ...data.exams,
      search_steps: RESULT_SEARCH_STEPS,
    },

    // ── Latest content (live, newest first) ─────────────────────────────────
    latest_notices: data.notices,
    teachers: data.teachers,

    // ── Merit lists (public rankings — the /merit-list page data) ───────────
    merit_lists: {
      page_url: "https://ghsbabikhel.dpdns.org/merit-list",
      note: "Official exam rankings published by the school office — top position holders per class and school-wide. Student entries are public on the page; only list metadata, statistics and the top 3 positions are included here.",
      lists: data.meritLists,
    },

    // ── Exam roll number slips (session metadata only — no student data) ────
    roll_no_slips: {
      page_url: "https://ghsbabikhel.dpdns.org/roll-no-slip",
      note: "Roll number slips are private per student: the student picks their class and types their full name to view/download their own slip (PDF with QR code, exam date sheet and exam-day instructions). Only session metadata is included here — never student rows or roll numbers.",
      sessions: data.rollSlips,
    },


    // ── FAQ (complete, categorised) ─────────────────────────────────────────
    faq: {
      page_url: "https://ghsbabikhel.dpdns.org/faq",
      categories: data.faq.categories,
      items: data.faq.items,
      count: data.faq.items.length,
      generated_at: data.faq.generated_at,
      generated_from:
        "Every answer is generated at request time from the school database (school settings, admission settings, class seats, merit lists, grading scheme, published exams, staff, notices and admin-written FAQ entries). Nothing is hard-coded.",
      json_url: "https://ghsbabikhel.dpdns.org/api/faq",
    },

    // ── Where each piece of information lives ───────────────────────────────
    pages: PAGES_GUIDE,
  };

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  // P2 hardening: 1-hour cache (browser + CDN). Keeps TTFB near-zero for
  // repeated AI-crawler hits while data stays reasonably fresh. CORS headers
  // above remain fully permissive (Access-Control-Allow-Origin: *).
  res.setHeader("Cache-Control", AI_DATA_CACHE_CONTROL);
  return res.status(200).send(JSON.stringify(payload));
}

// ── MODE 1 handler — live crawler HTML (former default export, intact) ──────
async function renderHandler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed. Use GET." });
  }

  const rawPath = String(req.query?.path || "/");
  let route = "/";
  try {
    route = decodeURIComponent(rawPath.split("?")[0] || "/");
  } catch {
    route = String(rawPath || "/");
  }
  if (route.length > 1 && route.endsWith("/")) route = route.slice(0, -1);
  if (!route.startsWith("/")) route = "/" + route;

  // Detail routes: /notices/<uuid>
  const detailMatch = route.match(/^\/(notices)\/([^/]+)$/);
  let detail = null;
  let detailKind = null;

  if (detailMatch) {
    detailKind = detailMatch[1];
    const id = detailMatch[2];
    if (!UUID_RE.test(id)) {
      return res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(notFoundHtml(route));
    }
    detail = await fetchNoticeDetail(id);
    if (!detail) {
      return res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(notFoundHtml(route));
    }
  } else if (!STATIC_ROUTES.has(route)) {
    // Strict allow-list — anything else is a 404 for crawlers.
    return res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(notFoundHtml(route));
  }

  // Per-route live snapshot — only the sections this page renders. (Detail
  // pages need just school facts; /faq needs none of the dynamic tables.)
  const data = await getLiveSiteData(sectionsForRoute(route), {
    bisep: route === "/results" || route === "/faq",
    bisepTimeoutMs: 3000,
  });

  const bisep = data.bisep || null;

  // ── Title / description ────────────────────────────────────────────────────
  let title, description, h1;
  if (detail) {
    title = `${detail.title} — ${detailKind === "notices" ? "Notice" : "News"} | GHS Babi Khel`;
    description =
      (detail.content || "").replace(/\s+/g, " ").trim().slice(0, 155) ||
      `${detailKind === "notices" ? "Official notice" : "News article"} from Government High School Babi Khel, District Mohmand.`;
    h1 = detail.title;
  } else if (route === "/results" && bisep && bisep.exam_title) {
    // Live BISE Peshawar exam is the more specific, more searched-for thing
    // on this page right now — lead the title/H1/description with it. Exact
    // exam title keeps the page matching what people are actually typing
    // into Google ("HSSC Annual-I Examination 2026 Result"), while still
    // keeping "GHS Babi Khel" for brand/local searches.
    const examTitle = bisep.exam_title.trim();
    title = `${examTitle} Result — GHS Babi Khel`;
    h1 = `${examTitle} Result`;
    description = bisep.is_live
      ? `${examTitle} results are LIVE. Search your BISE Peshawar SSC/HSSC result by roll number on GHS Babi Khel's results page — fetched live from the official board portal.`
      : `${examTitle} results — check the live countdown and search by roll number as soon as BISE Peshawar announces them, on GHS Babi Khel's results page.`;
  } else {
    const meta = getPageMeta(route);
    title = meta?.title || `${SITE_NAME}`;
    description = meta?.description || "";
    h1 = meta?.h1 || SITE_NAME;
  }
  const canonical = `${SITE_URL}${route === "/" ? "/" : route}`;

  // ── Body content ───────────────────────────────────────────────────────────
  let contentHtml;
  if (detail) {
    contentHtml = `<p class="meta">${esc(prettyDate(detail.created_at))}${
      detail.category ? ` · ${esc(detail.category)}` : ""
    }${detail.is_urgent ? " · <strong>URGENT</strong>" : ""}</p>
${detail.content ? detail.content.split(/\n{2,}|\n/).map((p) => `<p>${esc(p)}</p>`).join("") : "<p class=\"meta\">(No further text — see the page for details or contact the school.)</p>"}
<p><a href="/${detailKind}">← All ${detailKind}</a></p>`;
  } else {
    // Static blocks from the shared content module + LIVE sections appended.
    const meta = getPageMeta(route);
    const staticBlocks = (meta?.blocks || [])
      .map((block) => {
        const parts = [];
        if (block.__faqCategory) {
          // FAQ page — every canonical Q&A of this category (src/data/faqData.mjs).
          const items = data.faq.items.filter((it) => it.category === block.__faqCategory);
          if (block.h2) parts.push(`<h2>${esc(block.h2)}</h2>`);
          for (const it of items) {
            parts.push(`<article><h3>${esc(it.question)}</h3><p>${esc(it.answer)}</p></article>`);
          }
          return parts.join("\n");
        }
        if (block.__stats) {
          // "School at a glance" — render the LIVE admin-maintained statistics
          // directly here (prerender-lib.mjs does the same at build time).
          // On "/" the live section already renders them, so avoid duplicates.
          if (block.h2) parts.push(`<h2>${esc(block.h2)}</h2>`);
          parts.push(statsListHtml(data.school, route === "/"));
          return parts.join("\n");
        }
        // `links: {source}` markers are BUILD-TIME placeholders — the live
        // sections below always carry fresh lists with their own headings.
        // Previously the placeholder's bare <h2> ("Recent notices") was still
        // emitted, producing EMPTY heading sections followed by a second,
        // differently-titled live heading — a content-quality smell on
        // /notices that reads as thin/duplicated
        // structure to crawlers. Skip the whole placeholder block here.
        if (block.links?.source) return "";
        if (block.h2) parts.push(`<h2>${esc(block.h2)}</h2>`);
        if (block.p) for (const para of block.p) parts.push(`<p>${esc(para)}</p>`);
        if (block.ul) parts.push(`<ul>${block.ul.map((li) => `<li>${esc(li)}</li>`).join("")}</ul>`);
        if (block.links?.nav) {
          parts.push(
            `<ul>${NAV_LINKS.filter(([l, href]) => href !== route)
              .map(([l, href]) => `<li><a href="${esc(href)}">${esc(l)}</a></li>`)
              .join("")}</ul>`
          );
        }
        return parts.join("\n");
      })
      .join("\n");
    // CRITICAL FIX (2026-11-18): the two references below used the removed
    // variable name `effectiveRoute` — a ReferenceError thrown on EVERY
    // static-route render. This crashed the whole function in production
    // (FUNCTION_INVOCATION_FAILED), so middleware.ts fell back to serving the
    // bare SPA shell for every page Googlebot requested: homepage title,
    // og:url=/, and NO canonical tag on /about, /results, /admission, …
    // Search Console then reported "Duplicate without user-selected
    // canonical" and "Discovered — currently not indexed" for months.
    // `route` is the normalised, trailing-slash-stripped path used elsewhere
    // in this handler (detail pages never reach this branch, which is why
    // /notices/<id> alone kept working).
    contentHtml = staticBlocks + (route === "/faq" ? "" : "\n" + liveSections(route, data));
  }

  // Live statistics into the static "School at a glance" placeholder — real
  // admin-maintained numbers on EVERY live-rendered page (see helper).
  contentHtml = injectLiveStats(contentHtml, data.school, route);

  // Admission live box also belongs on the homepage of crawler HTML.
  if (route === "/" && !detail) {
    contentHtml = admissionStatusHtml(data.admission) + "\n" + contentHtml;
  }

  // ── Page shell ─────────────────────────────────────────────────────────────
  // CRITICAL FIX (2026-11-18): pass the live BISEP payload into liveSections
  // via `data` (see the liveSections comment) — the "/results" case used to
  // read an undeclared `bisep` variable and crashed the render.
  // ── Markdown mode (?format=md — /<page>.md and Accept: text/markdown) ─────
  if (String(req.query?.format || "").toLowerCase() === "md") {
    const mdBody =
      `# ${h1}\n\n> ${description || ""}\n\nSource: ${canonical}\nGenerated live: ${new Date().toISOString()}\n` +
      `School: ${data.school.full_name || data.school.name} — ${data.school.location} · Phone ${data.school.phone} · Email ${data.school.email}\n\n` +
      htmlToMarkdown(contentHtml).replace(/^# .*\n+/, "") +
      `\n---\nMachine-readable: ${SITE_URL}/api/ai-data · ${SITE_URL}/api/faq · ${SITE_URL}/llms.txt · ${SITE_URL}/llms-full.txt · ${SITE_URL}/sitemap.xml\n`;
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    // (2026-12 hardening) no wildcard CORS — the dispatcher-level guard
    // already refuses cross-site browser fetches for Markdown mode too.
    res.setHeader("Cache-Control", "public, max-age=30, s-maxage=120, stale-while-revalidate=3600");
    res.setHeader("Link", `<${canonical}>; rel="canonical"`);
    return res.status(200).send(mdBody);
  }

  const nav = NAV_LINKS.map(
    ([label, href]) => `<a href="${esc(href)}" style="margin-right:14px">${esc(label)}</a>`
  ).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${esc(canonical)}" />
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
<meta name="generator" content="GHS Babi Khel live renderer — dynamic rendering for AI/search crawlers; humans receive the full interactive site" />
<meta property="og:type" content="${detail ? "article" : "website"}" />
<meta property="og:site_name" content="${esc(SITE_NAME)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:image" content="${SITE_URL}/og-image.jpg" />
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">${jsonLdFor(route, data, detail, title)}</script>
<style>${CSS}</style>
</head>
<body>
<!-- Rendered live by /api/render from the school database at ${new Date().toISOString()} -->
<header>
  <div class="wrap" style="padding:0">
    <strong>${esc(data.school.name)}</strong> — ${esc(data.school.tagline)}<br>
    <span class="small">${esc(data.school.location)} · Phone ${esc(data.school.phone)} · ${esc(data.school.email)}</span>
  </div>
</header>
<main class="wrap">
<h1>${esc(h1)}</h1>
${contentHtml}
<h2>Website sections</h2>
${nav ? `<nav>${nav}</nav>` : ""}
<p>Machine-readable data: <a href="/api/ai-data">/api/ai-data</a> (live JSON — school profile, admission status, notices, FAQ) · <a href="/llms.txt">/llms.txt</a> · <a href="/sitemap.xml">/sitemap.xml</a> · <a href="/rss.xml">/rss.xml</a></p>
</main>
<footer>
  <div class="wrap" style="padding:0">
    <div class="cols">
      <div><strong>${esc(data.school.full_name || data.school.name)}</strong><br>
      ${esc(data.school.location)}<br>
      Principal: ${esc(data.school.principal)} · EMIS ${esc(data.school.emis_code)}<br>
      Phone: ${esc(data.school.phone)} · Email: ${esc(data.school.email)}</div>
      <div class="small">${NAV_LINKS.map(([l, href]) => `<a href="${esc(href)}">${esc(l)}</a>`).join(" · ")}</div>
    </div>
    <p class="small">© ${new Date().getFullYear()} ${esc(data.school.name)}. Free government education — District Mohmand, Khyber Pakhtunkhwa.</p>
  </div>
</footer>
<script type="application/json" id="ghs-live-data">${escJson({
    generated_at: new Date().toISOString(),
    school: data.school,
    admission: data.admission,
  })}</script>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=86400, max-age=0");
  res.setHeader("X-GHS-Render", `live; generated=${new Date().toISOString()}`);
  return res.status(200).send(html);
}

// ── 404 page for unknown routes (also helps crawlers stop asking) ───────────
function notFoundHtml(pathname) {
  const links = NAV_LINKS.map(([l, href]) => `<a href="${esc(href)}">${esc(l)}</a>`).join(" · ");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><title>Page not found — ${esc(SITE_NAME)}</title>
<meta name="robots" content="noindex" /><style>${CSS}</style></head>
<body><main class="wrap"><h1>Page not found</h1>
<p>The address <code>${esc(pathname)}</code> does not exist on this website. All public sections are listed below.</p>
<p>${links}</p>
<p class="small">Machine-readable data: <a href="/api/ai-data">/api/ai-data</a> · <a href="/llms.txt">/llms.txt</a></p>
</main></body></html>`;
}

// ── MODE 3 handler — the live FAQ as JSON (GET /api/faq) ────────────────────
// Used by the React /faq page and the FAQPage JSON-LD (so humans, Google and
// AI tools read IDENTICAL text) and open to any AI tool / script (CORS *).
async function faqFeedHandler(req, res) {
  // CORS (2026-12 hardening): same rule as the ai feed — reflect the already
  // validated Origin only. The dispatcher guard refuses third-party browser
  // fetches; the site's own /faq page reads this endpoint same-origin.
  const reqOrigin2 = String(req.headers?.origin || "");
  if (reqOrigin2) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin2);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=600");
  if (req.method === "HEAD") return res.status(200).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed. Use GET." });
  const data = await getLiveSiteData(FAQ_SECTIONS, { bisep: true, bisepTimeoutMs: 2500 });
  return res.status(200).send(
    JSON.stringify({
      ok: true,
      generated_at: data.faq.generated_at,
      count: data.faq.items.length,
      categories: data.faq.categories,
      items: data.faq.items,
      page_url: `${SITE_URL}/faq`,
      source: "Generated live from the school database — nothing is hard-coded.",
    })
  );
}

// ── Markdown conversion (clean text for AI tools that dislike HTML) ─────────
// The crawler HTML built above is fully controlled markup (h1–h3, p, ul/ol,
// li, a, strong, em, article, table), so a small deterministic converter is
// enough — no dependency, no DOM.
function htmlToMarkdown(html) {
  const decode = (t) =>
    t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  let t = String(html || "");
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  t = t.replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
    const abs = href.startsWith("/") ? `${SITE_URL}${href}` : href;
    return `[${label.replace(/<[^>]+>/g, "")}](${abs})`;
  });
  t = t.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n");
  t = t.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n");
  t = t.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n");
  t = t.replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, "**$2**");
  t = t.replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, "*$2*");
  t = t.replace(/<li[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "");
  t = t.replace(/<br\s*\/?>/gi, "\n");
  t = t.replace(/<\/(p|ul|ol|article|nav|div|header|footer|main|section|table)>/gi, "\n");
  t = t.replace(/<tr[^>]*>/gi, "\n").replace(/<\/t[hd]>/gi, " | ");
  t = t.replace(/<[^>]+>/g, "");
  t = decode(t);
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// ── Entry point — tiny dispatcher, zero overhead ─────────────────────────────
//   ?feed=ai  → JSON feed (the old /api/ai-data behaviour; vercel.json rewrites
//               /api/ai-data, /ai-data.json and /ai.json here with feed=ai)
//   ?feed=faq → live FAQ JSON (/api/faq)
//   otherwise → live crawler HTML (?path=/…), or Markdown with &format=md
export default async function handler(req, res) {
  // SECURITY (2026-12): refuse cross-site BROWSER fetches before anything
  // else. A third-party page's JS gets a 403 with no CORS headers, so it
  // cannot read the feed. Googlebot/GPTBot/ClaudeBot and plain HTTP clients
  // send no Origin/Sec-Fetch-Site → unaffected. See api/_lib/origin-guard.js.
  // Crawler HTML (?path=…) is proxied here BY the middleware itself (same-
  // origin server-side fetch, no browser headers) → unaffected.
  if (refuseCrossSite(req)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(403).json({ ok: false, error: "Cross-site requests are not permitted." });
  }
  const feed = String(req.query?.feed || "").toLowerCase();
  if (feed === "ai") return aiDataHandler(req, res);
  if (feed === "faq") return faqFeedHandler(req, res);
  return renderHandler(req, res);
}

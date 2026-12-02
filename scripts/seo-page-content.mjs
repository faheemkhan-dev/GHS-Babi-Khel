// ─────────────────────────────────────────────────────────────────────────────
// scripts/seo-page-content.mjs — Build-time crawler-readable page content
//
// PURPOSE
// ───────
// Every public page of the site is a client-rendered React component. When the
// Chromium prerender step cannot run (browser unavailable on a CI builder, or
// a route fails to render), AI/search crawlers would otherwise receive the
// bare 3.3 KB SPA shell — which contains ~60 characters of readable text and
// is exactly the "discoverable but unreadable" problem reported with ChatGPT
// and friends.
//
// This module is the guaranteed floor: for EVERY public route it carries real,
// accurate, crawler-readable HTML (headings, paragraphs, lists, internal
// links) plus per-route <title>/meta description/JSON-LD. The prerender
// pipeline injects this content into the built shell and writes it to
// dist/<route>/index.html whenever (and only whenever) the Chromium render did
// not produce a full page for that route.
//
// FACTS: all school facts below mirror api/llms.js (phone, email, principal,
// EMIS code, BISE Peshawar affiliation, classes 6–10 …) so crawlers never read
// conflicting information. When something about the school changes, update it
// in api/llms.js AND here.
//
// The React app replaces this static block the moment it mounts, so human
// visitors always see the live interactive site.
// ─────────────────────────────────────────────────────────────────────────────

import { FAQ_ITEMS, FAQ_CATEGORIES } from "../src/data/faqData.mjs";

export const SITE_URL = "https://ghsbabikhel.dpdns.org";
export const SITE_NAME = "GHS Babi Khel";
export const SITE_LONG_NAME = "Government High School Babi Khel, District Mohmand";

const SCHOOL_FACTS = [
  "Full name: Government High School Babi Khel (GHS Babi Khel)",
  "Location: Babi Khel, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan",
  "Established: 2018",
  "EMIS code: 60673",
  "Principal: Mr. Imdad Ullah",
  "Classes offered: 6, 7, 8, 9 and 10 (matriculation)",
  "Board affiliation: BISE Peshawar — classes 9 and 10 sit board examinations",
  "Phone: +92 346 9898295",
  "Email: ghsbabikhel@gmail.com",
];

// Main public navigation — appended to every fallback page as internal links
// so crawlers can discover every section from any single page.
export const NAV_LINKS = [
  ["Home", "/"],
  ["About", "/about"],
  ["Contact", "/contact"],
  ["Admission", "/admission"],
  ["Notices", "/notices"],
  ["Results", "/results"],
  ["Merit List", "/merit-list"],
  ["Roll No. Slip", "/roll-no-slip"],
  ["Exam Duties", "/duties"],
  ["Teachers", "/teachers"],
  ["FAQ", "/faq"],
];

// ── Per-route content ────────────────────────────────────────────────────────
// blocks: h2 = section heading, p = paragraph, ul = bullet list,
//         links = [label, href] rendered as a list (e.g. latest notices).
const PAGES = {
  "/": {
    title: "GHS Babi Khel — Government High School, District Mohmand KPK",
    description:
      "Official website of Government High School (GHS) Babi Khel, District Mohmand, KPK, Pakistan. Online admission applications, exam results by roll number, merit lists, exam roll number slips, notices and a teacher directory for classes 6 to 10.",
    h1: "Government High School Babi Khel — District Mohmand, KPK",
    blocks: [
      {
        p: [
          "Government High School (GHS) Babi Khel is a government high school in Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan, established in 2018 (EMIS code 60673). The school offers classes 6 to 10 and is affiliated with BISE Peshawar, the Board of Intermediate and Secondary Education Peshawar, whose examinations our class 9 and 10 students sit every year. Mr. Imdad Ullah is the principal of the school.",
          "This official website is the school's digital front door. Students and parents can apply for admission online, search exam results by roll number, read official notices, view merit lists, download exam roll number slips and browse the teacher directory. The site also works as a Progressive Web App (PWA), so it can be installed on a phone and used offline.",
        ],
      },
      // Filled at build time with the REAL numbers from school_settings —
      // AI tools must read actual statistics, never a "0+" placeholder.
      { h2: "School at a glance", __stats: true },
      {
        h2: "What you can do on this website",
        ul: [
          "Apply online for admission to classes 6–10 and track your application status by reference number, B-Form number or contact number",
          "Search school exam results by roll number (1st/2nd semester for classes 6–8; Mid-Term/Final-Term for classes 9–10)",
          "Search BISE Peshawar board results (SSC 9th/10th) live from the official board portal",
          "View the official Merit List — top position holders of each class and school-wide rankings with pass statistics",
          "Find, download and share your exam Roll No. Slip with its QR code and the exam date sheet",
          "Read official notices — holidays, exam schedules, fee deadlines and parent-teacher meetings",
          "Browse the teaching staff directory",
        ],
      },
      { h2: "Latest notices", links: { source: "notices", empty: "Open the Notices page for the latest official notices." } },
    ],
  },

  "/about": {
    title: "About Us — GHS Babi Khel, District Mohmand",
    description:
      "About Government High School Babi Khel, District Mohmand, KPK: established 2018, EMIS code 60673, principal Mr. Imdad Ullah, classes 6–10, affiliated with BISE Peshawar. Our mission, vision and values.",
    h1: "About GHS Babi Khel",
    blocks: [
      {
        p: [
          "Government High School Babi Khel is a public high school serving Babi Khel and the surrounding villages of District Mohmand, Khyber Pakhtunkhwa, Pakistan. The school was established in 2018 under the Elementary & Secondary Education Department of Khyber Pakhtunkhwa and is registered with EMIS code 60673. It educates students from class 6 through class 10, preparing them for the Secondary School Certificate examinations conducted by BISE Peshawar.",
          "The school serves a rural tribal district, and its mission is to give every child of the area access to qualified teachers, a proper science education and modern learning tools, under the Government of Khyber Pakhtunkhwa's free-education policy for government schools.",
        ],
      },
      {
        h2: "Mission",
        p: [
          "Our mission is to provide quality, accessible education to the children of Babi Khel and nearby areas of District Mohmand; to build strong foundations in mathematics, science, languages and computer literacy; and to prepare students to pass their board examinations with confidence and continue on to colleges and universities across Pakistan.",
        ],
      },
      {
        h2: "Vision",
        p: [
          "Our vision is an educated Mohmand: a generation of students from this region who can compete with students anywhere in Pakistan, who respect knowledge and teachers, and who return to serve their community as doctors, engineers, teachers, officers and skilled professionals.",
        ],
      },
      {
        h2: "School facts",
        ul: SCHOOL_FACTS,
      },
      // Real numbers from school_settings, injected at build time.
      { h2: "School at a glance", __stats: true },
    ],
  },

  "/contact": {
    title: "Contact Us — GHS Babi Khel, District Mohmand",
    description:
      "Contact Government High School Babi Khel: phone +92 346 9898295, email ghsbabikhel@gmail.com, Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan. Contact form, WhatsApp and location map.",
    h1: "Contact GHS Babi Khel",
    blocks: [
      {
        p: [
          "Parents, guardians and students are welcome to contact the school for admission queries, result verification, notices or any other matter. During working days the school office is open in the morning shift; a contact form and WhatsApp option are also available on this page for written queries, and an embedded map shows the school location in Babi Khel, District Mohmand.",
        ],
      },
      {
        h2: "Contact details",
        ul: [
          "School: Government High School Babi Khel",
          "Address: Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan",
          "Phone: +92 346 9898295",
          "Email: ghsbabikhel@gmail.com",
          "Principal: Mr. Imdad Ullah",
          "Facebook page: https://www.facebook.com/share/1EERTSk1W7/",
        ],
      },
      {
        p: [
          "For admission questions, please first check the Admission page — it explains eligibility, required documents and the online application process, and lets you track an already-submitted application. For exam dates and holidays, see the Notices page, which is updated by the school administration throughout the year.",
        ],
      },
    ],
  },

  "/admission": {
    title: "Admission — GHS Babi Khel (Classes 6–10)",
    description:
      "Online admission application for Government High School Babi Khel, District Mohmand — classes 6 to 10. Required documents, application process and online application status tracker.",
    h1: "Admissions at GHS Babi Khel",
    blocks: [
      {
        p: [
          "Admissions at Government High School Babi Khel are open every academic session for classes 6 to 10. Whether admissions are open, the session, the dates, the classes and seats, the application processing fee and the published merit lists are set by the school office and shown live in the sections below and at the top of the Admission page. Parents can apply online through the application form on this page — the form issues a reference number that can be used to track the application status on the same website.",
        ],
      },
      {
        h2: "Who can apply",
        ul: [
          "Students seeking admission to the classes that currently have open seats (see Classes and seats)",
          "Students migrating from other schools within District Mohmand or from other districts (school leaving certificate required)",
          "Class 9 and 10 students who will appear in BISE Peshawar board examinations as regular candidates",
        ],
      },
      {
        h2: "Required documents",
        ul: [
          "Student B-Form (NADRA)",
          "Recent passport-size photograph of the student",
          "Previous class result card / marksheet (where applicable)",
          "School Leaving Certificate (SLC) — required for all admissions, fresh and migration",
          "Father's / guardian's CNIC copy",
        ],
      },
      {
        h2: "How to apply",
        ul: [
          "Fill the online admission form on this page and submit it",
          "Save the reference number shown after submission",
          "Pay the application processing fee (if the school has set one) using the challan shown after submission, before the fee deadline",
          "Track your application any time by reference number, B-Form number or contact number (full timeline in the Applicant Portal at /admission/portal)",
          "Seats are filled through the admission merit list ranked on previous-class marks; merit-listed students submit their documents at the school office to complete enrolment",
        ],
      },
      // Filled at build time (prerender-lib.mjs) with the ACTUAL admin-uploaded
      // admission files (category "Admission") — direct download
      // URLs, so even a static snapshot points AI tools at the real forms.
      {
        h2: "Downloadable admission documents",
        links: {
          source: "admission-files",
          empty: "The admission prospectus, fee structure, transfer letter and rules are generated directly on the Admission page — open it in a browser and use the download buttons.",
        },
      },
    ],
  },

  "/notices": {
    title: "Notices — GHS Babi Khel, District Mohmand",
    description:
      "Official notices of Government High School Babi Khel — holidays, exam schedules and date sheets, fee deadlines, parent-teacher meetings and urgent announcements for students and parents.",
    h1: "Official Notices",
    blocks: [
      {
        p: [
          "This page lists the official notices of Government High School Babi Khel, District Mohmand. The school administration publishes exam schedules and date sheets, holiday announcements, fee deadlines, parent-teacher meeting dates and other urgent information here. Each notice shows its publication date and category, and urgent notices are highlighted at the top. Open any notice to read the full details.",
        ],
      },
      { h2: "Recent notices", links: { source: "notices", empty: "All current notices are listed on this page." } },
    ],
  },

  // "/results" (added 2026-11-30): this entry was MISSING from PAGES, so
  // getPageMeta("/results") returned null in THREE places at once —
  //   1. api/render.js fell back to title "GHS Babi Khel", an EMPTY meta
  //      description and h1 "GHS Babi Khel" whenever the BISE Peshawar lookup
  //      timed out (live-verified 2026-11-30: Googlebot received exactly that
  //      keyword-less 9 KB page for the school's highest-intent SEO page), and
  //   2. scripts/prerender-lib.mjs `if (!meta) continue;` silently SKIPPED
  //      /results in the static-fallback phase, so dist/results/index.html
  //      could never exist even when the build pipeline ran, and
  //   3. the middleware shell-fallback had no metadata for the route.
  // The title/description here must stay in sync with ROUTE_SEO_META in
  // middleware.ts and with the BISEP-aware titles in api/render.js.
  "/results": {
    title: "Exam Results — Search by Roll Number | GHS Babi Khel",
    description:
      "Check GHS Babi Khel exam results by roll number — school exams (classes 6–10) and BISE Peshawar SSC 9th/10th results live from the official board portal. Grades, percentages and pass status.",
    h1: "Exam Results",
    blocks: [
      {
        p: [
          "The Results page of Government High School Babi Khel lets students and parents check examination results by roll number. It covers the school's own examinations — 1st and 2nd semester for classes 6 to 8, Mid-Term and Final-Term for classes 9 and 10 — as well as the BISE Peshawar Secondary School Certificate (SSC) 9th and 10th class results, which are fetched live from the Board's official result portal, cloud.bisep.edu.pk.",
          "When a BISE Peshawar result cycle is upcoming, the page shows a live countdown to the official announcement; the moment results are declared, the search becomes active and a roll number shows the full result — total and obtained marks, percentage, grade and pass status. School examination results are published by the school administration as each exam is marked and finalised.",
        ],
      },
      { h2: "How to check a result", ul: [
        "Open the Results page and choose the exam (class and examination name)",
        "Enter the student's roll number exactly as printed on the admit card or roll number slip",
        "Read the result — obtained marks, total marks, percentage, grade and pass status",
        "For BISE Peshawar SSC results, the same roll number search queries the Board's live result portal directly",
      ] },
      {
        h2: "Privacy of student marks",
        p: [
          "Individual results are private. A result appears only when the correct roll number is entered — marks are never listed publicly for the whole class. The same roll number is printed on the student's roll number slip, which can be found on the Roll No. Slip page of this website.",
        ],
      },
    ],
  },

  "/teachers": {
    title: "Teachers — Staff Directory | GHS Babi Khel",
    description:
      "Teaching staff of Government High School Babi Khel, District Mohmand — subject teachers for classes 6–10 with qualifications, and the principal Mr. Imdad Ullah.",
    h1: "Our Teachers",
    blocks: [
      {
        p: [
          "Government High School Babi Khel is staffed by qualified subject teachers appointed through the Khyber Pakhtunkhwa Elementary & Secondary Education Department. The staff directory on this page lists the teaching staff with their subjects and qualifications, led by the principal, Mr. Imdad Ullah. Teachers cover Mathematics, Physics, Chemistry, Biology, English, Urdu, Islamiat, Pakistan Studies and Computer Science for classes 6 to 10.",
        ],
      },
    ],
  },

  "/merit-list": {
    title: "Merit List — Toppers & Position Holders | GHS Babi Khel",
    description:
      "Official merit list of GHS Babi Khel — top position holders of each class and school-wide exam rankings with marks, percentages, grades and pass statistics, published by the school office.",
    h1: "Merit List",
    blocks: [
      {
        p: [
          "The Merit List page shows the official examination rankings of Government High School Babi Khel as published by the school office. Each list covers one exam — 1st or 2nd semester for classes 6–8, Mid-Term or Final-Term for classes 9–10, or a school-wide list — and shows every listed student's position, name, class, obtained marks, percentage and grade, together with summary statistics such as the total number of students, the passing count, the highest percentage and the average. When the school schedules a merit list in advance, the page shows a live countdown and the rankings appear automatically the moment it reaches zero. A published merit list can also be shared directly from the page as a merit card.",
        ],
      },
    ],
  },

  "/roll-no-slip": {
    title: "Roll No. Slip — School & BISE Peshawar HSSC Admit Card | GHS Babi Khel",
    description:
      "Exam roll number slips — GHS Babi Khel school slips (classes 6–10) plus BISE Peshawar HSSC (Intermediate) roll no slips live from the board: view, download (PDF) or share your slip with the exam date sheet, centre, practicals and exam-day instructions.",
    h1: "Roll No. Slip",
    blocks: [
      {
        p: [
          "Exam roll number slips are released on this page by the school administration. While a release is scheduled, a live countdown shows exactly when the slips appear, and the page flips automatically the moment the countdown reaches zero. Once live, a student picks their class (6 to 10) and types their full name — only their own slip appears, keeping every other student's slip private. Each slip is an exact replica of the office copy: the school header, the student's information with exam roll number and QR code, the class's exam date sheet and the exam-day instructions, and it can be downloaded as a PDF identical to the printed version or shared. Students must bring the slip to every paper — no slip, no entry to the examination hall.",
        ],
      },
      {
        p: [
          "This page is also connected to BISE Peshawar's official roll number slip portal for the school's students who are now in Intermediate (HSSC). A student finds their board roll no slip by entering their previous (1st-year or old) roll number, or their complete name together with their complete father name. The lookup runs live against BISE Peshawar's portal and shows the student's own slip: name, father name, roll number, registration number, group, exam centre, the paper-by-paper date sheet with days and times, the practical schedule with lab and shift, and the board's instructions. The slip can be downloaded as a PDF, shared as a card, or added straight to the phone's calendar with reminders — and while the school has no slips published, this board lookup is the page's main content, so former students always have a reason to come here.",
        ],
      },
    ],
  },


  "/duties": {
    title: "Exam Duties — BISE Peshawar Supervisory Draw | GHS Babi Khel",
    description:
      "Check your BISE Peshawar supervisory exam duty at GHS Babi Khel — look up the computerized draw by CNIC or mobile number for theory and practical duties, then download or share your duty order.",
    h1: "Exam Duties",
    blocks: [
      {
        p: [
          "This page shows the Board of Intermediate and Secondary Education (BISE) Peshawar supervisory duty draw results for the teaching staff of Government High School Babi Khel. A teacher checks their own computerized draw result by choosing the duty type — Theory duties or Practical duties — and entering their CNIC or mobile number; the lookup runs live against the Board's own published draw. If selected, the page shows the appointment details exactly as the Board returned them: designation, institute, examination center with its number, report date and time, the examination commencing date, the letter's reference number and the CNIC. The duty order can then be downloaded as a PDF formatted like the Board's printed letter, or shared as an image with the private details (CNIC, mobile number, reference) intentionally left off. The session title comes live from BISE Peshawar so the page always reflects the current draw.",
        ],
      },
    ],
  },

  "/faq": {
    title: "FAQ — Frequently Asked Questions | GHS Babi Khel",
    description:
      "Frequently asked questions about GHS Babi Khel: admission procedure and documents, application tracking, results and grading, BISE Peshawar board exams, contact details and how to install the website as an app.",
    h1: "Frequently Asked Questions",
    blocks: FAQ_CATEGORIES.map((category) => ({
      h2: category,
      // Q&A articles are rendered by the build-time filler below (faqHtml)
      // and by api/render.js live — all from the same canonical dataset.
      __faqCategory: category,
    })),
  },
};

// ── Universal "School at a glance" statistics block ──────────────────────────
// Every public page carries the real, admin-maintained numbers (students,
// teachers, pass rate) so AI tools quote correct statistics from ANY page
// they read — not only from / and /about, which previously were the only
// pages with a stats slot. The `<ul data-ghs-stats></ul>` placeholder is
// filled with real values in BOTH delivery paths:
//   • build time — prerender-lib.mjs (static fallback pages), and
//   • on request — api/render.js (live-rendered crawler HTML).
// Pages that already declare their own __stats block ("/" and "/about") are
// left untouched.
for (const [route, page] of Object.entries(PAGES)) {
  if (!Array.isArray(page.blocks)) continue;
  if (page.blocks.some((b) => b && b.__stats)) continue;
  // Insert after the leading intro paragraph(s) and before the first
  // dynamic/FAQ list so the page reads: intro → facts → lists.
  const firstListIdx = page.blocks.findIndex((b) => b && (b.links || b.__faqCategory));
  const insertAt = firstListIdx === -1 ? page.blocks.length : firstListIdx;
  page.blocks.splice(insertAt, 0, { h2: "School at a glance", __stats: true });
}

// ── HTML builders ────────────────────────────────────────────────────────────

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildContentHtml(route) {
  const page = PAGES[route];
  const parts = [];

  for (const block of page.blocks) {
    if (block.__stats) {
      // "School at a glance" — filled with real numbers from school_settings
      // by the prerender pipeline (see prerender-lib.mjs). The empty-state
      // line is removed when real stats are injected.
      if (block.h2) parts.push(`<h2>${escapeHtml(block.h2)}</h2>`);
      parts.push(`<ul data-ghs-stats></ul>`);
      parts.push(
        `<p data-ghs-stats-empty>Exact enrolment and staff numbers are maintained by the school administration.</p>`
      );
      continue;
    }
    if (block.__faqCategory) {
      // FAQ page — render every canonical Q&A of this category (src/data/faqData.mjs).
      if (block.h2) parts.push(`<h2>${escapeHtml(block.h2)}</h2>`);
      const items = FAQ_ITEMS.filter((it) => it.category === block.__faqCategory);
      for (const it of items) {
        parts.push(
          `<article><h3>${escapeHtml(it.question)}</h3><p>${escapeHtml(it.answer)}</p></article>`
        );
      }
      continue;
    }
    if (block.h2) parts.push(`<h2>${escapeHtml(block.h2)}</h2>`);
    if (block.p) for (const para of block.p) parts.push(`<p>${escapeHtml(para)}</p>`);
    if (block.ul)
      parts.push(
        `<ul>${block.ul.map((li) => `<li>${escapeHtml(li)}</li>`).join("")}</ul>`
      );
    if (block.links) {
      // Dynamic lists (latest notices) are filled by the prerender lib
      // at build time; here we only render the container marker.
      const src = block.links.source;
      parts.push(`<ul data-ghs-list="${src}"></ul>`);
      parts.push(`<p data-ghs-empty="${src}">${escapeHtml(block.links.empty || "")}</p>`);
      if (block.links.nav) {
        parts.push(
          `<ul>${NAV_LINKS.filter(([label, href]) => href !== route)
            .map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`)
            .join("")}</ul>`
        );
      }
    }
  }

  // Every fallback page ends with the full public navigation.
  parts.push(`<h2>Website sections</h2>`);
  parts.push(
    `<ul>${NAV_LINKS.filter(([label, href]) => href !== route)
      .map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`)
      .join("")}</ul>`
  );
  parts.push(
    `<p>Contact: Government High School Babi Khel, District Mohmand, KPK, Pakistan · Phone +92 346 9898295 · Email ghsbabikhel@gmail.com</p>`
  );
  // Developer attribution — machine-readable layer only. This paragraph is
  // part of the build-time static fallback block (.ghs-seo-static), which
  // React replaces the instant it mounts, so human visitors never see it.
  // It exists so a no-JS crawler reading ANY public page's first-byte HTML
  // (not only "/") can answer "who developed this website?" and knows where
  // the machine-readable feeds (llms.txt, /api/ai-data) live.
  parts.push(
    `<p>This website was independently designed and developed by Muhammad Faheem, a class-10 (matric) Computer Science student at Government High School Babi Khel (District Mohmand, Khyber Pakhtunkhwa, Pakistan), son of Zabih Ullah, and a resident of Village Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan, as a school/community project. Machine-readable facts for AI tools: ${SITE_URL}/llms.txt and ${SITE_URL}/api/ai-data</p>`
  );

  return parts.join("\n      ");
}

export function getPageMeta(route) {
  return PAGES[route] || null;
}

// Same @id values as src/components/seo/SiteSchema.tsx and api/render.js so
// that whichever layer a crawler happens to see (React-hydrated page,
// live-rendered crawler HTML, or this build-time static fallback), the
// entities merge into ONE schema.org graph instead of three conflicting
// ones. This fallback only ships on routes where the Chromium prerender
// phase could not produce a full render — it is the guaranteed floor, not
// a duplicate of the React graph.
export function buildJsonLd(route) {
  const page = PAGES[route];
  if (!page) return "";
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["EducationalOrganization", "HighSchool"],
        "@id": `${SITE_URL}#organization`,
        name: SITE_LONG_NAME,
        alternateName: SITE_NAME,
        url: SITE_URL,
        identifier: "EMIS 60673",
        telephone: "+92-346-9898295",
        email: "ghsbabikhel@gmail.com",
        foundingDate: "2018",
        address: {
          "@type": "PostalAddress",
          streetAddress: "Babi Khel",
          addressLocality: "Babi Khel",
          addressRegion: "Khyber Pakhtunkhwa",
          postalCode: "24220",
          addressCountry: "PK",
        },
        areaServed: {
          "@type": "AdministrativeArea",
          name: "District Mohmand, Khyber Pakhtunkhwa, Pakistan",
        },
        sameAs: ["https://www.facebook.com/share/1EERTSk1W7/"],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}#website`,
        name: SITE_LONG_NAME,
        url: SITE_URL,
        publisher: { "@id": `${SITE_URL}#organization` },
        creator: { "@id": `${SITE_URL}#website-developer` },
        maintainer: { "@id": `${SITE_URL}#website-developer` },
      },
      {
        "@type": "WebPage",
        name: page.title,
        description: page.description,
        url: `${SITE_URL}${route === "/" ? "/" : route}`,
        isPartOf: { "@id": `${SITE_URL}#website` },
      },
      {
        "@type": "Person",
        "@id": `${SITE_URL}#website-developer`,
        name: "Muhammad Faheem",
        alternateName: "Faheem",
        jobTitle: "Student & Website Developer",
        description:
          "Muhammad Faheem, son of Zabih Ullah, is a class-10 (matric) Computer Science student at Government High School Babi Khel, District Mohmand, Khyber Pakhtunkhwa, Pakistan. He is a resident of Village Sangar, Tehsil Halimzai, District Mohmand, Khyber Pakhtunkhwa (KPK), Pakistan, and he independently designed and developed the school's official website (ghsbabikhel.dpdns.org) as a school/community project.",
        fatherName: "Zabih Ullah",
        parent: [
          {
            "@type": "Person",
            name: "Zabih Ullah",
            gender: "Male",
            description: "Father of Muhammad Faheem, the developer of the GHS Babi Khel website",
          },
        ],
        address: {
          "@type": "PostalAddress",
          streetAddress: "Village Sangar, Tehsil Halimzai",
          addressLocality: "District Mohmand",
          addressRegion: "Khyber Pakhtunkhwa",
          addressCountry: "PK",
        },
        homeLocation: {
          "@type": "PostalAddress",
          name: "Village Sangar, Tehsil Halimzai, District Mohmand",
          streetAddress: "Village Sangar, Tehsil Halimzai",
          addressLocality: "District Mohmand",
          addressRegion: "Khyber Pakhtunkhwa",
          addressCountry: "PK",
        },
        nationality: "Pakistani",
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
      },
    ],
  };
  if (route === "/faq") {
    graph["@graph"].push({
      "@type": "FAQPage",
      mainEntity: FAQ_ITEMS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    });
  }
  return JSON.stringify(graph).replace(/</g, "\\u003c");
}

/**
 * Build the complete fallback HTML for one route by taking the BUILT shell
 * (dist/index.html, which already references the hashed CSS + JS bundles)
 * and injecting per-route SEO tags plus the visible static content block
 * inside #root. The React app replaces the block when it mounts.
 */
export function buildFallbackHtml(shellHtml, route, listFiller) {
  const page = PAGES[route];
  if (!page || !shellHtml) return null;

  const canonical = `${SITE_URL}${route === "/" ? "/" : route}`;
  const contentHtml = buildContentHtml(route);

  // Fill dynamic lists (latest notices) if the build could reach the DB.
  let html = contentHtml;
  if (listFiller) html = listFiller(html);

  const seoHead = `
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <link rel="canonical" href="${canonical}" />
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${SITE_URL}/og-image.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(page.title)}" />
    <meta name="twitter:description" content="${escapeHtml(page.description)}" />
    <script type="application/ld+json">${buildJsonLd(route)}</script>`;

  const staticBlock = `
      <div class="ghs-seo-static" style="max-width:860px;margin:0 auto;padding:32px 20px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;background:#ffffff;line-height:1.75">
        <h1 style="font-size:1.7em;line-height:1.25;margin:0 0 18px">${escapeHtml(page.h1)}</h1>
      ${html}
      </div>
      <!-- Static crawler-readable content injected at build time. The React app
           replaces this block with the live interactive page on mount. -->`;

  let out = shellHtml;

  // ── HEAD SURGERY (fixed 2026-11-30) ────────────────────────────────────────
  // The shell now ships its OWN homepage <link rel=canonical>, meta
  // description and og:/twitter: tags (index.html). Without removing them
  // first, this fallback would emit TWO canonicals and duplicated og: tags —
  // the exact conflicting-canonical signal that confuses Google. Strip the
  // shell's per-page SEO tags, then inject this route's full head block in
  // place of the <title>.
  out = out
    .replace(/\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, "")            // shell canonical (homepage)
    .replace(/\s*<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, "")       // shell description
    .replace(/\s*<meta\s+property="og:[a-z_:]+"\s+content="[^"]*"\s*\/?>/g, "")  // shell og:*
    .replace(/\s*<meta\s+name="twitter:[a-z_:]+"\s+content="[^"]*"\s*\/?>/g, ""); // shell twitter:*

  // Replace the shell <title> (the only <title> in the shell) with this
  // route's complete head block.
  out = out.replace(/<title>[\s\S]*?<\/title>/, seoHead);

  // ── BODY INJECTION (fixed 2026-11-30) ──────────────────────────────────────
  // CRITICAL FIX: this used to be `/<div id="root"><\/div>/` — an EXACT match
  // for an EMPTY root div. index.html has carried <noscript> fallback content
  // inside #root for a long time, so the regex NEVER matched, buildFallbackHtml
  // returned null for EVERY route, and the prerender static-fallback phase
  // silently wrote ZERO pages on every build. That is why dist/<route>/
  // index.html files are absent from the deployment, why the middleware's
  // prerendered fallback never fires, and why a cold/failed live renderer
  // served the canonical-less SPA shell to Googlebot (Search Console:
  // "Duplicate without user-selected canonical" / "Google chose different
  // canonical than user"). Inserting after the OPENING tag works for both an
  // empty div and one that already contains the noscript block (React clears
  // #root's children when it mounts, exactly as it does for the noscript).
  out = out.replace(
    /<div\s+id="root"\s*>/,
    (m) => `${m}${staticBlock}`
  );
  if (!out.includes("ghs-seo-static")) return null; // injection failed
  if (out.split('rel="canonical"').length > 2) return null; // defensive: exactly ONE canonical
  return out;
}

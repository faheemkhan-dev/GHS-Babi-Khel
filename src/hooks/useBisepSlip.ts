// src/hooks/useBisepSlip.ts — BISE Peshawar HSSC Roll No. Slips
// Talks to /api/bisep-proxy?slip=search / ?slip=get (same serverless function
// the BISE results search uses — no new endpoint, no extra Vercel function).
//
// The board's portal (https://portal.bisep.edu.pk/rno_online_hssc/) finds a
// slip either by the PREVIOUS (1st-year / old) roll number or by the complete
// Name + Father Name. The search returns matching rows; opening one row
// fetches the full parsed slip (student info, centre, papers, practicals).
//
// Found slips are final for their exam, so — exactly like the BISE results
// cache on /results — every found slip is cached on the device for 24 h:
// re-opening a slip, or a friend opening the same roll, costs ZERO board
// requests. Guarded parse/serialize throughout so a broken localStorage can
// never break the search.
import { useMutation, useQuery } from "@tanstack/react-query";

export interface BisepSlipRow {
  roll_no: string;
  reg_no: string;
  name: string;
  father_name: string;
  seckey: string;
  exam_code: string;
}

export interface BisepSlipPaper {
  date: string;   // YYYY-MM-DD
  day: string;
  paper: string;
  cls: string;
  from: string;   // "09:00 AM"
  to: string;
}

export interface BisepSlipPractical {
  date: string;
  day: string;
  paper: string;
  examiner: string;
  shift: string;
}

export interface BisepSlip {
  exam_title: string;
  candidate_type: string;
  roll_no: string;
  reg_no: string;
  name: string;
  father_name: string;
  gender: string;
  appear_status: string;
  group: string;
  address: string;
  center: string;
  papers: BisepSlipPaper[];
  practicals: BisepSlipPractical[];
  lab: string;
  practical_note: string;
  instructions: string[];
  print_datetime: string;
}

export interface BisepSlipSearchResponse {
  ok: boolean;
  found: boolean;
  count: number;
  rows?: BisepSlipRow[];
  error?: string;
  message?: string;
  fallback_url?: string;
}

export interface BisepSlipGetResponse {
  ok: boolean;
  found: boolean;
  slip?: BisepSlip;
  error?: string;
  message?: string;
  retry?: boolean;
  fallback_url?: string;
}

/** The portal itself — offered by the UI whenever the board blocks us. */
export const BISEP_SLIP_PORTAL_URL = "https://portal.bisep.edu.pk/rno_online_hssc/index.php";

// ── On-device slip cache (mirrors the BISE result cache on /results) ─────────
const SLIP_CACHE_PREFIX = "ghs-bisep-slip-v1:";
const SLIP_CACHE_TTL = 24 * 60 * 60 * 1000; // slips are final for their exam

const slipCacheKey = (roll: string) => `${SLIP_CACHE_PREFIX}${roll}`;

function slipCacheGet(roll: string): BisepSlip | null {
  try {
    const raw = localStorage.getItem(slipCacheKey(roll));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { t?: number; s?: BisepSlip } | null;
    if (!parsed || typeof parsed !== "object" || !parsed.s || typeof parsed.t !== "number") {
      localStorage.removeItem(slipCacheKey(roll));
      return null;
    }
    if (Date.now() - parsed.t > SLIP_CACHE_TTL) {
      localStorage.removeItem(slipCacheKey(roll));
      return null;
    }
    const s = parsed.s;
    if (!s.roll_no || !Array.isArray(s.papers)) {
      localStorage.removeItem(slipCacheKey(roll));
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

function slipCacheSet(slip: BisepSlip): void {
  try {
    localStorage.setItem(slipCacheKey(slip.roll_no), JSON.stringify({ t: Date.now(), s: slip }));
  } catch {
    // Quota / private mode — cache is best-effort only, never fatal.
  }
}

// ── Fetchers (defensive parse — a malformed proxy answer never throws) ──────

async function getJson<T>(qs: string, timeoutMs = 15000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`/api/bisep-proxy?${qs}`, { signal: ctl.signal });
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

const safeRow = (r: unknown): BisepSlipRow | null => {
  if (!r || typeof r !== "object") return null;
  const x = r as Record<string, unknown>;
  if (typeof x.roll_no !== "string" || !/^\d{3,10}$/.test(x.roll_no)) return null;
  return {
    roll_no: x.roll_no,
    reg_no: typeof x.reg_no === "string" ? x.reg_no : "",
    name: typeof x.name === "string" ? x.name : "",
    father_name: typeof x.father_name === "string" ? x.father_name : "",
    seckey: typeof x.seckey === "string" ? x.seckey : "",
    exam_code: typeof x.exam_code === "string" ? x.exam_code : "",
  };
};

const safeSlip = (s: unknown): BisepSlip | null => {
  if (!s || typeof s !== "object") return null;
  const x = s as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const papers = Array.isArray(x.papers)
    ? x.papers
        .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
        .map((p) => ({
          date: str(p.date), day: str(p.day), paper: str(p.paper),
          cls: str(p.cls), from: str(p.from), to: str(p.to),
        }))
        .filter((p) => p.paper)
    : [];
  const practicals = Array.isArray(x.practicals)
    ? x.practicals
        .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
        .map((p) => ({
          date: str(p.date), day: str(p.day), paper: str(p.paper),
          examiner: str(p.examiner), shift: str(p.shift),
        }))
        .filter((p) => p.paper)
    : [];
  const roll_no = str(x.roll_no);
  if (!roll_no || (papers.length === 0 && practicals.length === 0 && !str(x.name))) return null;
  return {
    exam_title: str(x.exam_title),
    candidate_type: str(x.candidate_type),
    roll_no,
    reg_no: str(x.reg_no),
    name: str(x.name),
    father_name: str(x.father_name),
    gender: str(x.gender),
    appear_status: str(x.appear_status),
    group: str(x.group),
    address: str(x.address),
    center: str(x.center),
    papers,
    practicals,
    lab: str(x.lab),
    practical_note: str(x.practical_note),
    instructions: Array.isArray(x.instructions)
      ? x.instructions.filter((i): i is string => typeof i === "string").slice(0, 6)
      : [],
    print_datetime: str(x.print_datetime),
  };
};

export type BisepSlipSearchOutcome =
  | { status: "rows"; rows: BisepSlipRow[]; cached?: boolean }
  | { status: "not-found"; message: string }
  | { status: "error"; message: string; fallbackUrl?: string };

/** Search the board's slip portal by previous roll no OR name + father name. */
export async function searchBisepSlips(
  p: { pr?: string; name?: string; fname?: string },
): Promise<BisepSlipSearchOutcome> {
  const qs = new URLSearchParams();
  if (p.pr) qs.set("pr", p.pr);
  else {
    if (p.name) qs.set("name", p.name);
    if (p.fname) qs.set("fname", p.fname);
  }
  if (!qs.toString()) {
    return { status: "error", message: "Type your previous roll number, or your complete name and father name." };
  }
  try {
    const data = await getJson<BisepSlipSearchResponse>(`slip=search&${qs.toString()}`);
    if (data && data.ok === true) {
      const rows = (data.rows ?? []).map(safeRow).filter((r): r is BisepSlipRow => r !== null);
      if (rows.length === 0) {
        return {
          status: "not-found",
          message: "No roll number slip found on BISE Peshawar for this search. Check the spelling — type your COMPLETE name and COMPLETE father name.",
        };
      }
      return { status: "rows", rows };
    }
    const message = data?.error || data?.message || "BISE Peshawar's portal did not answer. Please try again.";
    return {
      status: /no roll number slip found/i.test(message) ? "not-found" : "error",
      message,
      fallbackUrl: data?.fallback_url || BISEP_SLIP_PORTAL_URL,
    };
  } catch {
    return { status: "error", message: "Couldn't reach BISE Peshawar right now. Please try again.", fallbackUrl: BISEP_SLIP_PORTAL_URL };
  }
}


/** Download the original BISE PrintRollNo.php HTML document. This deliberately
 * does not call jsPDF: the board's own document is the downloaded artifact. */
export async function downloadBisepSlipPdf(row: BisepSlipRow): Promise<void> {
  const qs = new URLSearchParams({
    slip: "download", id: row.roll_no, key: row.seckey, code: row.exam_code,
  });
  const r = await fetch(`/api/bisep-proxy?${qs.toString()}`, { credentials: "same-origin" });
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !type.toLowerCase().includes("text/html")) {
    let message = "The original BISE slip could not be downloaded.";
    try { const data = await r.json(); message = data?.message || data?.error || message; } catch { /* keep default */ }
    throw new Error(message);
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `BISE-RollNoSlip-${row.roll_no}.html`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type BisepSlipGetOutcome =
  | { status: "found"; slip: BisepSlip; cached?: boolean }
  | { status: "error"; message: string; fallbackUrl?: string };

/** Fetch + parse one student's slip (device cache first, then the proxy). */
export async function fetchBisepSlip(row: BisepSlipRow): Promise<BisepSlipGetOutcome> {
  const hit = slipCacheGet(row.roll_no);
  if (hit) return { status: "found", slip: hit, cached: true };

  const qs = new URLSearchParams({
    slip: "get",
    id: row.roll_no,
    key: row.seckey,
    code: row.exam_code,
  });
  try {
    const data = await getJson<BisepSlipGetResponse>(qs.toString());
    if (data && data.found === true && data.slip) {
      const slip = safeSlip(data.slip);
      if (slip) {
        slipCacheSet(slip);
        return { status: "found", slip };
      }
    }
    const message = data?.error || data?.message || "Could not read this slip from BISE Peshawar. Please try again.";
    return { status: "error", message, fallbackUrl: data?.fallback_url || BISEP_SLIP_PORTAL_URL };
  } catch {
    return { status: "error", message: "Couldn't reach BISE Peshawar right now. Please try again.", fallbackUrl: BISEP_SLIP_PORTAL_URL };
  }
}

/** Search mutation — one gentle retry when the board is momentarily busy. */
export function useBisepSlipSearch() {
  return useMutation({
    mutationFn: async (p: { pr?: string; name?: string; fname?: string }) => {
      let outcome = await searchBisepSlips(p);
      if (outcome.status === "error" && /try again|not reachable|did not answer/i.test(outcome.message)) {
        await new Promise((r) => setTimeout(r, 900));
        outcome = await searchBisepSlips(p);
      }
      return outcome;
    },
  });
}

/** Slip fetch for the currently open row. */
export function useBisepSlip(row: BisepSlipRow | null) {
  return useQuery<BisepSlipGetOutcome>({
    queryKey: ["bisep-slip", row?.roll_no],
    enabled: !!row,
    staleTime: 24 * 60 * 60 * 1000, // a found slip is final
    retry: 1,
    queryFn: () => fetchBisepSlip(row!),
  });
}

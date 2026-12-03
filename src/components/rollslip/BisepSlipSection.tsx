/**
 * BisepSlipSection.tsx — BISE Peshawar HSSC Roll No. Slips (/roll-no-slip)
 * ─────────────────────────────────────────────────────────────────────────────
 * The Roll No. Slip page's BISE Peshawar fallback. The school's own slips
 * stay exactly as they are; this section serves the students who are now in
 * Intermediate (HSSC) at colleges under BISE Peshawar:
 *
 *   • variant="primary"   → shown when the school has NO slips published /
 *     scheduled — the BISE finder becomes the page's main content.
 *   • variant="secondary"  → shown UNDER the school slips when they exist, as
 *     a compact panel that expands into the same finder on demand (nothing
 *     extra loads or renders until a student actually opens it).
 *
 * Search flow (exactly the board's own portal, https://portal.bisep.edu.pk/
 * rno_online_hssc/): either the PREVIOUS (1st-year / old) roll number, or the
 * complete Name + Father Name. Matching rows open the student's own slip —
 * student particulars, exam centre, the paper-by-paper schedule and the
 * practicals — parsed live from the board via /api/bisep-proxy (the SAME
 * serverless function the BISE results search uses; no new endpoint).
 *
 * Styling mirrors the /results page: the premium search card (gold gradient
 * frame, tabbed mode switcher, gold "Search" button with the hard shadow)
 * and the school-slip document frame, so the fallback feels native to the
 * page. Download produces a board-style PDF, Share sends the on-screen slip
 * as an image (the same DOM-capture the results page uses), and the Calendar
 * button builds a real .ics of the paper schedule + practicals with
 * reminders — the identical Add-to-Calendar sheet the school slips use.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import {
  Search, Download, Share2, Loader2, ArrowLeft, AlertCircle,
  ChevronRight, ExternalLink, Hash, User, Landmark,
  CalendarPlus, Building2, X, RotateCcw,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  useBisepSlipSearch, useBisepSlip, downloadBisepSlipPdf,
  type BisepSlip, type BisepSlipRow,
} from "@/hooks/useBisepSlip";
import type { ExamScheduleEntry } from "@/hooks/useNewFeatures";
import { captureNodeAsPngFile, sharePngFile, toastShareOutcome } from "@/utils/shareResultCard";

const AddToCalendarSheet = lazy(() => import("@/components/rollslip/AddToCalendarSheet"));

/* ── Helpers ───────────────────────────────────────────────────────────────── */

/** "HSSC ( PART-II-ANNUAL-II ) Exam-2026" → "12th" / "11th" (else "HSSC"). */
function bisepClassLabel(slip: BisepSlip): string {
  const t = slip.exam_title || "";
  if (/PART\s*-?\s*II/i.test(t)) return "12th";
  if (/PART\s*-?\s*I\b/i.test(t)) return "11th";
  return "HSSC";
}

/** dd date guard — never let a malformed board date crash date-fns. */
const safeDate = (v?: string | null): Date | null => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = parseISO(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The slip's papers + practicals as exam-schedule rows — the SAME shape the
 *  school date sheet uses, so the shared Add-to-Calendar sheet just works.
 *  Practical times come from the board's stated hours (Morning 9–12 /
 *  Evening 2–5); a paper without a time stays an all-day event. */
function slipToCalendarEntries(slip: BisepSlip): ExamScheduleEntry[] {
  const cls = bisepClassLabel(slip);
  const year = Number((/\b(20\d{2})\b/.exec(slip.exam_title || "") || [])[1]) || new Date().getFullYear();
  const base = {
    class: cls, exam_type: slip.exam_title, year,
    paper_code: null as string | null, notes: null as string | null,
    is_published: true, created_at: "",
  };
  const papers: ExamScheduleEntry[] = slip.papers.map((p, i) => ({
    ...base,
    id: `bisep-${slip.roll_no}-p${i}`,
    subject: p.paper,
    paper_name: p.paper,
    exam_date: p.date,
    start_time: p.from || null,
    end_time: p.to || null,
    hall: slip.center || null,
  }));
  const practicals: ExamScheduleEntry[] = slip.practicals.map((p, i) => {
    const evening = /evening/i.test(p.shift);
    const morning = /morning/i.test(p.shift);
    return {
      ...base,
      id: `bisep-${slip.roll_no}-r${i}`,
      subject: `${p.paper} (Practical${p.shift ? ` · ${p.shift}` : ""})`,
      paper_name: p.paper,
      exam_date: p.date,
      start_time: evening ? "02:00 PM" : morning ? "09:00 AM" : null,
      end_time: evening ? "05:00 PM" : morning ? "12:00 PM" : null,
      hall: slip.lab || slip.center || null,
    };
  });
  return [...papers, ...practicals];
}

/** Shared slip image: fixed layout width (full table fits) x pixel ratio = 1800px wide HD PNG. */
const SHARE_CARD_WIDTH = 600;
const SHARE_PIXEL_RATIO = 3;

const ghostBtn =
  "mx-auto mt-4 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-4 text-xs font-semibold text-muted-foreground touch-manipulation transition-colors active:bg-muted hover:text-primary";

/* ── Section heading — same centered gold-divider style as the results page ── */
function BisepSectionHeading() {
  return (
    <div className="text-center mb-4 sm:mb-8">
      <h2 className="font-heading font-bold leading-[1.2] tracking-tight text-foreground text-[1.6rem] sm:text-4xl">
        <span className="block">BISE Peshawar Roll No. Slips</span>
      </h2>
      <div className="mt-4 flex items-center justify-center gap-2">
        <span className="h-px w-10 bg-gradient-to-r from-transparent to-gold/70" />
        <span className="w-1.5 h-1.5 rotate-45 bg-gold" />
        <span className="h-px w-10 bg-gradient-to-l from-transparent to-gold/70" />
      </div>
    </div>
  );
}

/* ── One matching row (same list-row style as the school finder) ───────────── */
function BisepMatchRow({ r, onOpen }: { r: BisepSlipRow; onOpen: (r: BisepSlipRow) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(r)}
      className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-left touch-manipulation transition-colors active:bg-muted/60 hover:border-gold/60"
    >
      <span className="flex h-11 w-[52px] shrink-0 flex-col items-center justify-center rounded-lg border border-gold/50 bg-gold/5 leading-none">
        <span className="text-[8px] font-bold uppercase tracking-wider text-muted-foreground">Roll</span>
        <span className="mt-0.5 font-mono text-[13px] font-bold text-foreground">{r.roll_no}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13px] font-semibold leading-snug text-foreground">{r.name || "Candidate"}</span>
        <span className="mt-0.5 block break-words text-[11px] leading-snug text-muted-foreground">
          {r.father_name ? `S/D-o ${r.father_name}` : "—"}{r.reg_no ? ` · Reg ${r.reg_no}` : ""}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

/* ═══ THE SLIP DOCUMENT — board replica inside the gold frame ═══════════════ */
function BisepSlipCard({ slip, cardRef }: { slip: BisepSlip; cardRef: React.RefObject<HTMLDivElement | null> }) {
  const cls = bisepClassLabel(slip);
  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-gold/40 bg-gradient-to-br from-gold/10 via-card to-gold/5 shadow-elevated">
      <div className="orb orb-gold w-44 h-44 -top-16 -right-12 opacity-40 pointer-events-none" />
      <div ref={cardRef} className="relative m-2.5 rounded-2xl border border-[#c9c9c9] bg-white text-[#1e1e1e] shadow-inner overflow-hidden">
        {/* header — the board's own wording */}
        <div className="border-b-2 border-[#5a5a5a] bg-[#f6f6f6] px-4 pt-4 pb-2.5 text-center">
          <p className="text-[13.5px] leading-tight font-black tracking-wide text-[#1e1e1e]">
            BOARD OF INTERMEDIATE &amp; SECONDARY EDUCATION PESHAWAR
          </p>
          <p className="mt-0.5 text-[10.5px] font-bold text-[#464646]">{slip.exam_title || "HSSC Examination"}</p>
          <p className="mt-0.5 text-[8px] tracking-[0.18em] text-[#787878]">
            ROLL NUMBER SLIP{slip.candidate_type ? ` · ${slip.candidate_type.toUpperCase()}` : ""}
          </p>
        </div>

        {/* student particulars — two columns, roll no highlighted */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-[7px] px-4 py-3">
          {[
            { label: "Name:", value: slip.name || "—", wide: true },
            { label: "Father Name:", value: slip.father_name || "—", wide: true },
            { label: "Roll No:", value: slip.roll_no, roll: true },
            { label: "Reg No:", value: slip.reg_no || "—" },
            { label: "Class:", value: cls },
            { label: "Group:", value: slip.group || "—" },
            { label: "Gender:", value: slip.gender || "—" },
            { label: "Status:", value: slip.appear_status || "—" },
          ].map(row => (
            <div key={row.label} className={`flex items-baseline gap-1.5 text-[11px] leading-snug ${row.wide ? "col-span-2" : ""}`}>
              <span className="w-[68px] shrink-0 text-[#6e6e6e]">{row.label}</span>
              <span className={`min-w-0 break-words font-bold ${row.roll ? "font-mono text-[13px] text-[#1e1e1e]" : "text-[#1e1e1e]"}`}>{row.value}</span>
            </div>
          ))}
        </div>

        {/* exam centre */}
        {slip.center && (
          <div className="mx-4 mb-3 flex items-center gap-2 rounded-lg border border-[#b4b4b4] bg-[#f2f7f2] px-2.5 py-2">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-[#2f7d5f]" />
            <div className="min-w-0 text-[10.5px] leading-snug">
              <span className="font-bold text-[#6e6e6e]">Center: </span>
              <span className="break-words font-bold text-[#1e1e1e]">{slip.center}</span>
            </div>
          </div>
        )}

        {/* papers — the student's real schedule */}
        {slip.papers.length > 0 ? (
          <div className="overflow-x-auto px-4">
            <table className="w-full border-collapse text-[9.5px]">
              <thead>
                <tr className="bg-[#ebebeb] text-[#282828]">
                  {["Paper Date", "Day", "Paper", "Class", "From", "To"].map(h => (
                    <th key={h} className="border border-[#b4b4b4] px-1.5 py-1 font-bold text-center whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slip.papers.map((p, i) => {
                  const d = safeDate(p.date);
                  return (
                    <tr key={`${p.paper}-${i}`} className={i % 2 === 1 ? "bg-[#fafafa]" : "bg-white"}>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{d ? format(d, "dd-MM-yyyy") : p.date}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{d ? format(d, "EEEE") : p.day}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center">{p.paper}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{p.cls || "—"}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{p.from || "—"}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{p.to || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-4 py-3 text-center text-[10px] italic text-[#969696]">Paper schedule not published on the slip.</p>
        )}

        {/* practicals */}
        {slip.practicals.length > 0 && (
          <div className="mt-3 overflow-x-auto px-4">
            <p className="mb-1 text-[9.5px] font-bold text-[#464646]">
              Practicals{slip.lab ? ` — Lab: ${slip.lab}` : ""}
            </p>
            <table className="w-full border-collapse text-[9.5px]">
              <thead>
                <tr className="bg-[#ebebeb] text-[#282828]">
                  {["Practical Date", "Day", "Practical", "Examiner", "Shift"].map(h => (
                    <th key={h} className="border border-[#b4b4b4] px-1.5 py-1 font-bold text-center whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slip.practicals.map((p, i) => {
                  const d = safeDate(p.date);
                  return (
                    <tr key={`${p.paper}-pr-${i}`} className={i % 2 === 1 ? "bg-[#fafafa]" : "bg-white"}>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{d ? format(d, "dd-MM-yyyy") : p.date}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{d ? format(d, "EEEE") : p.day}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center">{p.paper}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{p.examiner || "—"}</td>
                      <td className="border border-[#b4b4b4] px-1.5 py-[3px] text-center whitespace-nowrap">{p.shift || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {slip.practical_note && (
              <p className="mt-1 text-[8.5px] leading-snug text-[#6e6e6e]">Practical: {slip.practical_note}</p>
            )}
          </div>
        )}

        {/* instructions — the board's numbered rules */}
        {slip.instructions.length > 0 && (
          <div className="mt-3 border-t border-[#969696] px-4 pt-1.5">
            <p className="text-[9.5px] font-bold text-[#464646]">Instructions:</p>
            <div className="mt-1 space-y-[3px]">
              {slip.instructions.map((line, i) => (
                <p key={i} className="text-[9px] leading-snug text-[#6e6e6e]">{i + 1}. {line}</p>
              ))}
            </div>
          </div>
        )}

        {/* signature + print timestamp — anchored like the print */}
        <div className="mt-4 flex items-end justify-between gap-3 px-4 pb-3.5">
          <p className="max-w-[55%] text-[7.5px] leading-snug text-[#a5a5a5]">
            WEB GENERATED{slip.print_datetime ? ` · ${slip.print_datetime}` : ""}
          </p>
          <div className="w-40 text-center">
            <div className="border-t border-[#787878]" />
            <p className="mt-1 text-[9px] font-bold text-[#3c3c3c]">Deputy Controller of Exams</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ═══ THE SLIP VIEW — document + actions ═══════════════════════════════════ */
function BisepSlipView({ row }: { row: BisepSlipRow }) {
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [showCal, setShowCal] = useState(false);
  const slipCardRef = useRef<HTMLDivElement | null>(null);
  // Hidden fixed-width copy of the slip used ONLY for the shared image, so the
  // picture is always the full, uncropped slip (the on-screen table scrolls
  // sideways on phones and would be cut off) at high resolution.
  const captureCardRef = useRef<HTMLDivElement | null>(null);

  // The parsed slip — device cache first (24 h), then the board via the proxy.
  const slipQuery = useBisepSlip(row);

  // Pre-capture the slip image while the student reads it, so Share can call
  // navigator.share() immediately inside the tap. Capturing only AFTER the tap
  // takes longer than the browser's tap window, which made Share fall back to
  // a plain download.
  const preparedRef = useRef<File | null>(null);
  const slipFound = slipQuery.data?.status === "found";
  const slipRollNo = slipQuery.data?.status === "found" ? slipQuery.data.slip.roll_no : "";
  const slipNameForFile = slipQuery.data?.status === "found" ? (slipQuery.data.slip.name || "student") : "student";
  useEffect(() => {
    preparedRef.current = null;
    if (!slipFound) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const node = captureCardRef.current;
      if (!node) return;
      const file = await captureNodeAsPngFile(
        node,
        `BISE-RollNoSlip-${slipRollNo}-${slipNameForFile.replace(/\s+/g, "_")}.png`,
        { brandLabel: "Official Roll No. Slip", keepTheme: true, pixelRatio: SHARE_PIXEL_RATIO },
      );
      if (!cancelled) preparedRef.current = file;
    }, 700);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [slipFound, slipRollNo, slipNameForFile]);

  if (slipQuery.isLoading) {
    return (
      <div className="rs-fade-up mx-auto max-w-xl space-y-2.5">
        <div className="relative overflow-hidden rounded-3xl border-2 border-gold/40 bg-gradient-to-br from-gold/10 via-card to-gold/5 p-5 shadow-elevated">
          {/* Skeleton of the slip that is coming — header bar, then rows of
              label/value lines, same card shape as the real slip. */}
          <div className="space-y-3 py-6" role="status" aria-label="Fetching your slip from BISE Peshawar">
            <div className="sk-block mx-auto h-5 w-2/3 rounded-sm" />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="sk-block h-3.5 w-24 shrink-0 rounded-sm" />
                <div className="sk-block h-3.5 flex-1 rounded-sm" />
              </div>
            ))}
            <div className="sk-block mx-auto h-9 w-40 rounded-none" />
          </div>
        </div>
      </div>
    );
  }

  if (slipQuery.isError || !slipQuery.data || slipQuery.data.status !== "found") {
    const message =
      slipQuery.data && slipQuery.data.status === "error" ? slipQuery.data.message
        : "Could not load this slip from BISE Peshawar. Please try again.";
    const fallbackUrl = slipQuery.data?.status === "error" ? slipQuery.data.fallbackUrl : undefined;
    return (
      <div className="rs-fade-up mx-auto max-w-xl">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 text-center">
          <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-amber-500/15 text-amber-600">
            <AlertCircle className="h-5 w-5" />
          </span>
          <h3 className="font-heading text-[15px] font-bold leading-snug text-foreground">Slip could not be loaded</h3>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">{message}</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => slipQuery.refetch()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-5 text-[13px] font-semibold text-primary-foreground touch-manipulation transition-opacity active:opacity-85"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Try again
            </button>
            {fallbackUrl && (
              <a
                href={fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-gold/70 bg-gold/10 px-4 text-[13px] font-semibold text-gold-strong transition-all active:scale-[0.98] dark:text-gold"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open on BISE portal
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  const slip = slipQuery.data.slip;
  const calendarEntries = slipToCalendarEntries(slip);
  const cls = bisepClassLabel(slip);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadBisepSlipPdf(row);
      toast.success("BISE Peshawar slip downloaded!");
    } catch {
      toast.error("Could not download the original BISE slip");
    }
    setDownloading(false);
  };

  /* Share — the exact slip card the student sees, captured as an image and
     sent through the Web Share API (same DOM-capture approach as /results). */
  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const fileName = `BISE-RollNoSlip-${slip.roll_no}-${(slip.name || "student").replace(/\s+/g, "_")}.png`;
      // Use the image prepared in advance (share fires inside the tap); only
      // if it is not ready yet, capture now as a fallback.
      let file = preparedRef.current;
      if (!file && captureCardRef.current) {
        file = await captureNodeAsPngFile(captureCardRef.current, fileName, { brandLabel: "Official Roll No. Slip", keepTheme: true, pixelRatio: SHARE_PIXEL_RATIO });
        preparedRef.current = file;
      }
      const outcome = await sharePngFile(file, {
        title: `BISE Peshawar Roll No. Slip — ${slip.name || slip.roll_no}`,
        text: `${slip.name || "Student"} — ${slip.exam_title || "HSSC"} Roll No. Slip (BISE Peshawar)${slip.center ? `. Centre: ${slip.center}` : ""}. Find yours: ${window.location.origin}/roll-no-slip`,
      });
      toastShareOutcome(outcome);
    } catch {
      toast.error("Could not prepare the share — please try again");
    }
    setSharing(false);
  };

  return (
    <div className="rs-fade-up mx-auto max-w-xl">
      <BisepSlipCard slip={slip} cardRef={slipCardRef} />
      <div aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0, width: SHARE_CARD_WIDTH, pointerEvents: "none" }}>
        <BisepSlipCard slip={slip} cardRef={captureCardRef} />
      </div>

      {/* Compact board-slip actions: equal white buttons in one row. */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <button
          onClick={handleDownload}
          disabled={downloading}
          className="inline-flex h-9 min-w-0 items-center justify-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-1.5 text-[11px] font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none disabled:opacity-60"
        >
          {downloading ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">Download</span>
        </button>
        <button
          onClick={handleShare}
          disabled={sharing}
          aria-label="Share BISE Peshawar slip card"
          title="Share your slip"
          className="inline-flex h-9 min-w-0 items-center justify-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-1.5 text-[11px] font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none disabled:opacity-60"
        >
          {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
          <span>Share</span>
        </button>
        <button
          onClick={() => setShowCal(true)}
          className="inline-flex h-9 min-w-0 items-center justify-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-1.5 text-[11px] font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none"
        >
          <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Calendar</span>
        </button>
      </div>

      {showCal && (
        <Suspense fallback={null}>
          <AddToCalendarSheet
            entries={calendarEntries}
            student={{ name: slip.name || "Student", rollNo: slip.roll_no, className: cls }}
            examLabel={slip.exam_title || "HSSC Examination"}
            location={slip.center || undefined}
            onClose={() => setShowCal(false)}
          />
        </Suspense>
      )}

    </div>
  );
}

/* ═══ THE FINDER — results-page-styled search card ════════════════════════ */
function BisepSlipFinder() {
  const [mode, setMode] = useState<"pr" | "name">("name");
  const [pr, setPr] = useState("");
  const [name, setName] = useState("");
  const [fname, setFname] = useState("");
  const [rows, setRows] = useState<BisepSlipRow[] | null>(null);
  const [openRow, setOpenRow] = useState<BisepSlipRow | null>(null);
  const search = useBisepSlipSearch();

  const canSearch =
    mode === "pr"
      ? /^\d{3,6}$/.test(pr.trim())
      : name.trim().length >= 3 && fname.trim().length >= 3;

  const handleSearch = () => {
    if (!canSearch || search.isPending) return;
    setRows(null);
    setOpenRow(null);
      search.mutate(
        mode === "pr" ? { pr: pr.trim() } : { name: name.trim().toUpperCase(), fname: fname.trim().toUpperCase() },
        {
          onSuccess: (outcome) => {
            if (outcome.status === "rows") {
              setRows(outcome.rows);
              // A previous-roll-no search is unique by definition — one hit
              // goes straight to the slip (same UX as the school finder).
              // A unique board match opens and fetches immediately for both
              // search modes; no extra tap is needed.
              if (outcome.rows.length === 1) setOpenRow(outcome.rows[0]);
            } else {
              toast.error(outcome.message);
            }
          },
          onError: () => toast.error("Couldn't reach BISE Peshawar right now. Please try again."),
        },
      );
  };

  const resetFinder = () => {
    setRows(null);
    setOpenRow(null);
  };

  const inputCls =
    "block w-full h-10 rounded-lg border border-border bg-muted/40 text-foreground placeholder:text-muted-foreground/60 text-[15px] leading-none focus:outline-none focus:border-gold focus:bg-background focus:ring-2 focus:ring-gold/25 transition-all";

  return (
    <div>
      {/* ── Search card — the /results premium search card pattern ── */}
      <div className="relative mx-auto mb-6 max-w-md rounded-2xl p-px bg-gradient-to-br from-gold/60 via-border to-primary/40 shadow-card">
        <div className="relative overflow-hidden rounded-[15px] bg-card px-4 py-4 sm:px-5 sm:py-5">
          <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />

          {/* mode tabs — Previous Roll No ⇄ Name + Father Name (like the results card's mode tabs) */}
          <div className="mb-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Search slip by">
            {([["name", "Name & Father Name"], ["pr", "Previous Roll No"]] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => { setMode(m); resetFinder(); }}
                className={`h-9 min-w-0 truncate rounded-none border-[1.5px] border-foreground px-1.5 text-[12.5px] font-bold shadow-[0_2px_0_hsl(var(--foreground))] transition-all active:translate-y-[1px] active:shadow-none ${
                  mode === m ? "bg-gold text-gold-ink" : "bg-white text-[#232323] hover:bg-[#f5f5f5]"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "pr" ? (
            <div className="mb-1">
              <label htmlFor="bisep-pr" className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Hash className="h-3.5 w-3.5 text-gold-strong dark:text-gold" />
                Previous Roll No
              </label>
              <input
                id="bisep-pr"
                value={pr}
                onChange={(e) => setPr(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => { if (e.key === "Enter" && canSearch) handleSearch(); }}
                placeholder="e.g. 600735"
                inputMode="numeric"
                pattern="\d*"
                maxLength={6}
                autoComplete="off"
                className={`${inputCls} px-3.5 font-mono font-medium tracking-[0.12em]`}
              />
            </div>
          ) : (
            <div className="mb-1 space-y-3">
              <div>
                <label htmlFor="bisep-name" className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-foreground">
                  <User className="h-3.5 w-3.5 text-gold-strong dark:text-gold" />
                  Your Name
                </label>
                <input
                  id="bisep-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && canSearch) handleSearch(); }}
                  placeholder="Complete name (as on the board record)"
                  autoComplete="off"
                  maxLength={50}
                  className={inputCls + " px-3.5"}
                />
              </div>
              <div>
                <label htmlFor="bisep-fname" className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-foreground">
                  <User className="h-3.5 w-3.5 text-gold-strong dark:text-gold" />
                  Father Name
                </label>
                <input
                  id="bisep-fname"
                  value={fname}
                  onChange={(e) => setFname(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && canSearch) handleSearch(); }}
                  placeholder="Complete father name"
                  autoComplete="off"
                  maxLength={50}
                  className={inputCls + " px-3.5"}
                />
              </div>
            </div>
          )}

          {/* Search / Reset — the results page button pair */}
          <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
            <button
              type="button"
              onClick={resetFinder}
              className="h-9 rounded-[3px] border border-border bg-background px-4 text-[13px] font-medium text-foreground inline-flex items-center justify-center gap-1.5 hover:border-gold/60 active:scale-[0.97] transition-all"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleSearch}
              disabled={!canSearch || search.isPending}
              className="h-9 min-w-0 rounded-none bg-gold text-gold-ink text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 border-[1.5px] border-foreground shadow-[0_3px_0_hsl(var(--foreground))] active:translate-y-[2px] active:shadow-[0_1px_0_hsl(var(--foreground))] transition-all disabled:opacity-70"
            >
              {search.isPending
                ? <><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /><span className="truncate">Searching…</span></>
                : <><Search className="h-3.5 w-3.5" />Search Slip</>}
            </button>
          </div>
        </div>
      </div>

      {/* ── Opened slip — shown BELOW the search card, which stays on screen ── */}
      {openRow && (
        <>
          {rows && rows.length > 1 && (
            <button onClick={() => setOpenRow(null)} className={ghostBtn + " mb-3 flex"}>
              <ArrowLeft className="h-3.5 w-3.5" /> Back to matches
            </button>
          )}
          <BisepSlipView key={openRow.roll_no} row={openRow} />
        </>
      )}

      {/* ── Results ── */}
      {search.isPending && (
        <div className="mx-auto max-w-md space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-muted/60" />
          ))}
        </div>
      )}

      {!search.isPending && !openRow && rows && rows.length === 1 && (
        <div className="mx-auto max-w-md">
          <BisepMatchRow r={rows[0]} onOpen={setOpenRow} />
          <button onClick={resetFinder} className={ghostBtn + " flex"}>
            <X className="h-3.5 w-3.5" /> Search again
          </button>
        </div>
      )}

      {!search.isPending && !openRow && rows && rows.length > 1 && (
        <div className="mx-auto max-w-md space-y-2">
          <div className="flex items-start gap-2.5 rounded-xl border border-gold/40 bg-gold/5 p-3">
            <User className="mt-0.5 h-4 w-4 shrink-0 text-gold-strong" />
            <div className="min-w-0">
              <p className="break-words text-[13px] font-semibold leading-snug text-foreground">
                {rows.length} candidates match your search
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Tap your exact name to open your slip</p>
            </div>
          </div>
          {rows.slice(0, 15).map(r => (
            <BisepMatchRow key={r.roll_no} r={r} onOpen={setOpenRow} />
          ))}
          {rows.length > 15 && (
            <p className="text-center text-[11px] text-muted-foreground">Showing 15 of {rows.length} — type the complete name to narrow it down</p>
          )}
          <button onClick={resetFinder} className={ghostBtn + " flex"}>
            <X className="h-3.5 w-3.5" /> Search again
          </button>
        </div>
      )}
    </div>
  );
}

/* ═══ SECTION — primary (no school slips) or secondary (below school slips) */
export default function BisepSlipSection({ variant = "primary" }: { variant?: "primary" | "secondary" }) {
  const [expanded, setExpanded] = useState(false);

  // Secondary: a compact panel that expands on demand — nothing about the
  // board loads (or renders) until a student actually opens it, so the page
  // stays exactly as fast as before for everyone looking for school slips.
  if (variant === "secondary" && !expanded) {
    return (
      <div className="mt-12">
        <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-gold/40 bg-card shadow-card">
          <div className="absolute inset-x-6 top-0 hidden h-px bg-gradient-to-r from-transparent via-gold to-transparent" aria-hidden="true" />
          <div className="flex flex-col items-center gap-4 px-5 py-6 text-center sm:flex-row sm:text-left">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-[1.5px] border-foreground bg-azure text-white shadow-[2px_2px_0_hsl(var(--foreground))]">
              <Landmark className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-heading text-[15px] font-bold leading-tight text-foreground">
                BISE Peshawar Roll No. Slips
              </h3>
            </div>
            <button
              onClick={() => setExpanded(true)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-foreground bg-gold px-4 text-[13px] font-bold text-gold-ink shadow-[0_3px_0_hsl(var(--foreground))] transition-all hover:-translate-y-0.5 hover:shadow-[0_4px_0_hsl(var(--foreground))] active:translate-y-[2px] active:shadow-[0_1px_0_hsl(var(--foreground))]"
            >
              <Search className="h-3.5 w-3.5" /> Find Slip
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={variant === "secondary" ? "mt-12" : ""}>
      {variant === "secondary" ? (
        <>
          <div className="mx-auto mb-4 flex max-w-2xl items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-azure/40 bg-azure-soft px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-azure-strong dark:text-azure">
              <Landmark className="h-3 w-3" /> BISE Peshawar Roll No. Slips
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <button
            onClick={() => setExpanded(false)}
            className="mx-auto mb-4 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to school slips
          </button>
        </>
      ) : (
        <BisepSectionHeading />
      )}
      <BisepSlipFinder />
    </div>
  );
}

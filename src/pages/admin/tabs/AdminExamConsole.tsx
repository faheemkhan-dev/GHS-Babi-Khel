/**
 * AdminExamConsole.tsx
 * Live Exam Hall Operations Console — a wall-screen dashboard for exam day.
 *
 * Features:
 *  • Plan picker — lists all generated/published plans.
 *  • Countdown to paper-start and paper-end (updates every second).
 *  • Live present / absent / late / leave tally as invigilators scan QR 
 *    codes. Uses Supabase realtime on exam_attendance for instant updates.
 *  • Auto-red-flag when absent count crosses a configurable threshold
 *    (default 20%, adjustable 5–50% via a slider).
 *  • Per-room breakdown with per-room progress bars.
 *  • One-click absentee PDF for re-exam approvals — lists every absent
 *    student grouped by room, with seat label, exam roll, class, invigilator.
 *  • Paper-times editor — set/update paper_start_at and paper_end_at from
 *    the console itself (in case they weren't set at plan-creation time).
 *  • Realtime connection indicator (green pulse = connected).
 *
 * Navigation: Admin → STUDENTS → 🖥️ Live Exam Console
 */
import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Monitor, MonitorPlay, ArrowLeft, Loader2, Clock, Users, CheckCircle2, XCircle, Palmtree,
  AlertTriangle, Download, RefreshCw, Building2, CalendarDays, BookOpen,
  ChevronDown,
} from "lucide-react";
import toast from "react-hot-toast";
// PERF (chunk size): jspdf + jspdf-autotable load ONLY when the Absentee
// PDF button is clicked — the console wall screen never pays for them.
// (The countdown ticking is isolated per-PaperCard below —
// previously ONE 1 s interval re-rendered the whole console tree.)
import { useNowTick, useBoundaryNow } from "@/hooks/useRollSlipCountdown";
import {
  useAllSeatingPlans, useSeatingPlan, useLiveAttendance,
  listPlanPaperTimes, resolveClassPaperTime,
  type SeatingPlanFull,
} from "@/hooks/useExamSeating";
import { useAllExamSchedule } from "@/hooks/useNewFeatures";
import { useExamSessions } from "@/hooks/useExamAttendance";
import { useQueryClient } from "@tanstack/react-query";

// ── Live Date Sheet helpers (bug fix — see comments near their call sites) ──
const todayLocalDateStr = (): string => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// Same loose ordinal-aware matching AdminExamSeating.tsx uses, so a session's
// exam_term ("1st Semester 2026") correctly matches Date Sheet exam_type
// values like "Annual-I" for classes 9/10.
const examTermMatchesConsole = (examType: string, term: string): boolean => {
  const termOrdinal = (s: string): number | null => {
    if (/1st|first|annual-i\b/i.test(s)) return 1;
    if (/2nd|second|annual-ii\b/i.test(s)) return 2;
    return null;
  };
  const a = (examType || "").trim().toLowerCase();
  const b = (term || "").trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b || b.includes(a) || a.includes(b)) return true;
  const oa = termOrdinal(a);
  const ob = termOrdinal(b);
  return oa !== null && oa === ob;
};

// ── Color helper ──
const colorFor = (cls: string) => {
  const m: Record<string, { bg: string; text: string }> = {
    "6":  { bg: "bg-blue-100 dark:bg-blue-900/40",       text: "text-blue-700 dark:text-blue-300" },
    "7":  { bg: "bg-emerald-100 dark:bg-emerald-900/40", text: "text-emerald-700 dark:text-emerald-300" },
    "8":  { bg: "bg-amber-100 dark:bg-amber-900/40",     text: "text-amber-700 dark:text-amber-300" },
    "9":  { bg: "bg-rose-100 dark:bg-rose-900/40",       text: "text-rose-700 dark:text-rose-300" },
    "10": { bg: "bg-violet-100 dark:bg-violet-900/40",   text: "text-violet-700 dark:text-violet-300" },
  };
  return m[cls] ?? { bg: "bg-slate-100 dark:bg-slate-900/40", text: "text-slate-700 dark:text-slate-300" };
};

// ── Types ──
interface LiveAttRow {
  id: string;
  student_id: string;
  student_name: string;
  class: string;
  class_roll_no: string;
  exam_roll_no: string;
  subject: string;
  exam_date: string;
  status: "present" | "absent" | "leave";
  scanned_at: string | null;
  seat_id: string | null;
  room_id: string | null;
  seat_label: string | null;
}

// ── Main component ──
const AdminExamConsole = () => {
  const [searchParams] = useSearchParams();
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    searchParams.get("plan") ?? null
  );

  if (selectedPlanId) {
    return <ConsoleView planId={selectedPlanId} onBack={() => setSelectedPlanId(null)} />;
  }
  return <PlansPicker onOpenPlan={setSelectedPlanId} />;
};

// ────────────────────────────────────────────────────────────────────────────
// 1. PLANS PICKER
// ────────────────────────────────────────────────────────────────────────────
const PlansPicker = ({ onOpenPlan }: { onOpenPlan: (id: string) => void }) => {
  const { data: plans = [], isLoading } = useAllSeatingPlans();

  return (
    <div className="min-w-0 space-y-4">
      <div className="relative overflow-hidden rounded-2xl border border-border/60 bg-card p-3.5 shadow-sm sm:p-4">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -left-12 -bottom-12 h-28 w-28 rounded-full bg-[hsl(43_89%_58%)]/10 blur-2xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-md shadow-primary/20">
            <MonitorPlay className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-heading font-bold leading-tight tracking-tight text-foreground sm:text-xl">Live Exam Console</h2>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground sm:text-sm">Live attendance dashboard for exam day</p>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          <Building2 className="h-3.5 w-3.5" /> Select a plan to monitor
        </p>
        {isLoading ? (
          <Skeleton className="h-32 rounded-2xl" />
        ) : plans.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 px-5 py-9 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground/60"><Monitor className="h-6 w-6" /></span>
            <p className="text-sm font-semibold text-foreground">No plans available</p>
            <p className="mx-auto mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">Generate and publish a seating plan first to monitor it live.</p>
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map(p => (
              <button
                key={p.id}
                onClick={() => onOpenPlan(p.id)}
                className="group min-w-0 rounded-2xl border border-border/60 bg-card p-3.5 text-left shadow-sm transition-all hover:border-primary/40 hover:shadow-md active:scale-[0.99]"
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-foreground">{p.title}</h3>
                  <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none ${p.status === "published" ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300" : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300"}`}>
                    {p.status === "published" ? "Published" : "Generated"}
                  </span>
                </div>
                <div className="space-y-1 text-xs text-muted-foreground">
                  {p.paper_subject && <p className="flex items-start gap-1.5"><BookOpen className="mt-0.5 h-3 w-3 shrink-0" /> <span className="break-words">{p.paper_subject}</span></p>}
                  {p.exam_date && <p className="flex items-center gap-1.5"><CalendarDays className="h-3 w-3 shrink-0" /> {new Date(p.exam_date).toLocaleDateString()}</p>}
                  <p className="flex items-center gap-1.5"><Users className="h-3 w-3 shrink-0" /> {p.total_seated} students seated</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {listPlanPaperTimes(p).map((t, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 text-[10px] leading-tight">
                        <span className="font-semibold">{t.classes.map(c => `Cls ${c}`).join(", ")}</span>
                        {t.subject && <span>· {t.subject}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ────────────────────────────────────────────────────────────────────────────
// 2. CONSOLE VIEW — Date-Sheet-driven, per-paper, per-class live console
// ────────────────────────────────────────────────────────────────────────────
// How this view works (rev. 6 — full rewrite of the timing + attendance flow):
//
//  • TIMING comes ONLY from the live Exam Date Sheet (re-read every minute and
//    on every edit). Every class in the plan gets its own paper for TODAY
//    (subject + start + end). Classes sharing the same subject/time are merged
//    into one card. Each card has its OWN countdown:
//        before start → "Starts in 1h 2m 1s"
//        in progress  → "Ends in 2h 2m 4s"   (a 9–11 paper and a 9–12 paper
//                                              each show their own time left)
//        finished     → "Finished 5m ago"
//  • When every paper of today is finished (or today has no paper), the console
//    switches to the NEXT exam day found in the Date Sheet and lists that day's
//    classes + papers, each with a "Starts in …" countdown.
//  • ATTENDANCE is scoped to TODAY's local date + each class's own paper
//    subject. Only classes that actually have a paper today are counted, so
//    on a free day / right after midnight every counter is 0 automatically
//    (nothing is cached or carried over from yesterday).
//  • End times are exact (HH:MM:00) — the old code ended papers at HH:MM:59.999
//    which made every countdown run up to a minute long.

const pad2 = (n: number) => String(n).padStart(2, "0");
const dateStrOf = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** "09:00" / "09:00:00" → minutes since midnight (null when unparsable). */
const parseHM = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t).trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

/** Epoch ms of local `dateStr` at `hm` (seconds forced to :00 — exact). */
const msOnDate = (dateStr: string, hm: string): number | null => {
  const mins = parseHM(hm);
  if (mins === null) return null;
  const [y, mo, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(y, mo - 1, d, Math.floor(mins / 60), mins % 60, 0, 0).getTime();
};

const fmt12 = (hm: string | null | undefined): string => {
  const mins = parseHM(hm);
  if (mins === null) return "—";
  const h = Math.floor(mins / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad2(mins % 60)} ${h >= 12 ? "PM" : "AM"}`;
};

const fmtDay = (dateStr: string): string => {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};

const sortClasses = (a: string, b: string) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);
const classLabel = (classes: string[]) => (classes.length === 1 ? `Class ${classes[0]}` : `Classes ${classes.join(", ")}`);

const subjectsMatch = (a?: string | null, b?: string | null): boolean => {
  const x = (a || "").trim().toLowerCase();
  const y = (b || "").trim().toLowerCase();
  if (!x || !y) return true;
  return x === y || x.includes(y) || y.includes(x);
};

interface PaperGroup {
  key: string;
  classes: string[];
  subject: string | null;
  dateStr: string;
  startHM: string;
  endHM: string | null;
  startMs: number;
  endMs: number | null;
}
type Phase = "upcoming" | "live" | "done";
const phaseOf = (g: PaperGroup, now: number): Phase =>
  now < g.startMs ? "upcoming" : g.endMs !== null && now >= g.endMs ? "done" : "live";

type DateSheetRow = {
  class: string; exam_type: string; year: number; subject: string;
  exam_date: string; start_time: string | null; end_time: string | null;
};

/** One class's papers on one date, straight from the Date Sheet. Falls back
 *  to the plan's own snapshot ONLY when the Date Sheet has nothing at all for
 *  that class/term (legacy plans). */
function classPapersOnDate(
  plan: SeatingPlanFull, cls: string,
  session: { exam_year: number; exam_term: string } | null,
  entries: DateSheetRow[], dateStr: string
): { subject: string | null; startHM: string; endHM: string | null }[] {
  const mine = session
    ? entries.filter(e => e.class === cls && e.year === session.exam_year && examTermMatchesConsole(e.exam_type, session.exam_term))
    : [];
  if (mine.length > 0) {
    return mine
      .filter(e => String(e.exam_date).slice(0, 10) === dateStr && parseHM(e.start_time) !== null)
      .map(e => ({ subject: e.subject || null, startHM: e.start_time as string, endHM: parseHM(e.end_time) !== null ? (e.end_time as string) : null }));
  }
  const r = resolveClassPaperTime(plan, cls);
  if (r.examDate && r.examDate.slice(0, 10) === dateStr && r.startTime) {
    return [{ subject: r.subject, startHM: r.startTime, endHM: r.endTime }];
  }
  return [];
}

function buildGroups(
  plan: SeatingPlanFull, session: { exam_year: number; exam_term: string } | null,
  entries: DateSheetRow[], dateStr: string
): PaperGroup[] {
  const map = new Map<string, PaperGroup>();
  for (const cls of plan.classes || []) {
    for (const p of classPapersOnDate(plan, cls, session, entries, dateStr)) {
      const startMs = msOnDate(dateStr, p.startHM);
      if (startMs === null) continue;
      const endMs = p.endHM ? msOnDate(dateStr, p.endHM) : null;
      const key = `${(p.subject || "").trim().toLowerCase()}|${p.startHM.slice(0, 5)}|${p.endHM ? p.endHM.slice(0, 5) : ""}`;
      const ex = map.get(key);
      if (ex) { if (!ex.classes.includes(cls)) ex.classes.push(cls); }
      else map.set(key, { key, classes: [cls], subject: p.subject, dateStr, startHM: p.startHM, endHM: p.endHM, startMs, endMs });
    }
  }
  const out = Array.from(map.values());
  out.forEach(g => g.classes.sort(sortClasses));
  out.sort((a, b) => a.startMs - b.startMs || (a.endMs ?? 9e15) - (b.endMs ?? 9e15) || sortClasses(a.classes[0], b.classes[0]));
  return out;
}

/** Nearest date strictly after `today` on which any class of the plan has a paper. */
function findNextPaperDate(
  plan: SeatingPlanFull, session: { exam_year: number; exam_term: string } | null,
  entries: DateSheetRow[], today: string
): string | null {
  let best: string | null = null;
  for (const cls of plan.classes || []) {
    const mine = session
      ? entries.filter(e => e.class === cls && e.year === session.exam_year && examTermMatchesConsole(e.exam_type, session.exam_term))
      : [];
    let dates: string[];
    if (mine.length > 0) {
      dates = mine.filter(e => parseHM(e.start_time) !== null).map(e => String(e.exam_date).slice(0, 10));
    } else {
      const r = resolveClassPaperTime(plan, cls);
      dates = r.examDate && r.startTime ? [r.examDate.slice(0, 10)] : [];
    }
    for (const d of dates) if (d > today && (!best || d < best)) best = d;
  }
  return best;
}

type AssignRow = SeatingPlanFull["rooms"][number]["assignments"][number];
interface StudentStat {
  assign: AssignRow;
  roomName: string;
  invigilator: string | null;
  status: "present" | "absent" | "leave" | "not-marked";
  group: PaperGroup;
}
interface ClassStat {
  key: string; cls: string; group: PaperGroup;
  present: number; absent: number; leave: number; notMarked: number; total: number;
  students: StudentStat[];
}

const ConsoleView = ({ planId, onBack }: { planId: string; onBack: () => void }) => {
  const queryClient = useQueryClient();
  const { data: plan, isLoading: loadingPlan } = useSeatingPlan(planId);
  const [threshold, setThreshold] = useState(20);
  const [openAbsent, setOpenAbsent] = useState<Record<string, boolean>>({});

  /* PERF: the wall console no longer re-renders every second.
     Stage 1 — `dayNow` advances only at midnight (keeps todayStr correct
     across the date flip). Stage 2 — `now` (below, after the groups are
     built) advances only when a paper phase actually flips (a startMs /
     endMs boundary passes). PaperCard ticks itself
     internally, so the rest of the console renders on data changes and
     phase flips only. */
  const dayNow = useBoundaryNow([
    (() => { const m = new Date(); m.setHours(24, 0, 0, 0); return m.getTime(); })(),
  ]);

  // Keep the Date Sheet fresh (edits made in another tab/device show up
  // within a minute without a manual refresh).
  useEffect(() => {
    const t = setInterval(() => queryClient.invalidateQueries({ queryKey: ["all-exam-schedule"] }), 60_000);
    return () => clearInterval(t);
  }, [queryClient]);

  // TODAY, derived from the boundary clock → the moment the local date flips
  // at midnight, every query/memo below re-keys and all counters read 0.
  const todayStr = dateStrOf(new Date(dayNow));

  const { data: dateSheetEntries = [] } = useAllExamSchedule();
  const { data: examSessions = [] } = useExamSessions();
  const examSession = useMemo(
    () => examSessions.find(s => s.id === plan?.session_id) ?? null,
    [examSessions, plan?.session_id]
  );

  // All attendance rows for TODAY only (no subject filter here — the per-class
  // subject filter is applied below, so two papers on one day never mix).
  const { data: attendance = [], isLoading: loadingAtt } = useLiveAttendance(todayStr, plan?.session_id, null);

  // ── Today's papers (live from Date Sheet) ──
  const todayGroups = useMemo(
    () => (plan ? buildGroups(plan, examSession, dateSheetEntries as DateSheetRow[], todayStr) : []),
    [plan, examSession, dateSheetEntries, todayStr]
  );

  // ── Next exam day (live from Date Sheet) ──
  const nextDate = useMemo(
    () => (plan ? findNextPaperDate(plan, examSession, dateSheetEntries as DateSheetRow[], todayStr) : null),
    [plan, examSession, dateSheetEntries, todayStr]
  );
  const nextGroups = useMemo(
    () => (plan && nextDate ? buildGroups(plan, examSession, dateSheetEntries as DateSheetRow[], nextDate) : []),
    [plan, examSession, dateSheetEntries, nextDate]
  );

  // Stage 2 of the boundary clock: `now` re-renders the console ONLY when a
  // paper actually starts/ends (or the tab wakes). Everything below that
  // reads `now` (phases, tallies, export rows) recomputes exactly then.
  const now = useBoundaryNow([
    ...todayGroups.flatMap(g => [g.startMs, ...(g.endMs !== null ? [g.endMs] : [])]),
    ...nextGroups.flatMap(g => [g.startMs, ...(g.endMs !== null ? [g.endMs] : [])]),
  ]);

  // Changes only when a paper flips to "done" → recompute the tally then
  // (without re-running it every second from the ticking clock).
  const doneSig = todayGroups.map(g => (phaseOf(g, now) === "done" ? "1" : "0")).join("");

  // ── Per class + paper attendance (today only, own subject only) ──
  const classStats = useMemo<ClassStat[]>(() => {
    if (!plan) return [];
    const ts = (r: LiveAttRow) => r.scanned_at || (r as any).created_at || "";
    const stats: ClassStat[] = [];
    for (const g of todayGroups) {
      // Latest row per student for THIS paper's subject (a corrected re-mark wins).
      const latest = new Map<string, LiveAttRow>();
      for (const r of attendance as LiveAttRow[]) {
        if (!subjectsMatch(r.subject, g.subject)) continue;
        const prev = latest.get(r.student_id);
        if (!prev || ts(r) >= ts(prev)) latest.set(r.student_id, r);
      }
      // Initialize stores everyone as "absent". While the paper is still running
      // (or hasn't started) such an untouched row is NOT an absence — it is
      // "not marked yet". It becomes a real Absent only once the paper is done
      // (or when someone explicitly marked it Absent — that sets scanned_at).
      const paperDone = phaseOf(g, Date.now()) === "done";
      for (const cls of g.classes) {
        const st: ClassStat = { key: `${g.key}|${cls}`, cls, group: g, present: 0, absent: 0, leave: 0, notMarked: 0, total: 0, students: [] };
        for (const room of plan.rooms) {
          for (const a of room.assignments) {
            if (a.class !== cls) continue;
            const row = latest.get(a.student_id);
            const status: StudentStat["status"] =
              row?.status === "present" ? "present"
              : row?.status === "absent" ? (row.scanned_at || paperDone ? "absent" : "not-marked")
              : row?.status === "leave" ? "leave" : "not-marked";
            if (status === "present") st.present++;
            else if (status === "absent") st.absent++;
            else if (status === "leave") st.leave++;
            else st.notMarked++;
            st.total++;
            st.students.push({
              assign: a, roomName: room.name, status, group: g,
              invigilator: room.invigilators?.length ? room.invigilators.join(", ") : room.invigilator,
            });
          }
        }
        st.students.sort((x, y) => x.roomName.localeCompare(y.roomName) || x.assign.seat_label.localeCompare(y.assign.seat_label, undefined, { numeric: true }));
        stats.push(st);
      }
    }
    return stats;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, todayGroups, attendance, doneSig]);

  const tally = useMemo(() => {
    const t = { present: 0, absent: 0, leave: 0, notMarked: 0, total: 0 };
    for (const s of classStats) { t.present += s.present; t.absent += s.absent; t.leave += s.leave; t.notMarked += s.notMarked; t.total += s.total; }
    return t;
  }, [classStats]);

  // Per-room tally (only students whose class has a paper today).
  const rooms = useMemo(() => {
    type RoomStat = {
      roomName: string; invigilator: string | null; present: number; absent: number; leave: number; notMarked: number; total: number;
      students: StudentStat[]; papers: Map<string, { cls: string; subject: string; startHM: string | null }>;
    };
    const map = new Map<string, RoomStat>();
    for (const s of classStats) {
      for (const stu of s.students) {
        const cur = map.get(stu.roomName) ?? { roomName: stu.roomName, invigilator: stu.invigilator, present: 0, absent: 0, leave: 0, notMarked: 0, total: 0, students: [], papers: new Map() };
        if (stu.status === "present") cur.present++;
        else if (stu.status === "absent") cur.absent++;
        else if (stu.status === "leave") cur.leave++;
        else cur.notMarked++;
        cur.total++;
        cur.students.push(stu);
        cur.papers.set(s.key, { cls: s.cls, subject: s.group.subject || "Paper", startHM: s.group.startHM ?? null });
        map.set(stu.roomName, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.roomName.localeCompare(b.roomName, undefined, { numeric: true }));
  }, [classStats]);

  // Rows for the absentee PDF: absent + leave always; "not scanned" only for
  // papers that have already started (a student can't be "missing" before start).
  const exportRows = useMemo(() => {
    const rows: ExportRow[] = [];
    for (const s of classStats) {
      const started = phaseOf(s.group, now) !== "upcoming";
      for (const stu of s.students) {
        if (stu.status === "present") continue;
        if (stu.status === "not-marked" && !started) continue;
        rows.push({
          room_name: stu.roomName, invigilator: stu.invigilator, seat_label: stu.assign.seat_label,
          student_name: stu.assign.student_name, exam_roll_no: stu.assign.exam_roll_no,
          class: stu.assign.class, class_roll_no: stu.assign.class_roll_no, subject: s.group.subject || "",
          status: stu.status === "not-marked" ? "not-scanned" : stu.status,
        });
      }
    }
    return rows;
  }, [classStats, now]);

  if (loadingPlan || !plan) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={onBack} className="h-9 min-w-0 gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold shadow-none"><ArrowLeft className="w-4 h-4" /> Back</Button>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  const phases = todayGroups.map(g => phaseOf(g, now));
  const anyLive = phases.includes("live");
  const anyUpcoming = phases.includes("upcoming");
  const allDone = todayGroups.length > 0 && phases.every(p => p === "done");
  const showNext = todayGroups.length === 0 || allDone;
  const started = classStats.some(s => phaseOf(s.group, now) !== "upcoming");

  const absentPct = tally.total > 0 ? Math.round((tally.absent / tally.total) * 100) : 0;
  const thresholdBreached = started && tally.total > 0 && absentPct > threshold;

  const badge = anyLive
    ? { text: "LIVE", live: true }
    : anyUpcoming ? { text: "UPCOMING", live: false }
    : allDone ? { text: "DONE", live: false }
    : { text: "NO PAPER", live: false };

  return (
    <div className="min-w-0 space-y-4">
      {/* ── Header ── */}
      <div className="relative overflow-hidden rounded-md border border-border/60 bg-card shadow-sm">
        {/* slim brand accent down the left edge */}
        <div aria-hidden className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-primary via-primary to-[hsl(43_89%_58%)]" />
        <div className="py-3.5 pl-5 pr-3.5 sm:py-4 sm:pl-6 sm:pr-4">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" aria-label="Back" onClick={onBack} className="h-8 w-8 shrink-0 rounded-[3px] shadow-none">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase leading-none tracking-[0.2em] text-muted-foreground">Live Exam Console</p>
              <h2 className="mt-1 break-words font-heading text-base font-bold leading-snug tracking-tight text-foreground sm:text-xl">{plan.title}</h2>
            </div>
            {badge.live ? (
              <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[3px] border border-emerald-300 bg-emerald-50 px-2 text-[10px] font-bold uppercase leading-none tracking-wider text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                </span>
                Live
              </span>
            ) : (
              <span className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-border bg-muted/60 px-2 text-[10px] font-bold uppercase leading-none tracking-wider text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40"></span>
                {badge.text}
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
            {[
              { icon: <CalendarDays className="h-3 w-3 shrink-0" />, text: fmtDay(todayStr) },
              { icon: <Building2 className="h-3 w-3 shrink-0" />, text: `${plan.rooms.length} room${plan.rooms.length === 1 ? "" : "s"}` },
              { icon: <Users className="h-3 w-3 shrink-0" />, text: `${tally.total} student${tally.total === 1 ? "" : "s"} today` },
            ].map((m, i) => (
              <span key={i} className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-border/60 bg-muted/40 px-2 text-[11px] font-medium text-muted-foreground">
                {m.icon}{m.text}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ── Today's papers ── */}
      <section className="space-y-2">
        <p className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          <BookOpen className="h-3.5 w-3.5" /> Today's Papers
        </p>
        {todayGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 px-4 py-5 text-center">
            <p className="text-sm font-semibold text-foreground">No paper scheduled today</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Attendance counters stay at 0 until a paper starts.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {todayGroups.map(g => <PaperCard key={g.key} g={g} />)}
          </div>
        )}
      </section>

      {/* ── Next exam day (after today's papers finish, or on a free day) ── */}
      {showNext && (
        <section className="space-y-2">
          <p className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            <RefreshCw className="h-3.5 w-3.5" /> Next Papers{nextDate ? ` · ${fmtDay(nextDate)}` : ""}
          </p>
          {nextGroups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 px-4 py-5 text-center">
              <p className="text-sm font-semibold text-foreground">No upcoming papers in the Date Sheet</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {nextGroups.map(g => <PaperCard key={g.key} g={g} />)}
            </div>
          )}
        </section>
      )}

      {/* ── Threshold alert ── */}
      {thresholdBreached && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50 p-3.5 dark:border-red-700/50 dark:bg-red-900/20">
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-red-800 dark:text-red-300">HIGH ABSENCE ALERT</p>
            <p className="break-words text-xs text-red-700 dark:text-red-400">
              {tally.absent} of {tally.total} students absent ({absentPct}%) — threshold is {threshold}%
            </p>
          </div>
        </div>
      )}

      {/* ── Today's attendance tally ── */}
      <section className="space-y-2">
        <p className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          <Users className="h-3.5 w-3.5" /> Today's Attendance
        </p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
          <TallyCard icon={<CheckCircle2 className="w-5 h-5" />} label="Present" value={tally.present} total={tally.total} color="text-emerald-600" bg="bg-emerald-500/10" />
          <TallyCard icon={<XCircle className="w-5 h-5" />} label="Absent" value={tally.absent} total={tally.total} color="text-red-600" bg="bg-red-500/10" highlight={thresholdBreached} />
          <TallyCard icon={<Palmtree className="w-5 h-5" />} label="Leave" value={tally.leave} total={tally.total} color="text-blue-600" bg="bg-blue-500/10" />
          <TallyCard icon={<AlertTriangle className="w-5 h-5" />} label="Not Marked" value={tally.notMarked} total={tally.total} color="text-amber-600" bg="bg-amber-500/10" highlight={started && tally.notMarked > 0} />
          <TallyCard icon={<Users className="w-5 h-5" />} label="Total" value={tally.total} total={tally.total} color="text-foreground" bg="bg-secondary" />
        </div>
        <p className="px-1 text-[10px] leading-snug text-muted-foreground">Counts reset to 0 automatically at 12:00 AM for the new day.</p>
      </section>

      {/* ── Threshold slider ── */}
      <Card className="rounded-2xl border-border/60 shadow-sm">
        <CardContent className="space-y-2.5 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <Label className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Absent Threshold</Label>
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-sm font-bold leading-none tabular-nums text-primary">{threshold}%</span>
          </div>
          <input type="range" min={5} max={50} step={5} value={threshold} onChange={e => setThreshold(+e.target.value)} className="w-full accent-primary" />
          <div className="flex justify-between text-[10px] text-muted-foreground"><span>5%</span><span>20%</span><span>50%</span></div>
          <p className="text-[11px] leading-snug text-muted-foreground">Alert triggers when absent % exceeds this threshold.</p>
        </CardContent>
      </Card>

      {/* ── Room-wise attendance + absent students ── */}
      <section className="space-y-2">
        <p className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          <Building2 className="h-3.5 w-3.5" /> Room-wise Attendance
        </p>
        {rooms.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border py-6 text-center text-sm text-muted-foreground">No students seated for today's papers</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {rooms.map(r => {
              const roomPct = r.total > 0 ? Math.round((r.present / r.total) * 100) : 0;
              const roomAbsentPct = r.total > 0 ? Math.round((r.absent / r.total) * 100) : 0;
              const roomBreached = started && roomAbsentPct > threshold && r.total > 0;
              const open = !!openAbsent[r.roomName];
              const absentList = r.students.filter(x => x.status === "absent");
              const notMarkedList = r.students.filter(x => x.status === "not-marked" && phaseOf(x.group, now) !== "upcoming");
              const papers = Array.from(r.papers.values()).sort((a, b) => sortClasses(a.cls, b.cls));
              const w = (n: number) => `${r.total ? (n / r.total) * 100 : 0}%`;
              return (
                <Card key={r.roomName} className={`min-w-0 rounded-2xl shadow-sm ${roomBreached ? "border-red-300 bg-red-50/50 dark:border-red-700/50 dark:bg-red-900/10" : "border-border/60"}`}>
                  <CardContent className="space-y-2.5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 break-words text-sm font-bold leading-snug text-foreground">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" /> {r.roomName}
                        </p>
                        {r.invigilator && <p className="mt-0.5 break-words text-[11px] leading-snug text-muted-foreground">Invigilator: {r.invigilator}</p>}
                      </div>
                      <span className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold tabular-nums ${roomBreached ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300" : "bg-primary/10 text-primary"}`}>
                        {roomBreached ? `⚠ ${roomAbsentPct}% absent` : `${roomPct}% present`}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      <MiniStat label="Present" value={r.present} tone="text-emerald-600 dark:text-emerald-400" />
                      <MiniStat label="Absent" value={r.absent} tone="text-red-600 dark:text-red-400" />
                      <MiniStat label="Leave" value={r.leave} tone="text-blue-600 dark:text-blue-400" />
                      <MiniStat label="Pending" value={r.notMarked} tone="text-amber-600 dark:text-amber-400" />
                    </div>

                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div className="bg-emerald-500" style={{ width: w(r.present) }} />
                      <div className="bg-red-500" style={{ width: w(r.absent) }} />
                      <div className="bg-blue-500" style={{ width: w(r.leave) }} />
                      <div className="bg-amber-500" style={{ width: w(r.notMarked) }} />
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-1 text-[10px] text-muted-foreground">{r.total} students</span>
                      {papers.map(p => (
                        <span key={`${p.cls}|${p.subject}`} className={`inline-flex h-5 items-center whitespace-nowrap rounded-full px-2 text-[10px] font-semibold ${colorFor(p.cls).bg} ${colorFor(p.cls).text}`}>
                          Class {p.cls} · {p.subject}
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setOpenAbsent(p => ({ ...p, [r.roomName]: !p[r.roomName] }))}
                      className="flex h-8 w-full items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/40 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                      aria-expanded={open}
                    >
                      <span className="flex min-w-0 items-center gap-1.5"><XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" /> Absent students ({absentList.length})</span>
                      <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                    </button>

                    {open && (
                      <div className="space-y-1.5">
                        {absentList.length === 0 && notMarkedList.length === 0 && (
                          <p className="py-2 text-center text-xs text-muted-foreground">No absent students 🎉</p>
                        )}
                        {absentList.map(x => <StudentLine key={`${x.group.key}|${x.assign.student_id}`} stu={x} tone="red" />)}
                        {notMarkedList.length > 0 && (
                          <>
                            <p className="pt-1 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Not marked yet ({notMarkedList.length})</p>
                            {notMarkedList.map(x => <StudentLine key={`${x.group.key}|${x.assign.student_id}`} stu={x} tone="amber" />)}
                          </>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Actions ── */}
      <div className="flex">
        <AbsenteePdfButton plan={plan} rows={exportRows} tally={tally} papers={todayGroups} />
      </div>
    </div>
  );
};

// ── Paper card: class names + subject + time range + its OWN countdown ──
// PERF: each card ticks ITSELF once per second — the countdowns stay live
// without re-rendering the rest of the console tree.
const PaperCard = ({ g }: { g: PaperGroup }) => {
  const now = useNowTick(1000);
  const phase = phaseOf(g, now);
  let label = "";
  let value = "";
  let tone = "text-muted-foreground";
  if (phase === "upcoming") {
    label = "Starts in"; value = formatDuration(g.startMs - now); tone = "text-blue-600 dark:text-blue-400";
  } else if (phase === "live") {
    tone = "text-emerald-600 dark:text-emerald-400";
    if (g.endMs !== null) { label = "Ends in"; value = formatDuration(g.endMs - now); }
    else { label = "In progress"; value = "No end time"; }
  } else {
    label = "Finished"; value = `${formatDuration(now - (g.endMs as number))} ago`;
  }
  const progress = phase === "live" && g.endMs !== null
    ? Math.min(100, Math.max(0, ((now - g.startMs) / (g.endMs - g.startMs)) * 100))
    : phase === "done" ? 100 : 0;
  const ring = phase === "live" ? "ring-2 ring-emerald-500/50" : phase === "upcoming" ? "ring-1 ring-blue-500/30" : "opacity-80";

  return (
    <div className={`min-w-0 rounded-2xl border border-border/60 bg-card p-3 shadow-sm ${ring}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[13px] font-bold leading-snug text-foreground">{classLabel(g.classes)}</p>
          <p className="mt-0.5 flex items-start gap-1 break-words text-xs font-medium leading-snug text-muted-foreground">
            <BookOpen className="mt-0.5 h-3 w-3 shrink-0" /> <span className="min-w-0 break-words">{g.subject || "Paper"}</span>
          </p>
        </div>
        <PhaseChip phase={phase} />
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] tabular-nums text-muted-foreground">
        <Clock className="h-3 w-3 shrink-0" /> {fmt12(g.startHM)} – {g.endHM ? fmt12(g.endHM) : "—"}
      </p>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-border/60 pt-2">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <span className={`font-mono text-lg font-bold leading-tight tabular-nums sm:text-xl ${tone}`}>{value}</span>
      </div>
      {phase === "live" && g.endMs !== null && (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-secondary">
          <div className="h-full bg-emerald-500 transition-[width] duration-1000" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
};

const PhaseChip = ({ phase }: { phase: Phase }) => {
  const map = {
    live: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400",
    upcoming: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-400",
    done: "border-border bg-muted/60 text-muted-foreground",
  } as const;
  const text = phase === "live" ? "Live" : phase === "upcoming" ? "Upcoming" : "Finished";
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${map[phase]}`}>{text}</span>
  );
};

const MiniStat = ({ label, value, tone }: { label: string; value: number; tone: string }) => (
  <div className="min-w-0 rounded-xl bg-muted/40 px-1 py-1.5">
    <p className={`text-base font-bold leading-none tabular-nums ${tone}`}>{value}</p>
    <p className="mt-1 text-[9px] font-medium leading-tight text-muted-foreground">{label}</p>
  </div>
);

const StudentLine = ({ stu, tone }: { stu: StudentStat; tone: "red" | "amber" }) => (
  <div className={`min-w-0 rounded-xl border px-2.5 py-1.5 ${tone === "red" ? "border-red-200 bg-red-50/60 dark:border-red-800/40 dark:bg-red-900/10" : "border-amber-200 bg-amber-50/60 dark:border-amber-800/40 dark:bg-amber-900/10"}`}>
    <p className="break-words text-xs font-semibold leading-snug text-foreground">{stu.assign.student_name}</p>
    <p className="break-words text-[10px] leading-snug text-muted-foreground">
      Class {stu.assign.class} · Exam Roll {stu.assign.exam_roll_no} · Class Roll {stu.assign.class_roll_no} · Seat {stu.assign.seat_label}
    </p>
  </div>
);

// ── Tally card ──
const TallyCard = ({ icon, label, value, total, color, bg, highlight }: {
  icon: React.ReactNode; label: string; value: number; total: number;
  color: string; bg: string; highlight?: boolean;
}) => {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <Card className={`rounded-2xl shadow-sm ${highlight ? "ring-2 ring-red-500" : ""}`}>
      <CardContent className="flex items-center gap-3 p-3">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${bg} ${color} [&>svg]:h-4 [&>svg]:w-4`}>
          {icon}
        </div>
        <div className="min-w-0 flex-1 leading-none">
          <p className="text-lg font-bold tabular-nums text-foreground sm:text-2xl">{value}</p>
          <p className="mt-1 break-words text-[11px] leading-tight text-muted-foreground">{label} · {pct}%</p>
        </div>
      </CardContent>
    </Card>
  );
};

// ── Absentee PDF button ──
interface ExportRow {
  room_name: string; invigilator: string | null; seat_label: string;
  student_name: string; exam_roll_no: string; class: string; class_roll_no: string; subject: string;
  status: "absent" | "leave" | "not-scanned";
}

type AbsTally = { present: number; absent: number; leave: number; notMarked: number; total: number };
type PdfRGB = [number, number, number];

/**
 * Absentee list PDF — restrained, premium print layout.
 *  • One deep green + muted gold hairlines; everything else neutral greys.
 *  • Every cell is centred (horizontally AND vertically).
 *  • No timestamps / "generated by" text anywhere.
 *  • Signature lines are pinned to the BOTTOM of the LAST page; the table
 *    reserves that strip on every page so it can never run into them.
 */
async function buildAbsenteePdf(args: {
  plan: SeatingPlanFull; rows: ExportRow[]; tally: AbsTally; papers: PaperGroup[];
}) {
  const { plan, rows, tally, papers } = args;
  const absentees = [...rows].sort(
    (a, b) => sortClasses(a.class, b.class) || a.room_name.localeCompare(b.room_name, undefined, { numeric: true }) || a.seat_label.localeCompare(b.seat_label, undefined, { numeric: true })
  );

  // PERF: PDF libraries load only on this click (see import note at top).
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const GREEN: PdfRGB = [16, 64, 40];
  const GOLD: PdfRGB = [176, 141, 62];
  const INK: PdfRGB = [28, 32, 30];
  const MUTED: PdfRGB = [112, 118, 114];
  const LINE: PdfRGB = [214, 217, 212];
  const STRIPE: PdfRGB = [248, 248, 245];

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const ML = 14, MR = 14;
  const SIG_RESERVE = 42; // bottom strip kept free for signatures + footer

  // jsPDF ignores charSpace when aligning — measure it ourselves.
  const spaced = (txt: string, x: number, y: number, cs: number, align: "left" | "center" | "right" = "left") => {
    const tw = doc.getTextWidth(txt) + cs * Math.max(0, txt.length - 1);
    const x0 = align === "center" ? x - tw / 2 : align === "right" ? x - tw : x;
    doc.text(txt, x0, y, { charSpace: cs } as never);
  };

  // ── Masthead ──
  doc.setFont("times", "bold"); doc.setFontSize(19); doc.setTextColor(...GREEN);
  spaced("GOVERNMENT HIGH SCHOOL BABI KHEL", W / 2, 16, 0.8, "center");
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
  spaced("DISTRICT MOHMAND   ·   KHYBER PAKHTUNKHWA", W / 2, 21.5, 1.3, "center");
  doc.setDrawColor(...GREEN); doc.setLineWidth(0.7); doc.line(ML, 25.5, W - MR, 25.5);
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.25); doc.line(ML, 26.9, W - MR, 26.9);

  // ── Title block ──
  doc.setFont("times", "bold"); doc.setFontSize(14); doc.setTextColor(...INK);
  doc.text("Absentee List", ML, 36);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
  spaced("RE-EXAM APPROVAL", W - MR, 36, 1.5, "right");

  const subjects = Array.from(new Set(papers.map(p => p.subject).filter(Boolean))).join(", ");
  const sub = [plan.title, subjects, fmtDay(dateStrOf(new Date()))].filter(Boolean).join("   ·   ");
  doc.setFontSize(8.5); doc.setTextColor(...INK);
  doc.text(doc.splitTextToSize(sub, W - ML - MR)[0] as string, ML, 41.5);

  // ── Summary strip: five hairline boxes, numbers in green ──
  const stats: [string, number][] = [
    ["TOTAL", tally.total], ["PRESENT", tally.present], ["ABSENT", tally.absent],
    ["LEAVE", tally.leave], ["NOT MARKED", tally.notMarked],
  ];
  const boxY = 46, boxH = 14, gap = 2;
  const boxW = (W - ML - MR - gap * (stats.length - 1)) / stats.length;
  stats.forEach(([label, val], i) => {
    const x = ML + i * (boxW + gap);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.rect(x, boxY, boxW, boxH);
    doc.setFont("times", "bold"); doc.setFontSize(13); doc.setTextColor(...GREEN);
    doc.text(String(val), x + boxW / 2, boxY + 7, { align: "center" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(5.8); doc.setTextColor(...MUTED);
    spaced(label, x + boxW / 2, boxY + 11.4, 0.8, "center");
  });

  // ── Table — everything centred ──
  autoTable(doc, {
    startY: boxY + boxH + 6,
    head: [["CLASS", "SUBJECT", "ROOM", "SEAT", "EXAM ROLL", "STUDENT NAME", "CLASS ROLL", "INVIGILATOR", "STATUS"]],
    body: absentees.map(a => [
      `Class ${a.class}`, a.subject || "—", a.room_name, a.seat_label, a.exam_roll_no, a.student_name, a.class_roll_no, a.invigilator ?? "—",
      a.status === "leave" ? "Leave" : a.status === "absent" ? "Absent" : "Not Marked",
    ]),
    theme: "plain",
    margin: { left: ML, right: MR, top: 16, bottom: SIG_RESERVE },
    styles: {
      fontSize: 7.2, cellPadding: { top: 2.2, bottom: 2.2, left: 1.5, right: 1.5 },
      halign: "center", valign: "middle", textColor: INK,
      lineColor: LINE, lineWidth: 0.2, fillColor: [255, 255, 255], overflow: "linebreak",
    },
    headStyles: {
      fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 6.4,
      halign: "center", valign: "middle", lineColor: GREEN, minCellHeight: 8,
    },
    alternateRowStyles: { fillColor: STRIPE },
    rowPageBreak: "avoid",
  });

  // ── Per-page footer + signatures on the LAST page only ──
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    if (i === pages) {
      const sigY = H - 26;
      doc.setDrawColor(...INK); doc.setLineWidth(0.3);
      doc.line(ML + 6, sigY, ML + 66, sigY);
      doc.line(W - MR - 66, sigY, W - MR - 6, sigY);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...INK);
      doc.text("Invigilator Signature", ML + 36, sigY + 5, { align: "center" });
      doc.text("Principal Signature", W - MR - 36, sigY + 5, { align: "center" });
    }
    doc.setDrawColor(...GOLD); doc.setLineWidth(0.25); doc.line(ML, H - 12, W - MR, H - 12);
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); doc.setTextColor(...MUTED);
    spaced("GHS BABI KHEL", W / 2, H - 7.5, 1.6, "center");
    doc.text(`${i} / ${pages}`, W - MR, H - 7.5, { align: "right" });
  }

  return { doc, count: absentees.length };
}

const AbsenteePdfButton = ({ plan, rows, tally, papers }: {
  plan: SeatingPlanFull;
  rows: ExportRow[];
  tally: AbsTally;
  papers: PaperGroup[];
}) => {
  const [busy, setBusy] = useState(false);

  const handle = async () => {
    setBusy(true);
    try {
      if (rows.length === 0) {
        toast.success("No absentees today — everyone is present! 🎉");
        setBusy(false);
        return;
      }
      const { doc, count } = await buildAbsenteePdf({ plan, rows, tally, papers });
      doc.save(`Absentees-${plan.title.replace(/\s+/g, "_")}-${dateStrOf(new Date())}.pdf`);
      toast.success(`Absentee PDF downloaded — ${count} student${count === 1 ? "" : "s"}`);
    } catch (e: unknown) {
      toast.error("Failed: " + ((e as Error)?.message ?? ""));
    }
    setBusy(false);
  };

  return (
    <Button
      onClick={handle}
      disabled={busy}
      variant="default"
      size="sm"
      className="h-9 w-full min-w-0 gap-2 whitespace-nowrap rounded-[3px] px-4 text-[11px] font-semibold uppercase tracking-wide shadow-none sm:w-auto sm:min-w-[180px]"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
      <span>Absentee PDF</span>
    </Button>
  );
};

// ── Helpers ──
function formatDuration(ms: number): string {
  if (ms <= 0) return "0s";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default AdminExamConsole;

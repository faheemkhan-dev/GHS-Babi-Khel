import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Loader2, Trash2, Copy, AlertTriangle, Plus, Pencil, Download,
  FileSpreadsheet, Upload, Check, X as XIcon, UserX, UserCheck, Image as ImageIcon, Save, CalendarDays,
} from "lucide-react";
import toast from "react-hot-toast";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  useTimetableSettings, useSaveTimetableSettings,
  useAllTimetables, useCheckTeacherConflict,
  useSaveTimetable,
} from "@/hooks/useTimetable";
import { useTeachers } from "@/hooks/useTeachers";
import {
  useTodayTimetableOverrides, useAssignSubstitutes, useClearTodayOverrides,
  type SubstitutionResult,
} from "@/hooks/useTimetableOverrides";

const classes = ["6", "7", "8", "9", "10"];
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const periods = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const subjectColors: Record<string, string> = {
  math: "bg-blue-100 border-blue-300 dark:bg-blue-900/30 dark:border-blue-700",
  english: "bg-emerald-100 border-emerald-300 dark:bg-emerald-900/30 dark:border-emerald-700",
  urdu: "bg-sky-100 border-sky-300 dark:bg-sky-900/30 dark:border-sky-700",
  science: "bg-purple-100 border-purple-300 dark:bg-purple-900/30 dark:border-purple-700",
  islamiat: "bg-green-100 border-green-300 dark:bg-green-900/30 dark:border-green-700",
  "social studies": "bg-orange-100 border-orange-300 dark:bg-orange-900/30 dark:border-orange-700",
  pst: "bg-cyan-100 border-cyan-300 dark:bg-cyan-900/30 dark:border-cyan-700",
  computer: "bg-indigo-100 border-indigo-300 dark:bg-indigo-900/30 dark:border-indigo-700",
};

const getSubjectColor = (subject: string) => {
  const key = subject.toLowerCase();
  for (const [k, v] of Object.entries(subjectColors)) {
    if (key.includes(k)) return v;
  }
  return "bg-secondary border-border";
};

interface CellData {
  subject: string; teacher: string; start_time: string; end_time: string;
  room: string; meet_link: string;
}
type Grid = Record<string, CellData>;

interface TimetableRow {
  id?: string; class: string; day: string; period_number: number;
  subject: string; teacher: string; start_time: string; end_time: string;
  room: string; meet_link: string;
}

const emptyCell = (): CellData => ({
  subject: "", teacher: "", start_time: "", end_time: "", room: "", meet_link: "",
});

/** "13:00" / "13:00:00" -> "01:00 PM". Empty stays empty. */
const fmt12 = (t: string | null | undefined): string => {
  const m = String(t || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return "";
  let h = parseInt(m[1], 10);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${String(h).padStart(2, "0")}:${m[2]} ${ap}`;
};

const defaultPeriodNames = (): Record<string, string> => {
  const m: Record<string, string> = {};
  for (let i = 1; i <= 9; i++) m[i] = `Period ${i}`;
  return m;
};

// ─── Shared rectangular dialog button style ─────────────────────────────────
const RECT_BTN = "h-9 gap-1.5 whitespace-nowrap rounded-[3px] px-4 text-[11px] font-semibold uppercase tracking-wide shadow-none inline-flex items-center justify-center";

// ─── PDF picker: choose which class timetable to download ──────────────────
function TimetablePdfDialog({
  allRows, onClose,
}: {
  allRows: import("@/hooks/useTimetable").TimetableEntry[];
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  const download = async (c: string) => {
    const rows = allRows.filter((r) => r.class === c);
    if (!rows.length) { toast.error(`Class ${c} has no timetable yet.`); return; }
    setBusy(c);
    try {
      const g: Grid = {};
      periods.forEach((p) => days.forEach((d) => { g[`${p}-${d}`] = emptyCell(); }));
      rows.forEach((r) => {
        g[`${r.period_number}-${r.day}`] = {
          subject: r.subject, teacher: r.teacher || r.teacher_name || "",
          start_time: r.start_time || "", end_time: r.end_time || "", room: "", meet_link: "",
        };
      });
      let names = defaultPeriodNames();
      try {
        const { data } = await supabase.from("timetable_settings").select("period_names").eq("class_level", c).maybeSingle();
        if (data?.period_names) names = data.period_names as Record<string, string>;
      } catch { /* defaults are fine */ }
      exportTimetablePDF(c, names, g);
      toast.success(`Class ${c} timetable downloaded.`);
    } finally {
      setBusy(null);
    }
  };

  const ord = (c: string) => `${c}th`;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm rounded-md p-5 gap-4">
        <DialogHeader>
          <DialogTitle className="text-base">Download Timetable PDF</DialogTitle>
          <DialogDescription className="text-xs">Choose a class.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {classes.map((c) => {
            const n = allRows.filter((r) => r.class === c).length;
            return (
              <Button
                key={c}
                variant="outline"
                disabled={busy !== null || n === 0}
                onClick={() => download(c)}
                className={`${RECT_BTN} h-9 w-full normal-case tracking-normal border-border/70`}
              >
                {busy === c ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Class {ord(c)}
              </Button>
            );
          })}
        </div>
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" onClick={onClose} className={`${RECT_BTN} min-w-[120px]`}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Import / Sample (Excel) ────────────────────────────────────────────────
const DAY_COLORS: { head: string; tint: string }[] = [
  { head: "FF2E7D32", tint: "FFE8F5E9" }, // Monday    – green
  { head: "FF1565C0", tint: "FFE3F2FD" }, // Tuesday   – blue
  { head: "FF6A1B9A", tint: "FFF3E5F5" }, // Wednesday – purple
  { head: "FFE65100", tint: "FFFFF3E0" }, // Thursday  – orange
  { head: "FF00838F", tint: "FFE0F7FA" }, // Friday    – teal
  { head: "FFAD1457", tint: "FFFCE4EC" }, // Saturday  – pink
];
const DEFAULT_PERIOD_TIMES = ["07:00 AM", "08:00 AM", "09:00 AM", "10:00 AM", "11:00 AM", "12:00 PM", "01:00 PM", "02:00 PM", "03:00 PM"];

const normName = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function toHHMM(v: unknown): string {
  if (v == null || v === "") return "";
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
  if (typeof v === "number") {
    const mins = Math.round((v % 1) * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
  }
  const m = String(v).match(/(\d{1,2})\s*[:.]\s*(\d{2})\s*([AaPp])?\.?\s*[Mm]?/);
  if (!m) return "";
  let h = parseInt(m[1], 10);
  const ap = (m[3] || "").toUpperCase();
  if (ap === "P" && h < 12) h += 12;
  else if (ap === "A" && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 6) h += 12; // no AM/PM typed: school hours 1–6 mean afternoon
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

function cellText(v: any): string {
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t: any) => t.text).join("").trim();
    if ("result" in v) return cellText(v.result);
    if ("text" in v) return String(v.text).trim();
    if (v instanceof Date) return "";
  }
  return String(v).trim();
}

function TimetableImportDialog({
  teachers, allRows, onClose, onImported,
}: {
  teachers: NonNullable<ReturnType<typeof useTeachers>["data"]>;
  allRows: import("@/hooks/useTimetable").TimetableEntry[];
  onClose: () => void;
  onImported: () => void;
}) {
  const [busy, setBusy] = useState<"sample" | "parse" | "import" | null>(null);
  const [parsed, setParsed] = useState<{
    rowsByClass: Record<string, TimetableRow[]>; errors: string[]; warnings: string[]; fileName: string;
  } | null>(null);

  // ── Sample workbook: colourful, centred, bordered, teacher dropdowns ──
  const downloadSample = async () => {
    setBusy("sample");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "GHS Babi Khel";

      const thin = { style: "thin" as const, color: { argb: "FF9AA39C" } };
      const border = { top: thin, left: thin, bottom: thin, right: thin };
      const center = { vertical: "middle" as const, horizontal: "center" as const, wrapText: true };
      const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });

      // Guide
      const g = wb.addWorksheet("Guide", { views: [{ showGridLines: false }] });
      g.columns = [{ width: 4 }, { width: 100 }];
      g.mergeCells("B2:B2");
      g.getCell("B2").value = "GHS BABI KHEL — TIMETABLE IMPORT SHEET";
      g.getCell("B2").font = { name: "Calibri", size: 18, bold: true, color: { argb: "FFFFFFFF" } };
      g.getCell("B2").fill = fill("FF103A24");
      g.getCell("B2").alignment = center;
      g.getRow(2).height = 38;
      const lines = [
        "1.  Each tab (Class 6 … Class 10) is one class. Fill only the classes you want to import.",
        "2.  For every period and day, type the Subject and choose/type the Teacher.",
        "3.  Teacher name must match Manage Teachers exactly (use the dropdown).",
        "4.  Leave Subject and Teacher blank when there is no period.",
        "5.  START / END times are per period in 12-hour format (e.g. 07:00 AM, 01:00 PM) and apply to the whole row.",
        "6.  Do not rename the tabs or move the header rows.",
        "7.  Save the file and use Import in the Timetables page. Importing replaces that class's timetable.",
      ];
      lines.forEach((t, i) => {
        const c = g.getCell(`B${4 + i}`);
        c.value = t;
        c.font = { name: "Calibri", size: 12, color: { argb: "FF1C201E" } };
        c.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
        c.fill = fill(i % 2 ? "FFF8F8F5" : "FFFFFFFF");
        c.border = border;
        g.getRow(4 + i).height = 26;
      });

      // Teacher list (hidden helper sheet)
      const names = teachers.map((t) => t.full_name).filter(Boolean).sort((a, b) => a.localeCompare(b));
      const lst = wb.addWorksheet("Lists", { state: "veryHidden" });
      names.forEach((n, i) => { lst.getCell(`A${i + 1}`).value = n; });

      classes.forEach((c) => {
        const ws = wb.addWorksheet(`Class ${c}`, { views: [{ state: "frozen", xSplit: 3, ySplit: 4, showGridLines: false }] });
        ws.columns = [
          { width: 9 }, { width: 10 }, { width: 10 },
          ...days.flatMap(() => [{ width: 17 }, { width: 24 }]),
        ];
        const lastCol = 3 + days.length * 2;

        ws.mergeCells(1, 1, 1, lastCol);
        const t = ws.getCell(1, 1);
        t.value = `GHS BABI KHEL  —  CLASS ${c}  WEEKLY TIMETABLE`;
        t.font = { name: "Calibri", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
        t.fill = fill("FF103A24"); t.alignment = center;
        ws.getRow(1).height = 32;

        ws.mergeCells(2, 1, 2, lastCol);
        const n = ws.getCell(2, 1);
        n.value = "Fill Subject and Teacher for each day · leave blank for no period · times like 07:00 AM / 01:00 PM";
        n.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF6F7672" } };
        n.fill = fill("FFFBF8EE"); n.alignment = center;
        ws.getRow(2).height = 20;

        // header rows 3-4
        (["PERIOD", "START", "END"] as const).forEach((label, i) => {
          ws.mergeCells(3, i + 1, 4, i + 1);
          const hc = ws.getCell(3, i + 1);
          hc.value = label;
          hc.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF3A2A05" } };
          hc.fill = fill("FFE6C565"); hc.alignment = center; hc.border = border;
          ws.getCell(4, i + 1).border = border;
        });
        days.forEach((d, i) => {
          const c0 = 4 + i * 2;
          ws.mergeCells(3, c0, 3, c0 + 1);
          const dc = ws.getCell(3, c0);
          dc.value = d.toUpperCase();
          dc.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FFFFFFFF" } };
          dc.fill = fill(DAY_COLORS[i].head); dc.alignment = center; dc.border = border;
          ws.getCell(3, c0 + 1).border = border;
          (["Subject", "Teacher"] as const).forEach((lab, k) => {
            const sc = ws.getCell(4, c0 + k);
            sc.value = lab;
            sc.font = { name: "Calibri", size: 10, bold: true, color: { argb: DAY_COLORS[i].head } };
            sc.fill = fill(DAY_COLORS[i].tint); sc.alignment = center; sc.border = border;
          });
        });
        ws.getRow(3).height = 24; ws.getRow(4).height = 20;

        // existing times for this class (so the sheet starts with sensible periods)
        const classRows = allRows.filter((r) => r.class === c);
        periods.forEach((p, idx) => {
          const r = 5 + idx;
          const ex = classRows.find((x) => x.period_number === p && x.start_time && x.end_time);
          const start = ex ? fmt12(ex.start_time) : DEFAULT_PERIOD_TIMES[idx];
          const end = ex ? fmt12(ex.end_time) : (DEFAULT_PERIOD_TIMES[idx + 1] || "04:00 PM");
          const base = [
            { v: p, fillC: "FFF5E9C4", bold: true, size: 13 },
            { v: start, fillC: "FFFBF3D5", bold: false, size: 11 },
            { v: end, fillC: "FFFBF3D5", bold: false, size: 11 },
          ];
          base.forEach((b, i) => {
            const cell = ws.getCell(r, i + 1);
            cell.value = b.v;
            if (i > 0) cell.numFmt = "@";
            cell.font = { name: "Calibri", size: b.size, bold: b.bold, color: { argb: "FF3A2A05" } };
            cell.fill = fill(b.fillC); cell.alignment = center; cell.border = border;
          });
          days.forEach((_, i) => {
            for (let k = 0; k < 2; k++) {
              const cell = ws.getCell(r, 4 + i * 2 + k);
              cell.fill = fill(DAY_COLORS[i].tint);
              cell.alignment = center; cell.border = border;
              cell.font = { name: "Calibri", size: 11, color: { argb: "FF1C201E" } };
              if (k === 1 && names.length) {
                cell.dataValidation = {
                  type: "list", allowBlank: true, showErrorMessage: false,
                  formulae: [`Lists!$A$1:$A$${names.length}`],
                };
              }
            }
          });
          ws.getRow(r).height = 30;
        });
        ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1, paperSize: 9 };
      });

      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "Timetable_Import_Sample.xlsx"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success("Sample downloaded.");
    } catch (e: any) {
      toast.error(`Could not create sample: ${e?.message || "unknown error"}`);
    } finally {
      setBusy(null);
    }
  };

  // ── Read + validate an uploaded workbook (nothing is saved yet) ──
  const handleFile = async (file: File) => {
    setBusy("parse"); setParsed(null);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());

      const errors: string[] = [];
      const warnings: string[] = [];
      const rowsByClass: Record<string, TimetableRow[]> = {};
      const teacherByNorm = new Map(teachers.map((t) => [normName(t.full_name), t.full_name]));
      const unknown = new Set<string>();

      wb.worksheets.forEach((ws) => {
        const m = ws.name.match(/class\s*(\d+)/i);
        if (!m || !classes.includes(m[1])) return;
        const c = m[1];
        const out: TimetableRow[] = [];
        periods.forEach((p, idx) => {
          const r = 5 + idx;
          const start = toHHMM(ws.getCell(r, 2).value);
          const end = toHHMM(ws.getCell(r, 3).value);
          days.forEach((d, i) => {
            const subject = cellText(ws.getCell(r, 4 + i * 2).value);
            const tRaw = cellText(ws.getCell(r, 5 + i * 2).value);
            if (!subject) {
              if (tRaw) warnings.push(`Class ${c} · ${d} · Period ${p}: teacher without subject ignored.`);
              return;
            }
            let teacher = "";
            if (tRaw) {
              const exact = teacherByNorm.get(normName(tRaw));
              if (exact) teacher = exact; else unknown.add(tRaw);
            }
            if (!start || !end) warnings.push(`Class ${c} · Period ${p}: start/end time missing.`);
            out.push({ class: c, day: d, period_number: p, subject, teacher, start_time: start, end_time: end, room: "", meet_link: "" });
          });
        });
        if (out.length) rowsByClass[c] = out;
      });

      if (!Object.keys(rowsByClass).length) {
        errors.push("No timetable data found. Use the downloaded sample and keep the tab names (Class 6 … Class 10).");
      }
      if (unknown.size) {
        errors.push(`Teacher not found in Manage Teachers: ${Array.from(unknown).slice(0, 6).join(", ")}${unknown.size > 6 ? "…" : ""}. Fix the spelling or add the teacher first.`);
      }

      // Teacher double-booking: imported classes + the classes that stay unchanged.
      const seen = new Map<string, string>();
      const clash: string[] = [];
      const consider = (c: string, d: string, p: number, teacher: string) => {
        if (!teacher) return;
        const k = `${normName(teacher)}|${d}|${p}`;
        const prev = seen.get(k);
        if (prev && prev !== c) clash.push(`${teacher} — ${d} Period ${p}: Class ${prev} and Class ${c}`);
        else seen.set(k, c);
      };
      Object.entries(rowsByClass).forEach(([c, rs]) => rs.forEach((r) => consider(c, r.day, r.period_number, r.teacher)));
      allRows.filter((r) => !rowsByClass[r.class]).forEach((r) => consider(r.class, r.day, r.period_number, (r.teacher || r.teacher_name || "")));
      if (clash.length) errors.push(`Teacher double-booked: ${clash.slice(0, 5).join(" · ")}${clash.length > 5 ? " …" : ""}`);

      setParsed({ rowsByClass, errors, warnings: Array.from(new Set(warnings)), fileName: file.name });
    } catch (e: any) {
      toast.error(`Could not read the file: ${e?.message || "invalid Excel file"}`);
    } finally {
      setBusy(null);
    }
  };

  const confirmImport = async () => {
    if (!parsed || parsed.errors.length) return;
    setBusy("import");
    try {
      for (const [c, rows] of Object.entries(parsed.rowsByClass)) {
        const { error: delErr } = await supabase.from("timetables").delete().eq("class", c);
        if (delErr && delErr.code !== "PGRST116") throw new Error(`Class ${c}: ${delErr.message}`);
        const { error } = await supabase.from("timetables").insert(rows);
        if (error) throw new Error(`Class ${c}: ${error.message}`);
      }
      const total = Object.values(parsed.rowsByClass).reduce((a, r) => a + r.length, 0);
      toast.success(`Imported ${total} periods for ${Object.keys(parsed.rowsByClass).length} class(es).`);
      onImported();
      onClose();
    } catch (e: any) {
      toast.error(`Import failed: ${e?.message || "unknown error"}`, { duration: 7000 });
    } finally {
      setBusy(null);
    }
  };

  const total = parsed ? Object.values(parsed.rowsByClass).reduce((a, r) => a + r.length, 0) : 0;

  return (
    <Dialog open onOpenChange={(o) => { if (!o && busy === null) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto rounded-md p-5 gap-4">
        <DialogHeader>
          <DialogTitle className="text-base">Import / Sample</DialogTitle>
          <DialogDescription className="text-xs">Download the sample, fill it in Excel, then import it.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-2">
          <Button variant="outline" onClick={downloadSample} disabled={busy !== null} className={`${RECT_BTN} w-full max-w-[240px]`}>
            {busy === "sample" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download Sample
          </Button>
          <label className={`${RECT_BTN} w-full max-w-[240px] cursor-pointer border border-primary bg-primary text-primary-foreground hover:bg-primary/90 ${busy !== null ? "pointer-events-none opacity-60" : ""}`}>
            {busy === "parse" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Import Timetable
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleFile(f); }}
            />
          </label>
        </div>

        {parsed && (
          <div className="space-y-2 rounded-md border border-border/70 p-3 text-xs">
            <p className="truncate font-semibold text-foreground">{parsed.fileName}</p>
            {Object.keys(parsed.rowsByClass).length > 0 && (
              <p className="text-muted-foreground">
                {Object.entries(parsed.rowsByClass).map(([c, r]) => `Class ${c}: ${r.length}`).join("  ·  ")}
                {"  "}— existing timetable of these classes will be replaced.
              </p>
            )}
            {parsed.errors.map((e, i) => (
              <p key={i} className="rounded-[3px] border border-destructive/30 bg-destructive/5 p-2 text-destructive">{e}</p>
            ))}
            {parsed.warnings.slice(0, 4).map((w, i) => (
              <p key={i} className="text-[11px] text-amber-700 dark:text-amber-400">• {w}</p>
            ))}
            {parsed.warnings.length > 4 && <p className="text-[11px] text-muted-foreground">…and {parsed.warnings.length - 4} more notes</p>}
            <div className="flex justify-center pt-1">
              <Button
                onClick={confirmImport}
                disabled={busy !== null || parsed.errors.length > 0 || total === 0}
                className={`${RECT_BTN} min-w-[200px] border border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
              >
                {busy === "import" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Confirm Import ({total})
              </Button>
            </div>
          </div>
        )}

        <DialogFooter className="sm:justify-center">
          <Button variant="outline" onClick={onClose} disabled={busy === "import"} className={`${RECT_BTN} min-w-[120px]`}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


// ─── Conflict Warning Dialog (Feature 2.2) ─────────────────────────────────

function ConflictDialog({
  conflict, type, onSwap, onCancel,
}: {
  conflict: { teacher?: string; room?: string; day: string; period_number: number; existing_class: string; existing_subject: string; };
  type: "teacher" | "room";
  onSwap: () => void;
  onCancel: () => void;
}) {
  const name = type === "teacher" ? conflict.teacher : conflict.room;
  return (
    <Dialog open>
      <DialogContent className="max-w-sm rounded-2xl p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-base text-destructive">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertTriangle className="h-4 w-4" />
            </span>
            {type === "teacher" ? "Teacher" : "Room"} Conflict
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {name} is already assigned to Class {conflict.existing_class} on {conflict.day} Period {conflict.period_number} ({conflict.existing_subject}).
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-row gap-2">
          <Button variant="outline" onClick={onCancel} className="h-9 flex-1 rounded-full px-4 text-xs font-semibold shadow-none">Cancel</Button>
          <Button onClick={onSwap} className="h-9 flex-1 gap-1.5 rounded-full px-4 text-xs font-semibold shadow-none bg-primary text-primary-foreground hover:bg-primary/90">
            <Copy className="w-3.5 h-3.5" /> Swap Assignment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── PDF Export ─────────────────────────────────────────────────────────────
// Premium, restrained look: white page, ONE deep green + a thin gold hairline,
// everything else neutral greys. No pastel subject colours, no timestamps.

type RGB = [number, number, number];
const PDF_GREEN: RGB = [16, 64, 40];        // deep forest green (header row, key text)
const PDF_GOLD: RGB = [176, 141, 62];       // muted antique gold (hairlines only)
const PDF_INK: RGB = [28, 32, 30];          // near-black text
const PDF_MUTED: RGB = [112, 118, 114];     // secondary text
const PDF_LINE: RGB = [214, 217, 212];      // table hairlines
const PDF_STRIPE: RGB = [248, 248, 245];    // alternate row wash
const PDF_LABEL: RGB = [241, 242, 238];     // period column wash
const hhmm = (t: string) => (t || "").slice(0, 5);

function exportTimetablePDF(
  classLevel: string,
  periodNames: Record<string, string>,
  grid: Grid,
) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const ML = 14, MR = 14;
  // jsPDF ignores charSpace when aligning, so letter-spaced text drifts off
  // centre / past the margin. Measure it ourselves and left-align at the
  // computed x so centred / right-aligned tracking is exact.
  const spaced = (txt: string, x: number, y: number, cs: number, align: "left" | "center" | "right" = "left") => {
    const tw = doc.getTextWidth(txt) + cs * Math.max(0, txt.length - 1);
    const x0 = align === "center" ? x - tw / 2 : align === "right" ? x - tw : x;
    doc.text(txt, x0, y, { charSpace: cs } as never);
  };

  // Only print what is actually used: drop empty periods and empty days.
  const usedPeriods = periods.filter((p) => days.some((d) => grid[`${p}-${d}`]?.subject));
  const printPeriods = usedPeriods.length ? usedPeriods : periods.slice(0, 8);
  const usedDays = days.filter((d) => periods.some((p) => grid[`${p}-${d}`]?.subject));
  const printDays = usedDays.length ? usedDays : days.slice(0, 5);

  // ── Masthead ──
  doc.setFont("times", "bold");
  doc.setFontSize(21);
  doc.setTextColor(...PDF_GREEN);
  spaced("GOVERNMENT HIGH SCHOOL BABI KHEL", w / 2, 15, 0.9, "center");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_MUTED);
  spaced("DISTRICT MOHMAND   ·   KHYBER PAKHTUNKHWA", w / 2, 20.5, 1.4, "center");

  // Double rule: heavy green over fine gold
  doc.setDrawColor(...PDF_GREEN);
  doc.setLineWidth(0.7);
  doc.line(ML, 24.5, w - MR, 24.5);
  doc.setDrawColor(...PDF_GOLD);
  doc.setLineWidth(0.25);
  doc.line(ML, 25.9, w - MR, 25.9);

  // Title row
  doc.setFont("times", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...PDF_INK);
  doc.text(`Class ${classLevel}`, ML, 34);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...PDF_MUTED);
  spaced("WEEKLY TIMETABLE", w - MR, 34, 1.6, "right");

  // ── Table ──
  const head = [["PERIOD", ...printDays.map((d) => d.toUpperCase())]];
  const body = printPeriods.map((p) => [String(p), ...printDays.map(() => "")]);

  const startY = 39;
  const footerH = 14;
  const headRowH = 9;
  const rowH = Math.min(24, Math.max(13, (h - startY - footerH - headRowH - 4) / printPeriods.length));

  autoTable(doc, {
    startY,
    head,
    body,
    theme: "plain",
    rowPageBreak: "avoid",
    margin: { left: ML, right: MR, bottom: footerH },
    styles: {
      lineColor: PDF_LINE, lineWidth: 0.2, halign: "center", valign: "middle",
      minCellHeight: rowH, textColor: PDF_INK, fillColor: [255, 255, 255],
    },
    headStyles: {
      fillColor: PDF_GREEN, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.5,
      halign: "center", valign: "middle", minCellHeight: headRowH, lineColor: PDF_GREEN, lineWidth: 0.2,
      charSpace: 1.2,
    } as never,
    columnStyles: { 0: { cellWidth: 34, textColor: PDF_LABEL } },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      data.cell.styles.fillColor = data.column.index === 0
        ? PDF_LABEL
        : (data.row.index % 2 === 1 ? PDF_STRIPE : [255, 255, 255]);
    },
    didDrawCell: (data) => {
      if (data.section !== "body") return;
      const { x, y, width, height } = data.cell;
      const cx = x + width / 2;
      const p = printPeriods[data.row.index];
      if (p === undefined) return;

      // Period label column — numeral in serif, small caps label, time below
      if (data.column.index === 0) {
        const sample = printDays.map((d) => grid[`${p}-${d}`]).find((c) => c?.start_time && c?.end_time);
        const mid = y + height / 2;
        doc.setFont("times", "bold");
        doc.setFontSize(18);
        doc.setTextColor(...PDF_GREEN);
        doc.text(String(p), cx, mid + (sample ? 0 : 2), { align: "center" });
        if (sample) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(6.2);
          doc.setTextColor(...PDF_MUTED);
          doc.text(`${fmt12(sample.start_time)} – ${fmt12(sample.end_time)}`, cx, mid + 5.6, { align: "center" });
        }
        return;
      }

      const cell = grid[`${p}-${printDays[data.column.index - 1]}`];
      if (!cell?.subject) {
        doc.setDrawColor(...PDF_LINE);
        doc.setLineWidth(0.3);
        doc.line(cx - 2.5, y + height / 2, cx + 2.5, y + height / 2);
        return;
      }

      // Centred block: subject + teacher only (time already shown in the Period column).
      const lines: { t: string; font: "bold" | "normal" | "italic"; size: number; color: RGB }[] = [
        { t: cell.subject, font: "bold", size: 10.5, color: PDF_GREEN },
      ];
      if (cell.teacher) lines.push({ t: cell.teacher, font: "normal", size: 8.2, color: PDF_INK });

      const gap = 4.4;
      const blockH = (lines.length - 1) * gap;
      let ty = y + height / 2 - blockH / 2 + 1;
      lines.forEach((ln) => {
        doc.setFont("helvetica", ln.font);
        doc.setFontSize(ln.size);
        doc.setTextColor(...ln.color);
        doc.text(ln.t, cx, ty, { align: "center", maxWidth: width - 3 });
        ty += gap;
      });
    },
    didDrawPage: () => {
      doc.setDrawColor(...PDF_GOLD);
      doc.setLineWidth(0.25);
      doc.line(ML, h - 10, w - MR, h - 10);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(...PDF_MUTED);
      spaced("GHS BABI KHEL", w / 2, h - 5.5, 1.6, "center");
    },
  });

  doc.save(`Timetable_Class${classLevel}.pdf`);
}

// ─── Substitution Image (WhatsApp) ──────────────────────────────────────────

/** Shrinks the font until the text fits, then trims with an ellipsis. */
function fitText(
  ctx: CanvasRenderingContext2D, text: string, maxW: number,
  weight: string, startPx: number, minPx: number, family: string,
): string {
  let px = startPx;
  ctx.font = `${weight} ${px}px ${family}`;
  while (ctx.measureText(text).width > maxW && px > minPx) {
    px -= 1;
    ctx.font = `${weight} ${px}px ${family}`;
  }
  let out = text;
  while (ctx.measureText(out).width > maxW && out.length > 1) out = out.slice(0, -1);
  return out === text ? text : `${out.trimEnd()}…`;
}

async function exportSubstitutionImage(
  absentTeachers: string[],
  result: SubstitutionResult,
) {
  const SANS = `"Inter", "Segoe UI", Roboto, Arial, sans-serif`;
  const SERIF = `"Playfair Display", Georgia, "Times New Roman", serif`;
  try {
    await Promise.all([
      document.fonts.load(`700 40px "Playfair Display"`),
      document.fonts.load(`700 24px "Inter"`),
      document.fonts.load(`500 24px "Inter"`),
    ]);
  } catch { /* fall back to system fonts */ }

  // Restrained palette: deep green + antique gold hairlines on warm ivory.
  const GREEN = "#103a24", GOLD = "#b08d3e", INK = "#1c201e", MUTED = "#6f7672";
  const LINE = "#d9dcd4", IVORY = "#fbfaf6", RED = "#8a2a22";

  const W = 1080;
  const PAD = 56;
  const cardW = W - PAD * 2;
  const cardH = 196;
  const cardGap = 22;

  const assigned = [...result.assigned].sort(
    (a, b) => a.period_number - b.period_number || a.class.localeCompare(b.class, undefined, { numeric: true }),
  );

  // Absent teachers: wrapped centred text lines (measured first).
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `600 26px ${SANS}`;
  const absentLines: string[] = [];
  let cur = "";
  absentTeachers.forEach((n) => {
    const next = cur ? `${cur}   ·   ${n}` : n;
    if (measure.measureText(next).width > W - PAD * 2 && cur) { absentLines.push(cur); cur = n; } else cur = next;
  });
  if (cur) absentLines.push(cur);

  const headerH = 372 + absentLines.length * 40 + 8;
  const uncoveredH = result.uncovered.length ? 120 + result.uncovered.length * 42 : 0;
  const bodyH = assigned.length ? assigned.length * (cardH + cardGap) : 140;
  const footerH = 150;
  const totalH = headerH + bodyH + uncoveredH + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";

  const spaced = (txt: string, x: number, y: number, cs: number) => {
    (ctx as any).letterSpacing = `${cs}px`;
    ctx.fillText(txt, x + cs / 2, y);
    (ctx as any).letterSpacing = "0px";
  };

  // Background
  ctx.fillStyle = IVORY;
  ctx.fillRect(0, 0, W, totalH);

  // Masthead (flat deep green band)
  ctx.fillStyle = GREEN;
  ctx.fillRect(0, 0, W, 188);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 40px ${SERIF}`;
  spaced("GOVERNMENT HIGH SCHOOL BABI KHEL", W / 2, 88, 2);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = `500 18px ${SANS}`;
  spaced("DISTRICT MOHMAND   ·   KHYBER PAKHTUNKHWA", W / 2, 130, 4);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 188, W, 4);

  // Title
  ctx.fillStyle = INK;
  ctx.font = `700 50px ${SERIF}`;
  ctx.fillText("Substitute Arrangement", W / 2, 268);
  // gold hairline under title
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(W / 2 - 70, 292); ctx.lineTo(W / 2 + 70, 292); ctx.stroke();

  const dateStr = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  ctx.fillStyle = MUTED;
  ctx.font = `600 22px ${SANS}`;
  ctx.fillText(dateStr, W / 2, 330);

  // Absent teachers
  ctx.fillStyle = RED;
  ctx.font = `600 26px ${SANS}`;
  absentLines.forEach((ln, i) => ctx.fillText(ln, W / 2, 384 + i * 40));

  // Cards
  let y = headerH;
  if (!assigned.length) {
    ctx.fillStyle = MUTED;
    ctx.font = `italic 500 26px ${SANS}`;
    ctx.fillText("No substitute assignments were created.", W / 2, y + 70);
    y += 140;
  }
  assigned.forEach((a) => {
    const x = PAD;
    // card body: thin border, small radius, no shadow
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x, y, cardW, cardH, 6, true, false);
    ctx.strokeStyle = LINE; ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, cardW, cardH, 6, false, true);
    // left green accent
    ctx.fillStyle = GREEN;
    ctx.fillRect(x, y, 8, cardH);

    // header line: class (left) · period (right)
    ctx.textAlign = "left";
    ctx.fillStyle = GREEN;
    ctx.font = `700 32px ${SERIF}`;
    ctx.fillText(`Class ${a.class}`, x + 34, y + 52);
    ctx.textAlign = "right";
    ctx.fillStyle = MUTED;
    ctx.font = `700 17px ${SANS}`;
    (ctx as any).letterSpacing = "3px";
    ctx.fillText(`PERIOD ${a.period_number}`, x + cardW - 28, y + 50);
    (ctx as any).letterSpacing = "0px";

    // subject
    ctx.textAlign = "left";
    ctx.fillStyle = GOLD;
    ctx.font = `700 17px ${SANS}`;
    (ctx as any).letterSpacing = "3px";
    ctx.fillText((a.subject || "").toUpperCase(), x + 34, y + 82);
    (ctx as any).letterSpacing = "0px";

    // divider
    ctx.strokeStyle = LINE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 34, y + 100); ctx.lineTo(x + cardW - 28, y + 100); ctx.stroke();

    // absent → substitute
    const colW = (cardW - 34 - 28 - 70) / 2;
    const leftX = x + 34;
    const rightX = x + 34 + colW + 70;
    ctx.fillStyle = MUTED;
    ctx.font = `700 14px ${SANS}`;
    (ctx as any).letterSpacing = "3px";
    ctx.fillText("ABSENT", leftX, y + 130);
    ctx.fillStyle = GREEN;
    ctx.fillText("SUBSTITUTE", rightX, y + 130);
    (ctx as any).letterSpacing = "0px";

    const origName = a.original_teacher || a.absent_teacher || "-";
    ctx.fillStyle = RED;
    ctx.font = `600 28px ${SANS}`;
    ctx.fillText(fitText(ctx, origName, colW, "600", 28, 17, SANS), leftX, y + 168);
    ctx.fillStyle = INK;
    ctx.font = `700 30px ${SANS}`;
    ctx.fillText(fitText(ctx, a.substitute_teacher, colW, "700", 30, 17, SANS), rightX, y + 168);

    // thin arrow between the two names
    const ax = x + 34 + colW + 35, ay = y + 158;
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(ax - 14, ay); ctx.lineTo(ax + 14, ay);
    ctx.moveTo(ax + 6, ay - 8); ctx.lineTo(ax + 15, ay); ctx.lineTo(ax + 6, ay + 8);
    ctx.stroke();
    ctx.textAlign = "center";

    y += cardH + cardGap;
  });

  // Uncovered
  if (result.uncovered.length) {
    const bh = 84 + result.uncovered.length * 42;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, PAD, y, cardW, bh, 6, true, false);
    ctx.strokeStyle = RED; ctx.lineWidth = 1.5;
    roundRect(ctx, PAD, y, cardW, bh, 6, false, true);
    ctx.fillStyle = RED;
    ctx.textAlign = "center";
    ctx.font = `700 24px ${SANS}`;
    ctx.fillText(`${result.uncovered.length} period(s) still need a teacher`, W / 2, y + 48);
    ctx.fillStyle = INK;
    ctx.font = `500 21px ${SANS}`;
    result.uncovered.forEach((u, i) => {
      ctx.fillText(`Class ${u.class}  ·  Period ${u.period_number}  ·  ${u.subject}`, W / 2, y + 90 + i * 42);
    });
    y += bh + cardGap;
  }

  // Footer
  const fy = totalH - footerH + 20;
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(PAD, fy); ctx.lineTo(W - PAD, fy); ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = INK;
  ctx.font = `700 26px ${SERIF}`;
  ctx.fillText("Please reach your assigned class on time", W / 2, fy + 52);
  ctx.fillStyle = MUTED;
  ctx.font = `600 15px ${SANS}`;
  spaced("PRINCIPAL OFFICE   ·   GHS BABI KHEL", W / 2, fy + 88, 3);

  const link = document.createElement("a");
  const fnameSafe = (absentTeachers.join("_") || "substitutes").replace(/\s+/g, "_");
  link.download = `Substitutes_${fnameSafe}_${new Date().toISOString().slice(0, 10)}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

/** Canvas rounded-rect helper. */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  r: number, fill: boolean, stroke: boolean,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  if (fill) ctx.fill();
  if (stroke) ctx.stroke();
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBSTITUTE TEACHER DIALOG — mobile-friendly
// ─────────────────────────────────────────────────────────────────────────────
// A compact dialog that lets the admin:
//   1. Pick an absent teacher from the real Manage Teachers list.
//   2. Click "Assign Substitutes" — auto-assigns free teachers to every
//      class+period the absent teacher was supposed to teach today.
//   3. See a summary of assignments + uncovered periods.
//   4. Download a beautiful PNG image of the assignments for WhatsApp sharing.
//   5. Clear today's overrides if a mistake was made.
//
// Mobile-friendly: full-width buttons, large tap targets, no horizontal
// scrolling, stacks vertically on narrow screens.
// ─────────────────────────────────────────────────────────────────────────────
const SUB_BTN = "h-8 w-fit max-w-full gap-1.5 whitespace-nowrap rounded-[3px] px-3 text-[11px] font-semibold normal-case tracking-normal shadow-none inline-flex items-center justify-center";

function SubstituteTeacherDialog({
  teachers, allTimetableEntries, onClose,
}: {
  teachers: ReturnType<typeof useTeachers>["data"];
  allTimetableEntries: import("@/hooks/useTimetable").TimetableEntry[];
  onClose: () => void;
}) {
  // MULTI-SELECT: pick one or many absent teachers. Different free
  // teachers are auto-assigned to each absent teacher's periods.
  const [selectedTeachers, setSelectedTeachers] = useState<string[]>([]);
  const [result, setResult] = useState<SubstitutionResult | null>(null);
  const assignMutation = useAssignSubstitutes();
  const clearMutation = useClearTodayOverrides();
  const { data: todayOverrides = [] } = useTodayTimetableOverrides();

  const toggleTeacher = (name: string) => {
    setSelectedTeachers((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
    setResult(null);
  };

  const handleAssign = async () => {
    if (selectedTeachers.length === 0) {
      toast.error("Please select at least one absent teacher.");
      return;
    }
    setResult(null);
    const res = await assignMutation.mutateAsync({
      absentTeachers: selectedTeachers,
      teachers: teachers ?? [],
      allTimetableEntries,
      existingOverrides: todayOverrides,
    });
    setResult(res);
  };

  const handleDownloadImage = () => {
    if (!result || result.assigned.length === 0) {
      toast.error("No assignments to export.");
      return;
    }
    void exportSubstitutionImage(selectedTeachers, result);
    toast.success("PNG downloaded.");
  };

  const handleClear = async () => {
    await clearMutation.mutateAsync();
    setResult(null);
    setSelectedTeachers([]);
  };

  // Group result entries by absent teacher for the summary.
  const resultByOwner = useMemo(() => {
    if (!result) return null;
    const map = new Map<string, { assigned: typeof result.assigned; uncovered: typeof result.uncovered }>();
    for (const t of selectedTeachers) {
      map.set(t, { assigned: [], uncovered: [] });
    }
    for (const a of result.assigned) {
      const key = a.absent_teacher || "(unknown)";
      if (!map.has(key)) map.set(key, { assigned: [], uncovered: [] });
      map.get(key)!.assigned.push(a);
    }
    for (const u of result.uncovered) {
      const key = u.absent_teacher || "(unknown)";
      if (!map.has(key)) map.set(key, { assigned: [], uncovered: [] });
      map.get(key)!.uncovered.push(u);
    }
    return map;
  }, [result, selectedTeachers]);

  // Today's day name for the info note
  const todayName = new Date().toLocaleDateString("en-US", { weekday: "long" });
  const todayDateStr = new Date().toLocaleDateString("en-GB", {
    year: "numeric", month: "long", day: "numeric",
  });

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto rounded-md p-5 gap-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] bg-primary text-primary-foreground">
              <UserX className="h-4 w-4" />
            </span>
            Substitute Teacher — Today Only
          </DialogTitle>
          <DialogDescription className="sr-only">Select absent teachers and assign substitutes for today.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 mt-2">
          {/* ── Multi-select teacher picker ──
              Popover with a checkable list of teachers. Selected teachers
              show as removable chips. Works on mobile (the popover anchors
              to the trigger, scrollable list inside). */}
          <div>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  className="w-full justify-between rounded-[3px] font-normal h-auto min-h-9 py-1.5 text-sm"
                >
                  <span className="text-left flex-1 truncate">
                    {selectedTeachers.length === 0
                      ? "Select absent teacher(s)…"
                      : selectedTeachers.length === 1
                        ? selectedTeachers[0]
                        : `${selectedTeachers.length} teachers selected`}
                  </span>
                  <span className="ml-2 text-muted-foreground text-xs">▾</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] p-0 max-h-72 overflow-y-auto z-[200]"
                align="start"
              >
                <div className="p-1">
                  {(teachers ?? []).length === 0 && (
                    <p className="text-xs text-muted-foreground p-3">No teachers found.</p>
                  )}
                  {(teachers ?? []).map((t) => {
                    const checked = selectedTeachers.includes(t.full_name);
                    return (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => toggleTeacher(t.full_name)}
                        className="w-full flex items-center gap-2 px-2 py-2 rounded-md hover:bg-secondary text-left text-sm"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? "bg-primary border-primary text-primary-foreground"
                              : "border-border bg-background"
                          }`}
                          aria-hidden="true"
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="flex-1 truncate">
                          {t.full_name}
                          {t.subject && (
                            <span className="text-muted-foreground text-xs"> ({t.subject})</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selectedTeachers.length > 0 && (
                  <div className="border-t border-border p-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full text-xs h-7"
                      onClick={() => setSelectedTeachers([])}
                    >
                      Clear all
                    </Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>

            {/* Selected chips — visible feedback for what's picked */}
            {selectedTeachers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {selectedTeachers.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1 bg-primary/10 text-primary border border-primary/20 rounded-[3px] pl-2.5 pr-1 py-0.5 text-xs font-medium"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => toggleTeacher(name)}
                      className="p-0.5 rounded-full hover:bg-primary/20 transition-colors"
                      aria-label={`Remove ${name}`}
                    >
                      <XIcon className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* ── Action buttons — small, centred, rectangular ── */}
          <div className="flex w-full flex-col items-center justify-center gap-2">
            <Button
              onClick={handleAssign}
              disabled={selectedTeachers.length === 0 || assignMutation.isPending}
              className={SUB_BTN + " border-primary bg-primary text-primary-foreground hover:bg-primary/90"}
            >
              {assignMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
              Assign Substitutes for Today ({selectedTeachers.length})
            </Button>

            {result && result.assigned.length > 0 && (
              <Button
                onClick={handleDownloadImage}
                variant="outline"
                className={SUB_BTN + " border-primary/50 text-primary hover:bg-primary/10"}
              >
                <ImageIcon className="w-3.5 h-3.5" /> WhatsApp PNG
              </Button>
            )}

            {todayOverrides.length > 0 && (
              <Button
                onClick={handleClear}
                variant="outline"
                disabled={clearMutation.isPending}
                className={SUB_BTN + " border-destructive/40 text-destructive hover:bg-destructive/10"}
              >
                {clearMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Clear Today's Substitutes ({todayOverrides.length})
              </Button>
            )}
          </div>

          {/* ── Result summary — grouped by absent teacher ── */}
          {result && resultByOwner && (
            <div className="mt-2 space-y-3">
              {/* Overall summary tiles */}
              <div className="rounded-lg border border-border bg-secondary/30 p-3">
                <p className="text-xs font-semibold text-foreground mb-1">
                  Summary ({selectedTeachers.length} absent teacher{selectedTeachers.length === 1 ? "" : "s"})
                </p>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-md bg-emerald-50 dark:bg-emerald-950/30 p-2">
                    <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{result.assigned.length}</p>
                    <p className="text-[10px] text-muted-foreground">Covered</p>
                  </div>
                  <div className="rounded-md bg-red-50 dark:bg-red-950/30 p-2">
                    <p className="text-lg font-bold text-red-600 dark:text-red-400">{result.uncovered.length}</p>
                    <p className="text-[10px] text-muted-foreground">Uncovered</p>
                  </div>
                </div>
              </div>

              {/* Per-teacher breakdown */}
              {Array.from(resultByOwner.entries()).map(([owner, bucket]) => (
                <div key={owner} className="rounded-lg border border-border bg-card p-2.5">
                  <p className="text-xs font-bold text-foreground mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <UserX className="w-3.5 h-3.5 text-amber-500" />
                      {owner}
                    </span>
                    <span className="text-[10px] font-normal text-muted-foreground">
                      {bucket.assigned.length} covered · {bucket.uncovered.length} uncovered
                    </span>
                  </p>

                  {bucket.assigned.length > 0 ? (
                    <div className="space-y-1.5">
                      {bucket.assigned.map((a, i) => (
                        <div key={i} className="rounded-md border border-border p-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-foreground">
                              Class {a.class} · P{a.period_number}
                            </span>
                            <span className="text-[10px] text-muted-foreground">{a.subject}</span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">→ {a.substitute_teacher}</span>
                            <Badge
                              variant="outline"
                              className={`text-[9px] h-4 px-1 ${
                                a.reason === "subject-match"
                                  ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                                  : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                              }`}
                            >
                              {a.reason === "subject-match" ? "Subject Match" : "Free Period"}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic">No classes scheduled for today.</p>
                  )}

                  {bucket.uncovered.length > 0 && (
                    <div className="rounded-md border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 p-2 mt-1.5">
                      <p className="text-[11px] font-semibold text-red-700 dark:text-red-400 mb-1">
                        ⚠ Could not cover:
                      </p>
                      {bucket.uncovered.map((u, i) => (
                        <p key={i} className="text-[11px] text-red-600 dark:text-red-500">
                          • Class {u.class} P{u.period_number} ({u.subject}) — {u.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ── Today's existing overrides (if any) ── */}
          {!result && todayOverrides.length > 0 && (
            <div className="rounded-md border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/20 p-2">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1">
                ℹ {todayOverrides.length} substitute assignment(s) already active for today:
              </p>
              <div className="space-y-0.5 max-h-32 overflow-y-auto">
                {todayOverrides.slice(0, 8).map((o) => (
                  <p key={o.id} className="text-[10px] text-blue-600 dark:text-blue-500">
                    • Class {o.class} P{o.period_number} ({o.subject}): {o.substitute_teacher}
                  </p>
                ))}
                {todayOverrides.length > 8 && (
                  <p className="text-[10px] text-muted-foreground italic">...and {todayOverrides.length - 8} more</p>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="sm:justify-center">
          <Button variant="outline" onClick={onClose} className={SUB_BTN}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Admin Timetables Component ────────────────────────────────────────

const AdminTimetables = () => {
  const qc = useQueryClient();
  const [cls, setCls] = useState("6");
  const [grid, setGrid] = useState<Grid>({});
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPdfDialog, setShowPdfDialog] = useState(false);
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [clearTargets, setClearTargets] = useState<string[]>([]);
  const [clearing, setClearing] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showSubstituteDialog, setShowSubstituteDialog] = useState(false);
  const [conflictInfo, setConflictInfo] = useState<any>(null);
  const [conflictType, setConflictType] = useState<"teacher" | "room">("teacher");
  const [conflictCellKey, setConflictCellKey] = useState<string | null>(null);
  const [copyDayDialog, setCopyDayDialog] = useState<string | null>(null); // source day name, or null when closed
  const [copyDayTargets, setCopyDayTargets] = useState<string[]>([]);
  const [mobileDay, setMobileDay] = useState<string>("Monday"); // mobile shows one day at a time

  // ─── 2.1 Period Names from Supabase ─────────────────────────────────────
  const { data: settings } = useTimetableSettings(cls);
  const saveSettings = useSaveTimetableSettings();
  const [periodNames, setPeriodNames] = useState<Record<string, string>>(defaultPeriodNames());

  useEffect(() => {
    if (settings?.period_names) {
      setPeriodNames(settings.period_names as Record<string, string>);
    }
  }, [settings]);

  const handlePeriodNameChange = useCallback((periodNum: number, name: string) => {
    setPeriodNames((prev) => {
      const next = { ...prev, [periodNum]: name };
      // Debounced save to Supabase
      saveSettings.mutate({ classLevel: cls, periodNames: next });
      return next;
    });
  }, [cls, saveSettings]);

  // ─── Fetch timetable data ──────────────────────────────────────────────
  const queryKey = ["admin-timetable", cls];
  const { data: rows = [], isLoading, isPlaceholderData } = useQuery<TimetableRow[]>({
    queryKey,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.from("timetables").select("*").eq("class", cls);
      if (error) throw error;
      return (data ?? []) as TimetableRow[];
    },
  });

  // ─── All timetables (for conflict detection) ───────────────────────────
  const { data: allRows = [] } = useAllTimetables();

  // ─── Teachers (real list from Manage Teachers, replaces free-text typing) ──
  // includeInactive = true: the admin needs to see ALL teachers here (active
  // AND inactive) so they can assign anyone to a timetable slot. A teacher
  // might be marked inactive in Manage Teachers (e.g. temporarily on leave,
  // or the admin forgot to tick the "Active" switch when adding them).
  // Inactive teachers are shown greyed out in the dropdown below but are
  // still selectable. Public-facing pages (homepage, public Teachers page,
  // student dashboard) keep using useTeachers() without this flag, so they
  // only show active teachers to visitors/students.
  const { data: teachers = [] } = useTeachers(undefined, true);

  useEffect(() => {
    const g: Grid = {};
    periods.forEach((p) => days.forEach((d) => { g[`${p}-${d}`] = emptyCell(); }));
    rows.forEach((r) => {
      g[`${r.period_number}-${r.day}`] = {
        subject: r.subject, teacher: r.teacher || "", start_time: r.start_time || "",
        end_time: r.end_time || "", room: "", meet_link: (r as any).meet_link || "",
      };
    });
    setGrid(g);
  }, [rows]);

  const updateCell = useCallback((key: string, field: keyof CellData, value: string) => {
    setGrid((prev) => {
      const next = { ...prev, [key]: { ...prev[key], [field]: value } };
      // When a teacher is picked and the subject field is still empty,
      // auto-fill it from the teacher's profile (Manage Teachers → subject).
      // Never overwrites a subject the admin already typed/kept.
      if (field === "teacher" && !prev[key]?.subject?.trim()) {
        const t = teachers.find((tc) => tc.full_name === value);
        if (t?.subject) next[key] = { ...next[key], subject: t.subject };
      }
      return next;
    });
  }, [teachers]);

  // ─── 2.2 Real-time Conflict Detection ──────────────────────────────────
  const teacherConflicts = useMemo(() => {
    const conflicts: Record<string, { teacher: string; existingClass: string; existingSubject: string }[]> = {};
    // For each cell in grid, check if teacher is already assigned elsewhere
    periods.forEach((p) => {
      days.forEach((d) => {
        const key = `${p}-${d}`;
        const cell = grid[key];
        if (!cell?.teacher?.trim()) return;
        // Check against allRows (other classes)
        const matches = allRows.filter(
          (r) =>
            r.day === d &&
            r.period_number === p &&
            r.class !== cls &&
            (r.teacher || r.teacher_name || "").toLowerCase().trim() === cell.teacher.toLowerCase().trim()
        );
        if (matches.length) {
          if (!conflicts[key]) conflicts[key] = [];
          matches.forEach((m) => conflicts[key].push({
            teacher: cell.teacher,
            existingClass: m.class,
            existingSubject: m.subject,
          }));
        }
      });
    });
    return conflicts;
  }, [grid, allRows, cls]);

  const roomConflicts = useMemo(() => {
    const conflicts: Record<string, { room: string; existingClass: string; existingSubject: string }[]> = {};
    periods.forEach((p) => {
      days.forEach((d) => {
        const key = `${p}-${d}`;
        const cell = grid[key];
        if (!cell?.room?.trim()) return;
        const matches = allRows.filter(
          (r) => r.day === d && r.period_number === p && r.class !== cls && r.room?.toLowerCase().trim() === cell.room.toLowerCase().trim()
        );
        if (matches.length) {
          if (!conflicts[key]) conflicts[key] = [];
          matches.forEach((m) => conflicts[key].push({ room: cell.room, existingClass: m.class, existingSubject: m.subject }));
        }
      });
    });
    return conflicts;
  }, [grid, allRows, cls]);

  // ─── Busy-teacher lookup for the dropdown (Feature: prevent duplicate
  //     assignment at the point of selection, not just at save time) ──────
  // For a given day+period, returns a map of teacher full_name → which other
  // class already has them booked, so the dropdown can show "(busy — Class 7)"
  // next to that teacher's name and the admin never picks a conflict in the
  // first place.
  const getBusyTeachersFor = useCallback((day: string, periodNumber: number): Record<string, string> => {
    const busy: Record<string, string> = {};
    allRows
      .filter((r) => r.day === day && r.period_number === periodNumber && r.class !== cls)
      .forEach((r) => {
        const t = (r.teacher || r.teacher_name || "").trim();
        if (t) busy[t] = r.class;
      });
    return busy;
  }, [allRows, cls]);

  // ─── Save with conflict check ──────────────────────────────────────────
  const handleSave = async () => {
    // ── Pre-save validation: block save if any teacher is double-booked ──
    // teacherConflicts is a Record<cellKey, conflicts[]> computed from grid
    // + allRows (the other classes' timetables). If even one conflict exists
    // we refuse to save and surface a clear, actionable toast.
    const conflictKeys = Object.keys(teacherConflicts);
    if (conflictKeys.length > 0) {
      const first = teacherConflicts[conflictKeys[0]][0];
      // Decode the cellKey to a human-readable day + period
      const [periodNo, dayName] = conflictKeys[0].split("-");
      toast.error(
        `Cannot save: ${first.teacher} is already assigned to Class ${first.existingClass} ` +
        `(${first.existingSubject}) on ${dayName} Period ${periodNo}. ` +
        `Resolve all ${conflictKeys.length} conflict${conflictKeys.length > 1 ? "s" : ""} first.`,
        { duration: 6000 }
      );
      return;
    }

    setSaving(true);
    try {
      const inserts: Omit<TimetableRow, "id">[] = [];
      periods.forEach((p) => days.forEach((d) => {
        const cell = grid[`${p}-${d}`];
        if (cell?.subject) {
          inserts.push({
            class: cls, day: d, period_number: p, subject: cell.subject, teacher: cell.teacher,
            start_time: cell.start_time, end_time: cell.end_time, room: "", meet_link: cell.meet_link,
          });
        }
      }));

      // Delete existing rows for this class — CHECK the error this time.
      // The old code silently ignored delete failures, which masked RLS issues.
      const { error: delErr } = await supabase.from("timetables").delete().eq("class", cls);
      if (delErr) {
        // PGRST116 = "JSON object requested, but no rows matched" — harmless
        // here (nothing to delete). Any other error is a real problem.
        if (delErr.code !== "PGRST116") {
          toast.error(`Delete failed: ${delErr.message}`, { duration: 6000 });
          return;
        }
      }

      if (inserts.length) {
        const { error } = await supabase.from("timetables").insert(inserts);
        if (error) {
          // Surface the actual Postgres/PostgREST message so the user (and
          // we, debugging) can see e.g. "new row violates row-level security
          // policy" or "column \"teacher_name\" does not exist" instead of
          // the old opaque "Save failed".
          toast.error(`Save failed: ${error.message}`, { duration: 7000 });
          return;
        }
      }
      toast.success("Timetable saved!");
      qc.invalidateQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ["all-timetables"] });
    } catch (err) {
      // Catch network errors, supabase client errors, anything thrown.
      toast.error(err?.message || "Save failed — please try again.", { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!clearTargets.length) return;
    setClearing(true);
    try {
      for (const c of clearTargets) {
        const { error } = await supabase.from("timetables").delete().eq("class", c);
        if (error && error.code !== "PGRST116") throw new Error(`Class ${c}: ${error.message}`);
      }
      toast.success(`Cleared Class ${clearTargets.join(", ")}`);
      qc.invalidateQueries({ queryKey: ["admin-timetable"] });
      qc.invalidateQueries({ queryKey: ["all-timetables"] });
      setShowClearDialog(false);
    } catch (e: any) {
      toast.error(`Clear failed: ${e?.message || "unknown error"}`);
    } finally {
      setClearing(false);
    }
  };

  // ─── Copy one day's full schedule (all periods, this class) to other days ──
  // This is the "set up Monday once, then one click to apply the same
  // periods/teachers/rooms to Tuesday, Wednesday, etc." feature. Only touches
  // the current class's grid in memory — admin still clicks Save afterward,
  // so nothing is written to Supabase until they confirm. Conflict checks
  // (teacherConflicts/roomConflicts) automatically re-run against the updated
  // grid since they're derived via useMemo from `grid`.
  const handleCopyDayToOthers = (sourceDay: string, targetDays: string[]) => {
    if (!targetDays.length) return;
    setGrid((prev) => {
      const next = { ...prev };
      periods.forEach((p) => {
        const sourceCell = prev[`${p}-${sourceDay}`];
        targetDays.forEach((targetDay) => {
          next[`${p}-${targetDay}`] = sourceCell ? { ...sourceCell } : emptyCell();
        });
      });
      return next;
    });
    toast.success(`Copied ${sourceDay}'s schedule to ${targetDays.join(", ")}. Review conflicts, then click Save.`, { duration: 5000 });
    setCopyDayDialog(null);
    setCopyDayTargets([]);
  };

  // ─── Swap on conflict ─────────────────────────────────────────────────
  const handleConflictSwap = async () => {
    if (!conflictCellKey || !conflictInfo) return;
    // Clear the conflicting teacher/room from the other class entry
    const { day, period_number } = (() => {
      const [p, d] = conflictCellKey.split("-");
      return { day: d, period_number: parseInt(p) };
    })();

    // Find and clear the other class's entry
    const otherClass = conflictInfo.existing_class || conflictInfo.existingClass;
    const { data: otherRows } = await supabase
      .from("timetables")
      .select("id")
      .eq("class", otherClass)
      .eq("day", day)
      .eq("period_number", period_number);

    if (otherRows?.length) {
      const field = conflictType === "teacher" ? "teacher" : "room";
      await supabase.from("timetables").update({ [field]: null }).eq("id", otherRows[0].id);
      qc.invalidateQueries({ queryKey: ["all-timetables"] });
      toast.success(`Swapped ${conflictType} from Class ${otherClass}`);
    }
    setConflictInfo(null);
    setConflictCellKey(null);
  };

  if (isLoading) return <div className="space-y-3">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20 rounded-md" />)}</div>;

  const totalConflicts = Object.keys(teacherConflicts).length + Object.keys(roomConflicts).length;

  // Toolbar buttons: thin (h-8), small text, square-ish corners, never wrap.
  const toolBtn = "h-8 min-w-0 gap-1.5 whitespace-nowrap rounded-[3px] px-2.5 text-[11px] font-semibold uppercase tracking-wide shadow-none inline-flex items-center justify-center";
  const filledCount = periods.reduce((acc, p) => acc + days.filter((d) => grid[`${p}-${d}`]?.subject).length, 0);
  const totalSlots = periods.length * days.length;
  const btn = "h-9 min-w-0 gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold shadow-none";
  const pillBtn = (active = false) =>
    `h-8 px-4 rounded-full text-xs font-semibold whitespace-nowrap border transition-all ${
      active
        ? "bg-primary text-primary-foreground border-primary shadow-sm"
        : "bg-card text-muted-foreground border-border/70 hover:bg-secondary hover:text-foreground"
    }`;

  // Compact, reusable preview of one period cell.
  const renderCellSummary = (cell: CellData, compact = false) =>
    cell.subject ? (
      <div className={`flex flex-col ${compact ? "items-center text-center" : "items-start text-left"} gap-0.5 min-w-0 w-full`}>
        <p className="font-semibold text-xs text-foreground leading-tight truncate max-w-full">{cell.subject}</p>
        {cell.teacher && <p className="text-[10px] text-muted-foreground truncate max-w-full">{cell.teacher}</p>}
        {cell.start_time && (
          <p className="text-[10px] text-muted-foreground/90 truncate max-w-full">{fmt12(cell.start_time)} – {fmt12(cell.end_time)}</p>
        )}
      </div>
    ) : (
      <p className="text-[10px] text-muted-foreground/50 flex items-center gap-1"><Plus className="w-3 h-3" /> Add</p>
    );

  const renderConflictBadges = (key: string, d: string, p: number) => {
    const tConflict = teacherConflicts[key];
    const rConflict = roomConflicts[key];
    if (!tConflict?.length && !rConflict?.length) return null;
    return (
      <div className="flex flex-col gap-0.5 mb-1 max-w-full">
        {tConflict?.map((c, i) => (
          <Badge key={`t${i}`} variant="destructive" className="max-w-full truncate text-[9px] h-4 px-1.5 gap-0.5 cursor-pointer"
            onClick={(e) => { e.stopPropagation(); setConflictType("teacher"); setConflictInfo({ ...c, day: d, period_number: p }); setConflictCellKey(key); }}>
            <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> <span className="truncate">{c.teacher} → Cls {c.existingClass}</span>
          </Badge>
        ))}
        {rConflict?.map((c, i) => (
          <Badge key={`r${i}`} variant="destructive" className="max-w-full truncate text-[9px] h-4 px-1.5 gap-0.5 cursor-pointer"
            onClick={(e) => { e.stopPropagation(); setConflictType("room"); setConflictInfo({ ...c, day: d, period_number: p }); setConflictCellKey(key); }}>
            <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> <span className="truncate">{c.room} → Cls {c.existingClass}</span>
          </Badge>
        ))}
      </div>
    );
  };

  // Cell being edited (opened in a dialog so it works well on phones too)
  const editParts = editingCell ? editingCell.split("-") : null;
  const editP = editParts ? Number(editParts[0]) : 0;
  const editD = editParts ? editParts[1] : "";
  const editCell = editingCell ? grid[editingCell] || emptyCell() : emptyCell();

  return (
    <div className="space-y-4 pb-20 md:pb-0">
      {/* ─── Premium header ─────────────────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-2xl border border-border/60 bg-card p-3.5 shadow-sm sm:p-4">

        <div className="relative flex items-center gap-3 mb-3 border-b border-border/60 pb-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-md shadow-primary/20">
            <CalendarDays className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-heading font-bold leading-tight tracking-tight text-foreground sm:text-xl">Timetables</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug text-muted-foreground sm:text-sm">
              <span>Class {cls} · tap a period to edit</span>
              <span className="hidden sm:inline text-border">•</span>
              <span className="font-semibold text-foreground">{filledCount}/{totalSlots}</span> slots filled
            </p>
          </div>
          {totalConflicts > 0 && (
            <Badge variant="destructive" className="h-6 shrink-0 gap-1.5 rounded-[3px] px-2.5 text-[11px] font-semibold">
              <AlertTriangle className="w-3 h-3" /> {totalConflicts} Conflict{totalConflicts > 1 ? "s" : ""}
            </Badge>
          )}
        </div>

        {/* Action toolbar — thin, small, square-cornered buttons.
            Row 1: PDF · Substitute.   Row 2: Save · Rooms · Clear. */}
        <div className="relative space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <Button variant="outline" onClick={() => setShowPdfDialog(true)} className={`${toolBtn} sm:min-w-[120px]`}>
              <Download className="w-3.5 h-3.5 shrink-0" /> PDF
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowSubstituteDialog(true)}
              className={`${toolBtn} sm:min-w-[120px] border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50`}
            >
              <UserX className="w-3.5 h-3.5 shrink-0" /> Substitute
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            <Button
              onClick={handleSave}
              disabled={saving || isPlaceholderData}
              className={`${toolBtn} sm:min-w-[100px] border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
              title={Object.keys(teacherConflicts).length > 0 ? "Resolve all teacher conflicts before saving" : undefined}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Save className="w-3.5 h-3.5 shrink-0" />} Save
            </Button>
            <Button variant="outline" onClick={() => setShowImportDialog(true)} className={`${toolBtn} sm:min-w-[100px] !normal-case !tracking-normal !px-1.5 !text-[11px]`}>
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" /> Import/Sam
            </Button>
            <Button variant="outline" onClick={() => { setClearTargets([cls]); setShowClearDialog(true); }} className={`${toolBtn} sm:min-w-[100px] border-destructive/40 text-destructive hover:bg-destructive/10`}>
              <Trash2 className="w-3.5 h-3.5 shrink-0" /> Clear
            </Button>
          </div>
        </div>
      </div>

      {/* ─── Class selector — premium pill tabs ───────────────────────── */}
      <div className="-mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="inline-flex h-10 items-center gap-1 rounded-full border border-border/60 bg-muted/50 p-1">
          {classes.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCls(c)}
              className={pillBtn(cls === c)}
            >
              Class {c}
            </button>
          ))}
        </div>
      </div>

      {/* ─── MOBILE: one day at a time ──────────────────────────────────── */}
      <div className="md:hidden space-y-3">
        <div className="flex items-center gap-1.5">
          <div className="flex gap-1.5 overflow-x-auto scrollbar-none flex-1 -mx-1 px-1">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setMobileDay(d)}
                className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all ${
                  mobileDay === d
                    ? "bg-gradient-to-r from-primary to-primary-light text-primary-foreground border-primary shadow-sm"
                    : "bg-card text-muted-foreground border-border/70 hover:bg-secondary"
                }`}
              >
                {d.slice(0, 3)}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 rounded-full shadow-none shrink-0"
            title={`Copy ${mobileDay} to other days`}
            onClick={() => { setCopyDayDialog(mobileDay); setCopyDayTargets([]); }}
          >
            <Copy className="w-3.5 h-3.5" />
          </Button>
        </div>

        <div className="space-y-2">
          {periods.map((p) => {
            const key = `${p}-${mobileDay}`;
            const cell = grid[key] || emptyCell();
            const hasConflict = teacherConflicts[key]?.length || roomConflicts[key]?.length;
            return (
              <div
                key={key}
                onClick={() => setEditingCell(key)}
                className={`flex items-stretch rounded-2xl border overflow-hidden cursor-pointer transition ${
                  hasConflict
                    ? "border-red-300 bg-red-50 dark:bg-red-900/20 dark:border-red-700 shadow-[0_0_0_3px_hsl(0_74%_42%/0.06)]"
                    : cell.subject
                    ? `${getSubjectColor(cell.subject)} shadow-sm`
                    : "border-dashed border-border bg-card hover:border-primary/40"
                }`}
              >
                <div className="w-16 shrink-0 flex flex-col items-center justify-center bg-background/60 border-r border-border/60 px-1 py-2">
                  <span className="text-[9px] uppercase tracking-wide text-muted-foreground">Period</span>
                  <span className="text-base font-heading font-bold text-primary leading-none mt-0.5">{p}</span>
                </div>
                <div className="flex-1 min-w-0 p-3">
                  {renderConflictBadges(key, mobileDay, p)}
                  {cell.subject ? (
                    <div className="space-y-1">
                      <p className="font-semibold text-sm text-foreground truncate">{cell.subject}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        {cell.teacher && <span className="truncate">{cell.teacher}</span>}
                        {cell.start_time && <span>{fmt12(cell.start_time)} – {fmt12(cell.end_time)}</span>}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground/60 flex items-center gap-1 py-1"><Plus className="w-3.5 h-3.5" /> Tap to add {periodNames[p] || `Period ${p}`}</p>
                  )}
                </div>
                <div className="flex items-center pr-3 text-muted-foreground/60"><Pencil className="w-3.5 h-3.5" /></div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ─── DESKTOP: full weekly grid ──────────────────────────────────── */}
      <div className="hidden md:block rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border/60 bg-secondary/40 px-4 py-2.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary"><CalendarDays className="h-3 w-3" /></span>
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Weekly Schedule — Class {cls}</p>
          <span className="ml-auto text-[11px] font-medium text-muted-foreground">Click any cell to edit · click day name to copy</span>
        </div>
        <div className="overflow-x-auto admin-nav-scroll">
          <table className="w-full text-sm border-collapse min-w-[860px]">
            <thead>
              <tr className="bg-secondary/50">
                <th className="px-3 py-2.5 text-left text-[10px] uppercase tracking-wider font-bold text-muted-foreground w-32 border-b border-border">Period</th>
                {days.map((d) => (
                  <th key={d} className="px-2 py-2.5 text-center text-[10px] uppercase tracking-wider font-bold text-muted-foreground min-w-[125px] border-b border-l border-border">
                    <div className="flex items-center justify-center gap-1.5">
                      {d}
                      <button
                        type="button"
                        title={`Copy ${d}'s schedule to other days`}
                        onClick={() => { setCopyDayDialog(d); setCopyDayTargets([]); }}
                        className="text-muted-foreground/70 hover:text-primary transition-colors"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p}>
                  <td className="px-2 py-1.5 bg-secondary/30 border-b border-border">
                    <input
                      type="text"
                      value={periodNames[p] || `Period ${p}`}
                      onChange={(e) => handlePeriodNameChange(p, e.target.value)}
                      className="w-full bg-transparent text-xs font-semibold text-foreground border-none outline-none text-center"
                      placeholder={`Period ${p}`}
                    />
                  </td>
                  {days.map((d) => {
                    const key = `${p}-${d}`;
                    const cell = grid[key] || emptyCell();
                    const hasConflict = teacherConflicts[key]?.length || roomConflicts[key]?.length;
                    return (
                      <td
                        key={key}
                        onClick={() => setEditingCell(key)}
                        className={`p-1.5 border-b border-l border-border cursor-pointer transition-colors align-middle ${
                          hasConflict
                            ? "bg-red-50 dark:bg-red-900/20"
                            : cell.subject
                            ? getSubjectColor(cell.subject)
                            : "hover:bg-secondary/40"
                        }`}
                      >
                        {renderConflictBadges(key, d, p)}
                        <div className="min-h-[46px] flex items-center justify-center px-1">
                          {renderCellSummary(cell, true)}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── Period editor dialog ───────────────────────────────────────── */}
      {editingCell && (
        <Dialog open onOpenChange={(open) => { if (!open) setEditingCell(null); }}>
          <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto rounded-2xl p-5 gap-3">
            <DialogHeader>
              <DialogTitle className="text-base">{editD} · {periodNames[editP] || `Period ${editP}`}</DialogTitle>
              <DialogDescription className="text-xs">Class {cls}</DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input className="h-9 text-sm" placeholder="e.g. Mathematics" value={editCell.subject} onChange={(e) => updateCell(editingCell, "subject", e.target.value)} />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Teacher</Label>
                {(() => {
                  const busy = getBusyTeachersFor(editD, editP);
                  return (
                    <Select value={editCell.teacher || "__none__"} onValueChange={(v) => updateCell(editingCell, "teacher", v === "__none__" ? "" : v)}>
                      <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select teacher" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">— No teacher —</SelectItem>
                        {teachers.map((t) => {
                          const busyClass = busy[t.full_name];
                          const inactiveTag = t.is_active ? "" : " (inactive)";
                          return (
                            <SelectItem key={t.id} value={t.full_name} disabled={!!busyClass && t.full_name !== editCell.teacher}>
                              <span className={!t.is_active ? "opacity-50" : ""}>
                                {t.full_name}{t.subject ? ` (${t.subject})` : ""}{inactiveTag}{busyClass && t.full_name !== editCell.teacher ? ` — busy: Class ${busyClass}` : ""}
                              </span>
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Start</Label>
                  <Input type="time" className="h-9 text-sm" value={editCell.start_time} onChange={(e) => updateCell(editingCell, "start_time", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">End</Label>
                  <Input type="time" className="h-9 text-sm" value={editCell.end_time} onChange={(e) => updateCell(editingCell, "end_time", e.target.value)} />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Meet link <span className="text-muted-foreground">(optional)</span></Label>
                <Input placeholder="https://meet.google.com/..." value={editCell.meet_link} onChange={(e) => updateCell(editingCell, "meet_link", e.target.value)} className="h-9 text-sm" />
              </div>
            </div>

            <DialogFooter className="flex-row gap-2 sm:justify-between pt-1">
              <Button
                variant="outline"
                className={`${btn} flex items-center justify-center border-destructive/40 text-destructive hover:bg-destructive/10 flex-1 sm:flex-none`}
                onClick={() => {
                  (["subject", "teacher", "start_time", "end_time", "room", "meet_link"] as (keyof CellData)[]).forEach((f) => updateCell(editingCell, f, ""));
                  setEditingCell(null);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </Button>
              <Button className={`${btn} flex items-center justify-center bg-primary px-5 text-primary-foreground hover:bg-primary/90 flex-1 sm:flex-none`} onClick={() => setEditingCell(null)}>
                <Check className="w-3.5 h-3.5" /> Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ─── Copy Day → Other Days dialog ───────────────────────────────── */}
      {copyDayDialog && (
        <Dialog open onOpenChange={(open) => { if (!open) { setCopyDayDialog(null); setCopyDayTargets([]); } }}>
          <DialogContent className="max-w-md rounded-2xl p-5">
            <DialogHeader>
              <DialogTitle className="text-base">Copy {copyDayDialog}'s Schedule</DialogTitle>
              <DialogDescription className="text-xs">
                Applies all of Class {cls}'s {copyDayDialog} periods (subject, teacher, time, room) to the
                days you pick. This only updates the grid — click <strong>Save</strong> afterward to
                write it to the database.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-2 py-1">
              {days.filter((d) => d !== copyDayDialog).map((d) => {
                const active = copyDayTargets.includes(d);
                return (
                  <label key={d} className={`flex items-center gap-2 text-sm rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${active ? "border-primary/40 bg-primary/10" : "border-border hover:bg-secondary/50"}`}>
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`} aria-hidden>
                      {active && <Check className="w-3 h-3" />}
                    </span>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={active}
                      onChange={(e) => {
                        setCopyDayTargets((prev) =>
                          e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)
                        );
                      }}
                    />
                    {d}
                  </label>
                );
              })}
            </div>
            <DialogFooter className="flex-row gap-2 sm:justify-end">
              <Button variant="outline" className={`${btn} flex-1 sm:flex-none`} onClick={() => { setCopyDayDialog(null); setCopyDayTargets([]); }}>Cancel</Button>
              <Button
                className={`${btn} flex-1 bg-primary px-5 text-primary-foreground hover:bg-primary/90 sm:flex-none`}
                disabled={!copyDayTargets.length}
                onClick={() => handleCopyDayToOthers(copyDayDialog, copyDayTargets)}
              >
                Copy to {copyDayTargets.length || ""} day{copyDayTargets.length === 1 ? "" : "s"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {showClearDialog && (
        <Dialog open onOpenChange={(o) => { if (!o && !clearing) setShowClearDialog(false); }}>
          <DialogContent className="max-w-sm rounded-md p-5 gap-4">
            <DialogHeader>
              <DialogTitle className="text-base">Clear Timetable</DialogTitle>
              <DialogDescription className="text-xs">Select the classes to clear. This cannot be undone.</DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-2">
              {classes.map((c) => {
                const on = clearTargets.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setClearTargets((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-[3px] border text-xs font-semibold transition-colors ${on ? "border-destructive bg-destructive/10 text-destructive" : "border-border/70 text-muted-foreground hover:bg-secondary"}`}
                  >
                    <span className={`flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border ${on ? "border-destructive bg-destructive text-destructive-foreground" : "border-border"}`}>
                      {on && <Check className="h-2.5 w-2.5" />}
                    </span>
                    Class {c}th
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setClearTargets(clearTargets.length === classes.length ? [] : [...classes])}
                className="col-span-2 h-9 rounded-[3px] border border-border/70 text-xs font-semibold text-muted-foreground hover:bg-secondary"
              >
                {clearTargets.length === classes.length ? "Unselect All" : "Select All"}
              </button>
            </div>
            <DialogFooter className="flex-row justify-center gap-2 sm:justify-center">
              <Button variant="outline" disabled={clearing} onClick={() => setShowClearDialog(false)} className={`${RECT_BTN} min-w-[100px]`}>Cancel</Button>
              <Button disabled={clearing || !clearTargets.length} onClick={handleClear} className={`${RECT_BTN} min-w-[120px] bg-destructive text-destructive-foreground hover:bg-destructive/90`}>
                {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Clear ({clearTargets.length})
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {showPdfDialog && <TimetablePdfDialog allRows={allRows} onClose={() => setShowPdfDialog(false)} />}
      {showImportDialog && (
        <TimetableImportDialog
          teachers={teachers}
          allRows={allRows}
          onClose={() => setShowImportDialog(false)}
          onImported={() => {
            qc.invalidateQueries({ queryKey });
            qc.invalidateQueries({ queryKey: ["all-timetables"] });
          }}
        />
      )}
      {showSubstituteDialog && (
        <SubstituteTeacherDialog
          teachers={teachers}
          allTimetableEntries={allRows}
          onClose={() => setShowSubstituteDialog(false)}
        />
      )}
      {conflictInfo && (
        <ConflictDialog
          conflict={conflictInfo}
          type={conflictType}
          onSwap={handleConflictSwap}
          onCancel={() => { setConflictInfo(null); setConflictCellKey(null); }}
        />
      )}
    </div>
  );
};

export default AdminTimetables;

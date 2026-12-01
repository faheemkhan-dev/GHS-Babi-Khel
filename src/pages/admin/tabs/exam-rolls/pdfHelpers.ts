/**
 * pdfHelpers.ts — shared premium PDF building blocks for exam reports
 * (extracted from AdminExamRollNumbers.tsx; no behaviour change).
 */
import type { jsPDF } from "jspdf";
import { format as formatDateFns } from "date-fns";

// ── Shared premium PDF helpers (attendance reports) ──────────────────────────
export type RGB = [number, number, number];
export const PDF_INK: RGB = [0, 0, 0];
export const PDF_ACCENT: RGB = [0, 0, 0];
export const PDF_MUTED: RGB = [95, 95, 95];
export const PDF_LINE: RGB = [165, 165, 165];

export function safeFile(name: string): string {
  return name.replace(/[^\w\-. ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "report";
}

// ── Premium palette (same look as the Exam Seating "Absentee List" PDF) ─────
export const PDF_GREEN: RGB = [16, 64, 40];
export const PDF_GOLD: RGB = [176, 141, 62];
export const PDF_STRIPE: RGB = [248, 248, 245];
export const PDF_RULE: RGB = [214, 217, 212];
export const PDF_MARGIN = 14;
/** Bottom strip kept free on EVERY page so tables never touch the signatures/footer. */
export const PDF_SIG_RESERVE = 42;

/** Text with letter-spacing that still aligns correctly (jsPDF ignores charSpace when aligning). */
export function spacedText(doc: jsPDF, txt: string, x: number, y: number, cs: number, align: "left" | "center" | "right" = "left") {
  const tw = doc.getTextWidth(txt) + cs * Math.max(0, txt.length - 1);
  const x0 = align === "center" ? x - tw / 2 : align === "right" ? x - tw : x;
  doc.text(txt, x0, y, { charSpace: cs } as any);
}

/**
 * Centred green + gold masthead, then a centred report title.
 * `cover` makes everything larger (first page of the all-classes report).
 * Returns the Y position where content may start.
 */
export function pdfBrandHeader(doc: jsPDF, reportTitle: string, subtitle: string, cover = false): number {
  const W = doc.internal.pageSize.getWidth();
  const M = PDF_MARGIN;
  const k = cover ? 1.3 : 1;
  doc.setFont("times", "bold"); doc.setTextColor(...PDF_GREEN);
  const MAST = "GOVERNMENT HIGH SCHOOL BABI KHEL";
  let mfs = 19 * k;                       // shrink until it fits inside the margins
  doc.setFontSize(mfs);
  while (mfs > 12 && doc.getTextWidth(MAST) + 0.8 * (MAST.length - 1) > W - M * 2 - 10) { mfs -= 0.5; doc.setFontSize(mfs); }
  spacedText(doc, MAST, W / 2, 16 * k, 0.8, "center");
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5 * k); doc.setTextColor(...PDF_MUTED);
  spacedText(doc, "DISTRICT MOHMAND   ·   KHYBER PAKHTUNKHWA", W / 2, 16 * k + 5.5 * k, 1.3, "center");
  const ry = 16 * k + 9.5 * k;
  doc.setDrawColor(...PDF_GREEN); doc.setLineWidth(0.7); doc.line(M, ry, W - M, ry);
  doc.setDrawColor(...PDF_GOLD); doc.setLineWidth(0.25); doc.line(M, ry + 1.4, W - M, ry + 1.4);
  let y = ry + 10.5 * k;
  doc.setFont("times", "bold"); doc.setFontSize(14 * k); doc.setTextColor(28, 32, 30);
  doc.text(reportTitle, W / 2, y, { align: "center" });
  if (subtitle) {
    y += 6 * k;
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5 * k); doc.setTextColor(28, 32, 30);
    doc.text(subtitle, W / 2, y, { align: "center" });
  }
  return y + 5 * k;
}

/** Row of hairline boxes with green numbers. Returns the Y just below the boxes. */
export function pdfSummaryTiles(doc: jsPDF, y: number, tiles: { label: string; value: string; color?: RGB }[], margin = PDF_MARGIN, scale = 1): number {
  const W = doc.internal.pageSize.getWidth();
  const gap = 2;
  const tw = (W - margin * 2 - gap * (tiles.length - 1)) / tiles.length;
  const th = 14 * scale;
  tiles.forEach((t, i) => {
    const x = margin + i * (tw + gap);
    doc.setDrawColor(...PDF_RULE); doc.setLineWidth(0.25); doc.rect(x, y, tw, th);
    doc.setFont("times", "bold"); doc.setFontSize(13 * scale); doc.setTextColor(...PDF_GREEN);
    doc.text(t.value, x + tw / 2, y + 7 * scale, { align: "center" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(5.8 * scale); doc.setTextColor(...PDF_MUTED);
    spacedText(doc, t.label.toUpperCase(), x + tw / 2, y + 11.4 * scale, 0.8, "center");
  });
  return y + th + 6;
}

/** Footer on every page: gold rule, school name centred, "page / total" right. No timestamps. */
export function pdfFooters(doc: jsPDF, _label?: string) {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = PDF_MARGIN;
  const total = (doc as any).internal.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...PDF_GOLD); doc.setLineWidth(0.25); doc.line(M, H - 12, W - M, H - 12);
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); doc.setTextColor(...PDF_MUTED);
    spacedText(doc, "GHS BABI KHEL", W / 2, H - 7.5, 1.6, "center");
    doc.text(`${p} / ${total}`, W - M, H - 7.5, { align: "right" });
  }
}

/** Signature lines pinned to the bottom of the LAST page, long and evenly spaced. */
export function pdfSignatures(doc: jsPDF, _afterY: number, labels: string[]) {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = PDF_MARGIN;
  doc.setPage((doc as any).internal.getNumberOfPages());
  const sigY = H - 26;
  const colW = (W - M * 2) / labels.length;
  const lineW = Math.min(62, colW - 10);
  labels.forEach((l, i) => {
    const cx = M + i * colW + colW / 2;
    doc.setDrawColor(28, 32, 30); doc.setLineWidth(0.35);
    doc.line(cx - lineW / 2, sigY, cx + lineW / 2, sigY);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(28, 32, 30);
    doc.text(l, cx, sigY + 5.2, { align: "center" });
  });
}

// ── Countdown display component ──────────────────────────────────────────────

// ── Attendance overview tables (mobile-friendly PDFs) ───────────────────────
export type AttColumn = { key: string; subject: string; date: string };
export type AttStudent = { id: string; name: string; examRoll: string };
type AutoTableFn = typeof import("jspdf-autotable")["default"];

const SUBJECT_SHORT: Record<string, string> = {
  "Mathematics": "Maths", "General Science": "Gen. Science", "Computer Science": "Comp. Science",
  "Pakistan Studies": "Pak. Studies", "General Knowledge": "Gen. Knowledge",
};

/** Shared table look: green header, striped rows, everything centred. */
export const PDF_TABLE_BASE = {
  theme: "plain" as const,
  styles: { fontSize: 8.5, cellPadding: { top: 2.2, bottom: 2.2, left: 1.2, right: 1.2 }, halign: "center" as const, valign: "middle" as const, textColor: [28, 32, 30] as RGB, lineColor: PDF_RULE, lineWidth: 0.2, fillColor: [255, 255, 255] as RGB, overflow: "linebreak" as const, minCellHeight: 7.5 },
  headStyles: { fillColor: PDF_GREEN, textColor: [255, 255, 255] as RGB, fontStyle: "bold" as const, fontSize: 6.8, halign: "center" as const, valign: "middle" as const, lineColor: PDF_GREEN, minCellHeight: 9 },
  alternateRowStyles: { fillColor: PDF_STRIPE },
};

/** Portrait fits up to 7 papers legibly; more papers switch to landscape. */
export function attendanceOrientation(maxPapers: number): "portrait" | "landscape" {
  return maxPapers <= 7 ? "portrait" : "landscape";
}

export function sortColumns<T extends AttColumn>(cols: T[]): T[] {
  return [...cols].sort((a, b) => (a.date === b.date ? a.subject.localeCompare(b.subject) : a.date.localeCompare(b.date)));
}

export function computeAttendanceRows(
  students: AttStudent[], columns: AttColumn[], grid: Record<string, Record<string, string | undefined>>,
) {
  const sorted = [...students].sort((a, b) => String(a.examRoll).localeCompare(String(b.examRoll), undefined, { numeric: true }));
  const rows = sorted.map((st, i) => {
    const g = grid[st.id] || {};
    const marks = columns.map(c => g[c.key]);
    const present = marks.filter(m => m === "present").length;
    const absent = marks.filter(m => m === "absent").length;
    const leave = marks.filter(m => m === "leave").length;
    const marked = present + absent + leave;
    return { no: i + 1, st, marks, present, absent, leave, marked, pct: marked ? Math.round((present / marked) * 100) : 0 };
  });
  const present = rows.reduce((a, r) => a + r.present, 0);
  const absent = rows.reduce((a, r) => a + r.absent, 0);
  const marked = rows.reduce((a, r) => a + r.marked, 0);
  return { rows, present, absent, marked, pct: marked ? Math.round((present / marked) * 100) : 0 };
}

/**
 * One class's attendance grid: full width, every cell centred, green header
 * repeated on each page, bottom strip reserved for signatures + footer.
 * Returns the Y just below the table.
 */
export function drawAttendanceTable(
  doc: jsPDF, autoTable: AutoTableFn, startY: number,
  columns: AttColumn[], data: ReturnType<typeof computeAttendanceRows>,
  runningTitle: string,
): number {
  const W = doc.internal.pageSize.getWidth();
  const M = PDF_MARGIN;
  const usable = W - M * 2;
  const n = columns.length;
  const wNo = 8, wRoll = 17, wP = 9, wA = 9, wPct = 12;
  const fixedNoName = wNo + wRoll + wP + wA + wPct;
  const wName = Math.max(34, Math.min(52, usable - fixedNoName - n * 13));
  const subW = n ? (usable - fixedNoName - wName) / n : 0;
  const fmt = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? formatDateFns(new Date(d + "T00:00:00"), "dd MMM") : d);

  const head = [["#", "ROLL NO", "STUDENT NAME", ...columns.map(c => `${(SUBJECT_SHORT[c.subject] || c.subject).toUpperCase()}\n${fmt(c.date).toUpperCase()}`), "P", "A", "%"]];
  const body = data.rows.map(r => [
    String(r.no), String(r.st.examRoll), r.st.name,
    ...r.marks.map(m => (m === "present" ? "P" : m === "absent" ? "A" : m === "leave" ? "L" : "-")),
    String(r.present), String(r.absent), r.marked ? `${r.pct}%` : "-",
  ]);
  const first = 3, last = 3 + n - 1, nCols = head[0].length;

  autoTable(doc, {
    ...PDF_TABLE_BASE,
    startY, head, body,
    margin: { left: M, right: M, top: 16, bottom: PDF_SIG_RESERVE },
    tableWidth: usable,
    rowPageBreak: "avoid",
    showHead: "everyPage",
    columnStyles: {
      0: { cellWidth: wNo, textColor: PDF_MUTED },
      1: { cellWidth: wRoll, fontStyle: "bold" },
      2: { cellWidth: wName, fontStyle: "bold" },
      ...Object.fromEntries(columns.map((_, i) => [first + i, { cellWidth: subW }])),
      [nCols - 3]: { cellWidth: wP, fontStyle: "bold" },
      [nCols - 2]: { cellWidth: wA, fontStyle: "bold" },
      [nCols - 1]: { cellWidth: wPct, fontStyle: "bold" },
    },
    didParseCell: (d) => {
      if (d.section !== "body") return;
      const c = d.column.index;
      if (c >= first && c <= last) {
        const v = String(d.cell.raw);
        if (v === "A") { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [232, 232, 228]; }
        else if (v === "L") { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = [70, 70, 70]; }
        else if (v === "-") d.cell.styles.textColor = [150, 150, 150];
      }
    },
    didDrawPage: () => {
      const pg = (doc as any).internal.getCurrentPageInfo?.().pageNumber ?? 1;
      if (pg > 1) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...PDF_GREEN);
        doc.text("GOVERNMENT HIGH SCHOOL BABI KHEL", M, 9);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...PDF_MUTED);
        doc.text(runningTitle, W - M, 9, { align: "right" });
        doc.setDrawColor(...PDF_GOLD); doc.setLineWidth(0.3); doc.line(M, 11.5, W - M, 11.5);
      }
    },
  });
  return (doc as any).lastAutoTable?.finalY ?? startY;
}

/** Centred legend line. */
export function pdfLegend(doc: jsPDF, y: number) {
  const W = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...PDF_MUTED);
  doc.text("P = Present     A = Absent (shaded)     L = Leave     - = Not marked     % = Attendance", W / 2, y, { align: "center" });
}

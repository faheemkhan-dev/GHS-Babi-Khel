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

/** Plain black-and-white letterhead. Returns the Y position where content may start. */
export function pdfBrandHeader(doc: jsPDF, reportTitle: string, subtitle: string): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("GOVT. HIGH SCHOOL BABI KHEL", w / 2, 13, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_MUTED);
  doc.text("District Mohmand, Khyber Pakhtunkhwa", w / 2, 18.5, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  doc.text(reportTitle, w / 2, 25.5, { align: "center", charSpace: 0.4 } as any);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.7);
  doc.line(12, 29, w - 12, 29);
  doc.setLineWidth(0.2);
  doc.line(12, 30.3, w - 12, 30.3);
  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text(subtitle, w / 2, 36.5, { align: "center" });
    return 41;
  }
  return 36;
}

/** A row of rounded KPI tiles. Returns the Y position just below the tiles. */
export function pdfSummaryTiles(doc: jsPDF, y: number, tiles: { label: string; value: string; color?: RGB }[], margin = 12): number {
  const w = doc.internal.pageSize.getWidth();
  const gap = 4;
  const tw = (w - margin * 2 - gap * (tiles.length - 1)) / tiles.length;
  const th = 17;
  tiles.forEach((t, i) => {
    const x = margin + i * (tw + gap);
    doc.setDrawColor(...PDF_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, tw, th, 2, 2, "S");
    const c: RGB = [0, 0, 0];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...PDF_MUTED);
    doc.text(t.label.toUpperCase(), x + tw / 2, y + 6, { align: "center", charSpace: 0.3 } as any);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(...c);
    doc.text(t.value, x + tw / 2, y + 13.2, { align: "center" });
  });
  return y + th + 5;
}

/** Footer on every page: rule, school/report label, page x/y, generated stamp. */
export function pdfFooters(doc: jsPDF, label: string) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const total = (doc as any).internal.getNumberOfPages();
  const stamp = formatDateFns(new Date(), "dd MMM yyyy, hh:mm a");
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...PDF_LINE);
    doc.setLineWidth(0.3);
    doc.line(12, h - 12, w - 12, h - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...PDF_MUTED);
    doc.text(`GHS Babi Khel  ·  ${label}`, 12, h - 7.5);
    doc.text(`Generated ${stamp}`, w / 2, h - 7.5, { align: "center" });
    doc.text(`Page ${p} of ${total}`, w - 12, h - 7.5, { align: "right" });
  }
}

/** Signature block placed after the table; moves to a new page if there is no room. */
export function pdfSignatures(doc: jsPDF, afterY: number, labels: string[]) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  let y = afterY + 28;
  if (y > h - 24) { doc.addPage(); y = 50; }
  const margin = 18;
  const colW = (w - margin * 2) / labels.length;
  const lineW = Math.min(34, colW - 40);            // short lines, wide gaps between signers
  labels.forEach((l, i) => {
    const x0 = margin + i * colW + (colW - lineW) / 2;
    const x1 = x0 + lineW;
    doc.setDrawColor(90, 98, 115);
    doc.setLineWidth(0.35);
    doc.line(x0, y, x1, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_INK);
    doc.text(l, (x0 + x1) / 2, y + 4.5, { align: "center" });
  });
}

// ── Countdown display component ──────────────────────────────────────────────

// ── Attendance overview tables (mobile-friendly PDFs) ───────────────────────
export type AttColumn = { key: string; subject: string; date: string };
export type AttStudent = { id: string; name: string; examRoll: string };
type AutoTableFn = typeof import("jspdf-autotable")["default"];

const SUBJECT_SHORT: Record<string, string> = {
  "Mathematics": "Maths", "General Science": "Gen. Science", "Computer Science": "Comp. Science",
  "Pakistan Studies": "Pak. Studies", "General Knowledge": "Gen. Knowledge", "Mutalia Quran": "Mutalia Quran",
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
 * One class's attendance grid, full page width, left-aligned names, readable
 * font sizes. Header row repeats on every page. Returns the Y below the table.
 */
export function drawAttendanceTable(
  doc: jsPDF, autoTable: AutoTableFn, startY: number,
  columns: AttColumn[], data: ReturnType<typeof computeAttendanceRows>,
  runningTitle: string,
): number {
  const W = doc.internal.pageSize.getWidth();
  const M = 10;
  const usable = W - M * 2;
  const n = columns.length;
  const wNo = 8, wRoll = 17, wP = 9, wA = 9, wPct = 12;
  const fixedNoName = wNo + wRoll + wP + wA + wPct;
  const wName = Math.max(34, Math.min(52, usable - fixedNoName - n * 13));
  const subW = n ? (usable - fixedNoName - wName) / n : 0;
  const fmt = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? formatDateFns(new Date(d + "T00:00:00"), "dd MMM") : d);

  const head = [["#", "Roll No", "Student Name", ...columns.map(c => `${SUBJECT_SHORT[c.subject] || c.subject}\n${fmt(c.date)}`), "P", "A", "%"]];
  const body = data.rows.map(r => [
    String(r.no), String(r.st.examRoll), r.st.name,
    ...r.marks.map(m => (m === "present" ? "P" : m === "absent" ? "A" : m === "leave" ? "L" : "-")),
    String(r.present), String(r.absent), r.marked ? `${r.pct}%` : "-",
  ]);
  const first = 3, last = 3 + n - 1, nCols = head[0].length;

  autoTable(doc, {
    startY, head, body, theme: "grid",
    margin: { left: M, right: M, top: 16, bottom: 18 },
    tableWidth: usable,
    rowPageBreak: "avoid",
    showHead: "everyPage",
    styles: { fontSize: 9, cellPadding: { top: 2.1, bottom: 2.1, left: 1.2, right: 1.2 }, valign: "middle", halign: "center", textColor: [0, 0, 0], lineColor: [160, 160, 160], lineWidth: 0.2, overflow: "linebreak", minCellHeight: 7.5 },
    headStyles: { fillColor: [232, 232, 232], textColor: [0, 0, 0], fontStyle: "bold", fontSize: 7.2, cellPadding: 1.6, valign: "middle", halign: "center", lineColor: [110, 110, 110], lineWidth: 0.25 },
    columnStyles: {
      0: { cellWidth: wNo, textColor: [90, 90, 90] },
      1: { cellWidth: wRoll, fontStyle: "bold" },
      2: { cellWidth: wName, halign: "left", fontStyle: "bold", cellPadding: { top: 2.1, bottom: 2.1, left: 2, right: 1.2 } },
      ...Object.fromEntries(columns.map((_, i) => [first + i, { cellWidth: subW }])),
      [nCols - 3]: { cellWidth: wP, fontStyle: "bold" },
      [nCols - 2]: { cellWidth: wA, fontStyle: "bold" },
      [nCols - 1]: { cellWidth: wPct, fontStyle: "bold" },
    },
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index === 2) d.cell.styles.halign = "left";
      if (d.section !== "body") return;
      const c = d.column.index;
      if (c >= first && c <= last) {
        const v = String(d.cell.raw);
        if (v === "A") { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [222, 222, 222]; }
        else if (v === "L") { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = [70, 70, 70]; }
        else if (v === "-") d.cell.styles.textColor = [150, 150, 150];
      }
    },
    didDrawPage: () => {
      const pg = (doc as any).internal.getCurrentPageInfo?.().pageNumber ?? 1;
      if (pg > 1) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(0, 0, 0);
        doc.text("GOVT. HIGH SCHOOL BABI KHEL", M, 9);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...PDF_MUTED);
        doc.text(runningTitle, W - M, 9, { align: "right" });
        doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.4); doc.line(M, 11.5, W - M, 11.5);
      }
    },
  });
  return (doc as any).lastAutoTable?.finalY ?? startY;
}

export function pdfLegend(doc: jsPDF, y: number, x = 10) {
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...PDF_MUTED);
  doc.text("P = Present    A = Absent (shaded)    L = Leave    - = Not marked    % = Attendance", x, y);
}

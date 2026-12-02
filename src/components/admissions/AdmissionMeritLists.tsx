// src/components/admissions/AdmissionMeritLists.tsx — public "Merit Lists"
// section for the admission home (GHSS Ghallanai feature, High School
// adaptation: lists are per CLASS — no programs / quotas). Shows every
// published list as a card; a dialog reveals the ranked entries with a
// live "find yourself" search.
// ═══════════════════════════════════════════════════════════════════════════

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trophy, Loader2, Search, X, ListChecks, CalendarDays, FileText } from "lucide-react";
import { AdmButton as Button } from "@/components/admissions/AdmButton";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAdmissionMeritLists, useAdmissionMeritList } from "@/hooks/useAdmission";
import type { PublicMeritListRow } from "@/lib/admissionPayment";

function fmtDate(v: string | null | undefined): string {
  if (!v) return "—";
  try {
    return new Date(v).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return String(v);
  }
}

function MeritListDialog({ row, onClose }: { row: PublicMeritListRow | null; onClose: () => void }) {
  const { data } = useQuery({
    queryKey: ["admission-merit-list", row?.id],
    queryFn: async () => {
      if (!row) return null;
      const { fetchMeritListPublic } = await import("@/lib/admissionPayment");
      return fetchMeritListPublic(row.id);
    },
    enabled: !!row,
    staleTime: 60 * 1000,
  });
  const [q, setQ] = useState("");

  const entries = useMemo(() => {
    if (!data?.entries) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return data.entries;
    return data.entries.filter(
      (e) => e.name.toLowerCase().includes(needle) || e.reference_no.toLowerCase().includes(needle),
    );
  }, [data, q]);

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl w-[calc(100vw-1.5rem)] max-h-[85vh] overflow-y-auto rounded-2xl p-4 sm:p-6">
        {row ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-left flex items-start gap-2.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-none border-[1.5px] border-foreground bg-secondary text-foreground">
                  <Trophy className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-snug">{row.class_label} — Merit List #{row.list_no}</span>
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    Session {row.session_year ?? ""} · Government High School Babi Khel
                  </span>
                </span>
              </DialogTitle>
            </DialogHeader>

            {!data ? (
              <div className="py-10 text-center text-muted-foreground text-sm">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" /> Loading merit list…
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-border/60 bg-muted/30 p-2.5 text-center">
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Admission Start</p>
                    <p className="text-xs font-semibold mt-0.5">{fmtDate(data.list.admission_start_date)}</p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-muted/30 p-2.5 text-center">
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Join By</p>
                    <p className="text-xs font-semibold mt-0.5">{fmtDate(data.list.admission_last_date)}</p>
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)}
                    placeholder="Find yourself: Reference No. or name"
                    className="h-10 rounded-none border-[1.5px] border-foreground pl-9 text-sm" />
                  {q && (
                    <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-none border border-foreground bg-white px-2.5 py-1 font-bold text-[#232323]">
                    {data.listed_count} Merit Listed
                  </span>
                  {data.not_listed_count > 0 && (
                    <span className="rounded-full border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900 px-2.5 py-1 font-bold text-red-600 dark:text-red-300">
                      {data.not_listed_count} Not Merit Listed
                      {data.list.show_not_listed === false ? " (names not published)" : ""}
                    </span>
                  )}
                </div>

                {/* Mobile: cards */}
                <div className="md:hidden space-y-2">
                  {entries.map((e) => (
                    <div key={e.position} className={`rounded-xl border p-3 text-center ${e.is_listed ? "border-border/60 bg-card" : "border-red-200 bg-red-50/50 dark:bg-red-950/20 dark:border-red-900"}`}>
                      <p className="text-[10px] text-muted-foreground font-bold">#{e.position}</p>
                      <p className="text-sm font-bold leading-snug">{e.name}</p>
                      {e.father_name && <p className="text-[11px] text-muted-foreground">S/O {e.father_name}</p>}
                      <p className="text-[11px] font-mono text-foreground mt-0.5">{e.reference_no}</p>
                      <p className="text-[11px] text-muted-foreground mt-1">
        {e.previous_marks || "—"}{e.marks_pct != null ? ` · ${Number(e.marks_pct).toFixed(2)}%` : ""}
                      </p>
                      {e.remarks && (
                        <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${e.is_listed ? "bg-muted text-muted-foreground" : "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300"}`}>
                          {e.remarks}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop: table */}
                <div className="hidden md:block overflow-x-auto rounded-xl border border-border/60">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/60 text-left">
                        {["#", "Reference No.", "Name", "Father Name", "Marks", "%", "Remarks"].map((h, i) => (
                          <th key={h} className={`px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground whitespace-nowrap ${i >= 5 ? "text-right" : ""}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {entries.map((e) => (
                        <tr key={e.position} className={!e.is_listed ? "bg-red-50/60 dark:bg-red-950/20" : ""}>
                          <td className="px-3 py-2 font-bold tabular-nums">{e.position}</td>
                          <td className="px-3 py-2 font-mono text-xs">{e.reference_no}</td>
                          <td className="px-3 py-2 font-medium">{e.name}</td>
                          <td className="px-3 py-2 text-muted-foreground">{e.father_name || "—"}</td>
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{e.previous_marks || "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{e.marks_pct != null ? Number(e.marks_pct).toFixed(2) : "—"}</td>
                          <td className="px-3 py-2 text-right">
                            {e.is_listed ? (
                              <span className="text-muted-foreground text-xs">{e.remarks || "—"}</span>
                            ) : (
                              <span className="rounded-full bg-red-100 dark:bg-red-950/50 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300">Not Merit Listed</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data.list.instructions && (
                  <div className="rounded-xl border border-foreground/30 bg-secondary p-3">
                    <p className="text-xs font-bold flex items-center gap-1.5 mb-1.5">
                      <FileText className="w-3.5 h-3.5 text-foreground" /> Instructions
                    </p>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-muted-foreground leading-relaxed">
                      {data.list.instructions.split(/\n+/).filter(Boolean).map((l, i) => <li key={i}>{l.replace(/^\d+\.\s*/, "")}</li>)}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default function AdmissionMeritLists() {
  const { data: rows, isLoading } = useAdmissionMeritLists();
  const [selected, setSelected] = useState<PublicMeritListRow | null>(null);

  return (
    <section id="merit-lists" className="scroll-mt-24">
      {/* centred title — no subtitle sentence */}
      <div className="mb-5 text-center">
        <h2 className="text-[1.7rem] font-bold leading-tight text-foreground sm:text-3xl" style={{ fontFamily: "var(--font-luxe, var(--font-display))" }}>
          Admission Merit Lists
        </h2>
        <div aria-hidden className="mx-auto mt-2 h-[3px] w-12 bg-foreground" />
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[...Array(2)].map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
      ) : !rows || rows.length === 0 ? (
        <div className="rounded-[28px] border-[1.5px] border-foreground bg-card px-5 py-9 text-center shadow-[2px_3px_0_hsl(var(--foreground))]">
          <Trophy className="mx-auto mb-4 h-14 w-14 text-muted-foreground/40" strokeWidth={1.4} />
          <p className="text-[15px] font-bold leading-snug text-foreground">No merit list has been published yet.</p>
          <p className="mx-auto mt-1.5 max-w-xs text-[13px] leading-relaxed text-muted-foreground">
            Merit lists appear here as soon as the school publishes them after the admission deadline.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-col gap-2.5 rounded-2xl border-[1.5px] border-foreground bg-card p-4 shadow-[2px_3px_0_hsl(var(--foreground))]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[15px] font-bold" style={{ fontFamily: "var(--font-luxe, var(--font-display))" }}>{r.class_label}</p>
                <span className="rounded-none border border-foreground bg-secondary px-2.5 py-0.5 text-[10px] font-bold text-[#232323]">List #{r.list_no}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-none border border-foreground bg-white px-2 py-0.5 text-[10px] font-bold text-[#232323]">
                  {r.listed_count} Merit Listed
                </span>
                {r.not_listed_count > 0 && (
                  <span className="rounded-full border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-300">
                    {r.not_listed_count} Not Listed
                  </span>
                )}
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <CalendarDays className="h-3 w-3 shrink-0" />
                Published {fmtDate(r.published_at)}{r.admission_last_date ? ` · Join by ${fmtDate(r.admission_last_date)}` : ""}
              </p>
              <div className="flex justify-center">
                <Button size="sm" onClick={() => setSelected(r)}
                  className="h-8 min-w-[10rem] gap-1.5 px-6 text-xs font-bold">
                  <ListChecks className="h-3.5 w-3.5" /> View Merit List
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <MeritListDialog row={selected} onClose={() => setSelected(null)} />
    </section>
  );
}

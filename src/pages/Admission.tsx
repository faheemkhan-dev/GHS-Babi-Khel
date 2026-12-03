import { lazy, Suspense, useState, useCallback, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Search, ChevronRight, ChevronLeft, Loader2, AlertCircle, User, BookOpen, Download, Shield, XCircle, MapPin, Phone, GraduationCap, TrendingUp, Calendar, Send, Eye, Edit3, Save, Trash2, Info, X, Briefcase, FileText, FileDown, BadgeCheck, LayoutDashboard, ArrowRight } from "lucide-react";
import PageLayout from "@/components/layout/PageLayout";
import { AdmButton as Button } from "@/components/admissions/AdmButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import {
  useAdmissionSettings, useTrackAdmission,
  submitAdmission,
} from "@/hooks/useAdmission";
import { AdmissionType } from "@/hooks/useAdmission";
import { useSchoolSettings } from "@/hooks/useSchoolSettings";
import { supabasePublic } from "@/lib/supabase";
import toast from "react-hot-toast";
import { PushOptIn } from "@/components/shared/PushOptIn";
import { useQuery } from "@tanstack/react-query";
import AdmissionHome from "@/components/admissions/AdmissionHome";
import TrackPanel from "@/components/admissions/TrackPanel";
import AdmissionReviewTable from "@/components/admissions/AdmissionReviewTable";
import {
  setAdmissionSession, hasAdmissionSession, ADMISSION_SESSION_EVENT,
} from "@/lib/admissionSession";
import { ensurePaymentReference, formatDeadline } from "@/lib/admissionPayment";
import { checkAgeForClass, migrationAllowedForClass, digitsOnly, MARKS_RE, MIGRATION_CLASSES } from "@/lib/admissionRules";
import TurnstileWidget, { type TurnstileHandle } from "@/components/shared/TurnstileWidget";
import { turnstileEnabled, verifyTurnstile } from "@/lib/turnstile";
const TrackResult = lazy(() => import("@/components/admissions/TrackResult"));
const ClassesAndSeats = lazy(() => import("@/components/admissions/ClassesAndSeats"));
const AdmissionMeritLists = lazy(() => import("@/components/admissions/AdmissionMeritLists"));
const FeePaymentPanel = lazy(() => import("@/components/admissions/FeePaymentPanel"));

type View = "home" | "apply" | "track" | "success" | "eligibility";



// ── Visual Progress Stepper — slim numbered row ───────────────────────────────
function StepStepper({ step, totalSteps }: { step: number; totalSteps: number }) {
  const stepLabels = ["Student", "Academic", "Review"].slice(0, totalSteps);
  return (
    <div className="mb-3 rounded-xl border-[1.5px] border-foreground bg-card px-3 py-2.5 shadow-[2px_3px_0_hsl(var(--foreground))]">
      <ol className="flex items-center" aria-label="Application progress">
        {stepLabels.map((label, i) => {
          const n = i + 1;
          const isActive = n === step;
          const isDone = n < step;
          return (
            <li key={label} className={`flex items-center ${i < stepLabels.length - 1 ? "flex-1" : ""}`}>
              <span className="flex items-center gap-1.5">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                    isDone
                      ? "border border-foreground bg-gold text-gold-ink"
                      : isActive
                      ? "bg-foreground text-background"
                      : "border border-foreground/30 bg-muted text-muted-foreground"
                  }`}
                >
                  {isDone ? "✓" : n}
                </span>
                <span className={`whitespace-nowrap text-[11.5px] ${isActive ? "font-bold text-foreground" : "font-medium text-muted-foreground"}`}>{label}</span>
              </span>
              {i < stepLabels.length - 1 && (
                <span className={`mx-2 h-px flex-1 ${isDone ? "bg-foreground/70" : "bg-border"}`} aria-hidden />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Slim card header used by every step: serif title + light subtitle + "n / 3" pill. */
function StepHeader({ title, sub, step }: { title: string; sub: string; step: number }) {
  return (
    <div className="-mx-4 -mt-4 mb-1 flex items-center justify-between gap-3 border-b-[1.5px] border-foreground bg-secondary/60 px-4 py-2.5">
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-bold leading-tight text-foreground" style={{ fontFamily: "var(--font-luxe, var(--font-display))" }}>{title}</h2>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</p>
      </div>
      <span className="shrink-0 rounded-none border-[1.5px] border-foreground bg-white px-2.5 py-0.5 text-[10px] font-bold tabular-nums text-[#232323]">{step} / 3</span>
    </div>
  );
}

// ── Tooltip wrapper ───────────────────────────────────────────────────────────
function FieldTooltip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex ml-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="w-3.5 h-3.5 rounded-none border border-foreground/40 bg-white text-[#232323] flex items-center justify-center hover:bg-secondary transition-colors"
      >
        <Info className="w-2 h-2" />
      </button>
      {open && (
        <div className="absolute z-50 top-6 left-0 bg-popover border border-border rounded-lg shadow-lg p-2 text-[11px] text-popover-foreground max-w-[200px] whitespace-normal">
          {text}
        </div>
      )}
    </span>
  );
}

// ── Save/Load draft from localStorage ─────────────────────────────────────────
const DRAFT_KEY = "ghs_admission_draft";
function saveDraft(form: any) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, savedAt: Date.now() })); } catch { /* intentional */ }
}
function loadDraft(): any | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (Date.now() - d.savedAt > 7 * 24 * 60 * 60 * 1000) { localStorage.removeItem(DRAFT_KEY); return null; }
    return d.form;
  } catch { return null; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* intentional */ } }

/* ══ MAIN PAGE ══════════════════════════════════════════════════════════════ */
const Admission = () => {
  const { data: settings } = useAdmissionSettings();
  const { data: school }   = useSchoolSettings();

  const isEffectivelyOpen = (() => {
    if (!settings?.is_open) return false;
    if (!settings.last_date) return true;
    return new Date(settings.last_date) >= new Date(new Date().toDateString());
  })();

  // Format session year as "2026-27" style from stored value like "2026"
  const displaySessionYear = useMemo(() => {
    const raw = settings?.session_year || String(new Date().getFullYear() + 1);
    // If it's a 4-digit year like "2026", convert to "2026-27" format
    if (/^\d{4}$/.test(raw)) {
      return `${raw}-${String(parseInt(raw) + 1).slice(-2)}`;
    }
    return raw;
  }, [settings?.session_year]);

  const nextOpeningNote = (() => {
    if (isEffectivelyOpen) return null;
    const today = new Date(new Date().toDateString());
    if (settings?.open_date && new Date(settings.open_date) > today) {
      try { return `Next session opens ${new Date(settings.open_date).toLocaleDateString("en-PK", { day: "numeric", month: "long", year: "numeric" })}.`; } catch { return null; }
    }
    return `Applications are not being accepted at this time. Please check back later.`;
  })();

  // Deep-link support for SPA navigation: the homepage's "My Tracking" CTA
  // navigates here with router state { view: "track" } instead of forcing a
  // full page reload, so the visitor lands directly in the tracking view.
  // BUG FIX: "eligibility" used to be accepted by this initializer but has
  // NO render branch below — a deep link carrying it rendered a permanently
  // BLANK content area (looked like a crashed page). The apply flow IS the
  // eligibility check, so it now maps to "apply".
  const location = useLocation();
  const navigate = useNavigate();
  const [view, setView]           = useState<View>(
    (() => {
      const state = location.state as { view?: View } | null;
      const v = state?.view;
      return v === "track" ? "track"
        : v === "apply" || v === "eligibility" ? "apply"
        : "home";
    })()
  );
  const [step, setStep]           = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [referenceNo, setReferenceNo] = useState("");
  const [trackQuery, setTrackQuery]   = useState<string>(() => {
    const state = location.state as { query?: string } | null;
    return state?.query ?? "";
  });
  const [doTrack, setDoTrack]         = useState<boolean>(() => {
    const state = location.state as { view?: string; query?: string } | null;
    return !!(state?.view === "track" && state?.query);
  });
  const [downloading, setDownloading] = useState<string | null>(null);

  // ── Processing-fee payment state (success view) ──────────────────────────
  const [paymentRef, setPaymentRef]   = useState<string | null>(null);
  const [payBefore, setPayBefore]     = useState<string | null>(null);
  const [pdfBusy, setPdfBusy]         = useState<string | null>(null);
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // ── Applicant session (GHSS portal model) ────────────────────────────────
  // While a session is saved on this device the home hero CTA becomes
  // "My Application" → /admission/portal, exactly like GHSS Ghallanai.
  const [hasSession, setHasSession] = useState(() => hasAdmissionSession());
  useEffect(() => {
    const onChange = () => setHasSession(hasAdmissionSession());
    window.addEventListener(ADMISSION_SESSION_EVENT, onChange);
    return () => window.removeEventListener(ADMISSION_SESSION_EVENT, onChange);
  }, []);

  // ── Track ────────────────────────────────────────────────────────────────
  const trackEnabled = doTrack && trackQuery.length >= 5;
  const { data: trackResults, isFetching: trackLoading } = useTrackAdmission(trackEnabled ? trackQuery : "");

  const defaultForm = {
    full_name: "", father_name: "", date_of_birth: "", b_form_no: "",
    contact_number: "", whatsapp_number: "", home_address: "", gender: "",
    applying_class: "", admission_type: "fresh" as AdmissionType,
    previous_school: "", previous_class: "", previous_marks: "", year_of_passing: "",
    father_cnic: "", occupation: "",
    // Board-compliance fields (migration 22): asked for class 9/10
    previous_board: "", board_enrollment_no: "", board_roll_no: "", previous_result: "",
    slc_no: "", slc_date: "", migration_cert_no: "",
    previously_enrolled: "" as "" | "yes" | "no",
  };

  const [form, setForm] = useState(() => {
    const draft = loadDraft();
    return draft || defaultForm;
  });
  const [hasDraft, setHasDraft] = useState(() => !!loadDraft());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const isMigration = form.admission_type === "migration";

  // ── Math CAPTCHA ─────────────────────────────────────────────────────────
  // Harder than plain single-digit addition: two-digit numbers combined with
  // a randomly chosen operator (+, -, ×), so the answer isn't guessable at a glance.
  const [captchaQ, setCaptchaQ] = useState<{ a: number; b: number; op: "+" | "-" | "×" }>({ a: 0, b: 0, op: "+" });
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaError, setCaptchaError] = useState(false);
  // Cloudflare Turnstile (replaces the math question when a site key exists).
  const [tsToken, setTsToken] = useState<string | null>(null);
  const tsRef = useRef<TurnstileHandle>(null);

  const captchaAnswer = (a: number, b: number, op: "+" | "-" | "×") =>
    op === "+" ? a + b : op === "-" ? a - b : a * b;

  const newCaptcha = useCallback(() => {
    const ops: Array<"+" | "-" | "×"> = ["+", "-", "×"];
    const op = ops[Math.floor(Math.random() * ops.length)];
    let a: number, b: number;
    if (op === "×") {
      // Keep multiplication in a friendly-but-nontrivial range (2–12)
      a = Math.floor(Math.random() * 11) + 2;
      b = Math.floor(Math.random() * 11) + 2;
    } else if (op === "-") {
      // Ensure a non-negative, two-digit-scale result
      a = Math.floor(Math.random() * 41) + 20; // 20–60
      b = Math.floor(Math.random() * 20) + 1;  // 1–20
    } else {
      a = Math.floor(Math.random() * 41) + 10; // 10–50
      b = Math.floor(Math.random() * 41) + 10; // 10–50
    }
    setCaptchaQ({ a, b, op });
    setCaptchaInput("");
    setCaptchaError(false);
  }, []);

  useEffect(() => { if (step === 3) newCaptcha(); }, [step, newCaptcha]);

  // ── Admin-uploaded admission documents ───────────────────────────────────
  // Not needed for first paint: fetched after the page is idle, cached for
  // 10 minutes, and shared across visits by react-query.
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) { const id = w.requestIdleCallback(() => setIdle(true), { timeout: 2500 }); return () => (window as any).cancelIdleCallback?.(id); }
    const t = window.setTimeout(() => setIdle(true), 1200);
    return () => window.clearTimeout(t);
  }, []);
  const { data: libFiles = {} } = useQuery<Record<string, { url: string; id: string }>>({
    queryKey: ["admission-files"],
    enabled: idle,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabasePublic.from("library_files").select("id, title, file_url").ilike("category", "Admission");
      const map: Record<string, { url: string; id: string }> = {};
      for (const f of data ?? []) {
        const t = (f.title || "").toLowerCase();
        if (t.includes("prospectus")) map.prospectus = { url: f.file_url, id: f.id };
        else if (t.includes("fee")) map.fee_structure = { url: f.file_url, id: f.id };
        else if (t.includes("migration")) map.migration_template = { url: f.file_url, id: f.id };
        else if (t.includes("rule")) map.rules = { url: f.file_url, id: f.id };
      }
      return map;
    },
  });

  // ── Downloads: the heavy document module loads on first tap ─────────────
  const runDownload = useCallback(async (key: string, fn: (m: typeof import("@/lib/admissionDocs")) => void | Promise<void>) => {
    setDownloading(key);
    try { await fn(await import("@/lib/admissionDocs")); }
    catch (err: any) { toast.error(`Failed to download: ${err?.message || "Please try again"}`); }
    finally { setDownloading(null); }
  }, []);

  const generateAndDownload = useCallback((key: string) =>
    runDownload(key, (m) => {
      const item = m.DOWNLOAD_ITEMS.find((d) => d.key === key);
      if (item) return m.downloadAdmissionDoc(item, libFiles[key], school);
    }), [runDownload, libFiles, school]);

  const downloadAll = useCallback(() => {
    ["prospectus", "fee_structure", "migration_template", "rules"].forEach((k) => generateAndDownload(k));
  }, [generateAndDownload]);

  const generateEmptyForm = useCallback(() => runDownload("empty_form", (m) => m.generateEmptyForm(school)), [runDownload, school]);
  const generateFilledForm = useCallback(() => runDownload("filled_form", (m) => m.generateFilledForm(school, form)), [runDownload, school, form]);

  // ── Success-view PDFs (GHSS-style challan + application form) ────────────
  const successPdfInput = useCallback(() => ({
    referenceNo,
    name: form.full_name,
    fatherName: form.father_name,
    bFormNo: (form.b_form_no || "").replace(/[^0-9]/g, ""),
    applyingClass: form.applying_class,
    admissionType: form.admission_type || "fresh",
    processingFee: Number(settings?.processing_fee ?? 0),
    // real deadline from the payment reference (settings.last_date 23:59);
    // the PDFs print a readable fallback only when it is not available yet
    deadline: payBefore ?? settings?.last_date ?? null,
    paymentAccounts: (settings?.payment_accounts ?? []) as any[],
    sessionYear: settings?.session_year ?? null,
    appliedOn: new Date().toISOString(),
  }), [referenceNo, form, settings, payBefore]);

  const downloadSuccessPdf = useCallback(async (kind: "challan" | "application") => {
    if (!referenceNo) return;
    setPdfBusy(kind);
    try {
      const m = await import("@/lib/admissionPdf");
      if (kind === "application") {
        await m.downloadApplicationForm({
          ...successPdfInput(),
          paymentStatus: "pending",
          paymentReference: paymentRef,
          gender: form.gender,
          dateOfBirth: form.date_of_birth || null,
          contactNumber: form.contact_number,
          whatsappNumber: form.whatsapp_number || null,
          homeAddress: form.home_address || null,
          fatherCnic: form.father_cnic || null,
          occupation: form.occupation || null,
          previousSchool: form.previous_school || null,
          previousClass: form.previous_class || null,
          previousMarks: form.previous_marks || null,
          yearOfPassing: form.year_of_passing || null,
        });
      } else {
        let ref = paymentRef;
        if (!ref) {
          const { ensurePaymentReference } = await import("@/lib/admissionPayment");
          const res = await ensurePaymentReference(referenceNo, (form.b_form_no || "").replace(/[^0-9]/g, ""));
          if (!res.ok) { toast.error(res.error || "Could not create the payment reference."); return; }
          ref = res.payment_reference ?? null;
          if (ref) setPaymentRef(ref);
        }
        await m.downloadFeeChallan({ ...successPdfInput(), paymentReference: ref });
      }
    } catch (e: any) {
      toast.error(`Could not build the PDF: ${e?.message || "try again"}`);
    } finally { setPdfBusy(null); }
  }, [referenceNo, paymentRef, form, settings, successPdfInput]);

  // ── Save draft on form change ───────────────────────────────────────────
  useEffect(() => {
    const hasContent = Object.values(form).some(v => v && v !== "fresh");
    if (hasContent && view === "apply") { saveDraft(form); setHasDraft(true); }
  }, [form, view]);






  // ── Input masks: block extra / wrong characters while typing ────────────
  // CNIC & B-Form: digits only, auto-formatted XXXXX-XXXXXXX-X (max 13 digits)
  // Mobile: digits only, auto-formatted 03XX-XXXXXXX (max 11 digits)
  // Year: digits only, max 4. Names: letters/spaces only.
  const maskInput = (id: string, raw: string): string => {
    switch (id) {
      case "b_form_no":
      case "father_cnic": {
        const d = raw.replace(/\D/g, "").slice(0, 13);
        if (d.length <= 5) return d;
        if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
        return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
      }
      case "contact_number":
      case "whatsapp_number": {
        const d = raw.replace(/\D/g, "").slice(0, 11);
        return d.length <= 4 ? d : `${d.slice(0, 4)}-${d.slice(4)}`;
      }
      case "year_of_passing":
        return raw.replace(/\D/g, "").slice(0, 4);
      case "full_name":
      case "father_name":
        return raw.replace(/[^A-Za-z\u0600-\u06FF\s.'-]/g, "").slice(0, 50);
      case "previous_marks":
        return raw.replace(/[^0-9A-Za-z+\-/%.\s]/g, "").slice(0, 12);
      case "previous_class":
        return raw.slice(0, 8);
      case "previous_result":
        return raw.replace(/[^0-9A-Za-z+\-/%.\s]/g, "").slice(0, 12);
      case "board_enrollment_no":
      case "board_roll_no":
      case "slc_no":
      case "migration_cert_no":
        return raw.replace(/[^0-9A-Za-z/-]/g, "").slice(0, 24);
      case "home_address":
        return raw.slice(0, 100);
      case "previous_school":
        return raw.slice(0, 80);
      case "occupation":
        return raw.slice(0, 40);
      default:
        return raw;
    }
  };
  const FIELD_INPUT_PROPS: Record<string, { inputMode?: "numeric" | "tel" | "text"; maxLength?: number; autoComplete?: string }> = {
    b_form_no:       { inputMode: "numeric", maxLength: 15, autoComplete: "off" },
    father_cnic:     { inputMode: "numeric", maxLength: 15, autoComplete: "off" },
    contact_number:  { inputMode: "tel", maxLength: 12, autoComplete: "tel" },
    whatsapp_number: { inputMode: "tel", maxLength: 12, autoComplete: "tel" },
    year_of_passing: { inputMode: "numeric", maxLength: 4 },
    full_name:       { maxLength: 50 },
    father_name:     { maxLength: 50 },
    previous_marks:  { maxLength: 12 },
    previous_class:  { maxLength: 8 },
    previous_result: { maxLength: 12 },
    board_enrollment_no: { maxLength: 24, autoComplete: "off" },
    board_roll_no:   { maxLength: 24, autoComplete: "off" },
    slc_no:          { maxLength: 24, autoComplete: "off" },
    migration_cert_no: { maxLength: 24, autoComplete: "off" },
    home_address:    { maxLength: 100 },
    previous_school: { maxLength: 80 },
    occupation:      { maxLength: 40 },
  };

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = maskInput(k, e.target.value);
    setForm(f => ({ ...f, [k]: value }));
    if (fieldErrors[k]) setFieldErrors(errs => { const n = { ...errs }; delete n[k]; return n; });
  };

  const validateField = (id: string) => (e: React.FocusEvent<HTMLInputElement>) => {
    const err = fieldError(id, e.target.value);
    setFieldErrors(errs => {
      const n = { ...errs };
      if (err) n[id] = err; else delete n[id];
      return n;
    });
  };

  // ── Field-level validation (regex based, blocks garbage input like "1234" in a name field) ──
  const NAME_RE = /^[A-Za-z\u0600-\u06FF][A-Za-z\u0600-\u06FF\s.'-]{2,49}$/; // letters (incl. Urdu/Arabic script), spaces, . ' - only
  const ADDRESS_RE = /^[A-Za-z\u0600-\u06FF0-9][A-Za-z\u0600-\u06FF0-9\s,.'-]{2,99}$/;
  const SCHOOL_RE = /^[A-Za-z\u0600-\u06FF0-9][A-Za-z\u0600-\u06FF0-9\s,.'&-]{2,79}$/;
  // Previous class: one class BELOW the applied class, or "5" for class 6
  // (the OLD rule ^(6|7|8|9|10)$ made a class-6 applicant's truthful answer
  // "5" impossible to enter).
  const CLASS_RE = /^(Class\s*)?([1-9]|10)$/i;
  const currentYear = new Date().getFullYear();

  const fieldError = (id: string, raw: string, isMigrationCtx: boolean = isMigration): string | null => {
    const v = raw.trim();
    switch (id) {
      case "full_name":
      case "father_name": {
        if (!v) return "This field is required";
        if (v.length < 3) return "Enter at least 3 letters";
        if (!NAME_RE.test(v)) return "Only letters and spaces allowed — no numbers or symbols";
        if (!/[A-Za-z\u0600-\u06FF]/.test(v)) return "Please enter a valid name";
        return null;
      }
      case "date_of_birth": {
        // MANDATORY now — the school must verify the BISEP class-9 age rule.
        if (!v) return "Date of birth is required";
        return null;
      }
      case "b_form_no": {
        if (!v) return "This field is required";
        if (digitsOnly(v).length !== 13) return "Must be exactly 13 digits";
        return null;
      }
      case "contact_number": {
        if (!v) return "This field is required";
        const d = digitsOnly(v);
        if (d.length !== 11) return "Mobile number must be exactly 11 digits";
        if (!d.startsWith("03")) return "Mobile number must start with 03";
        return null;
      }
      case "whatsapp_number": {
        if (!v) return null; // optional
        const d = digitsOnly(v);
        if (d.length !== 11) return "Mobile number must be exactly 11 digits";
        if (!d.startsWith("03")) return "Mobile number must start with 03";
        return null;
      }
      case "home_address": {
        if (!v) return null; // optional
        if (v.length < 3) return "Address looks too short";
        if (!ADDRESS_RE.test(v)) return "Enter a valid address (letters/numbers only)";
        return null;
      }
      case "father_cnic": {
        if (!v) return "This field is required";
        if (digitsOnly(v).length !== 13) return "Must be exactly 13 digits";
        return null;
      }
      case "occupation": {
        if (!v) return null; // optional
        if (v.length < 2) return "Enter a valid occupation";
        if ((!NAME_RE.test(v)) && !/^[A-Za-z\u0600-\u06FF0-9\s\-/]+$/.test(v)) return "Only letters, numbers, spaces and common symbols allowed";
        return null;
      }
      case "previous_school": {
        // Required for ALL applicants at GHS Babi Khel (both Fresh Admission and
        // Migration/Transfer), per our school's admission policy.
        if (!v) return "Required — enter your previous/current school's name";
        if (v.length < 3) return "Enter a valid school name";
        if (!SCHOOL_RE.test(v)) return "Enter a valid school name — no stray symbols";
        return null;
      }
      case "previous_class": {
        if (!v) return "Required — enter your previous class";
        if (!CLASS_RE.test(v)) return "Enter a valid class, e.g. 8 or Class 8";
        // must be BELOW the class applied for
        if (form.applying_class) {
          const prev = parseInt(v.replace(/\D/g, ""), 10);
          if (!Number.isNaN(prev) && prev >= parseInt(form.applying_class, 10)) {
            return `For Class ${form.applying_class} you should have passed Class ${Math.max(parseInt(form.applying_class, 10) - 1, 1)} or below`;
          }
        }
        return null;
      }
      case "previous_marks": {
        if (!v) return "Required — enter your marks or grade";
        if (!MARKS_RE.test(v)) return "Enter valid marks, e.g. 450/600, 82% or A+";
        return null;
      }
      case "year_of_passing": {
        if (!v) return "Required — enter year of passing";
        if (!/^\d{4}$/.test(v)) return "Enter a valid 4-digit year";
        const y = parseInt(v, 10);
        if (y < currentYear - 20 || y > currentYear) return `Enter a year between ${currentYear - 20} and ${currentYear}`;
        return null;
      }
      case "previous_board": {
        // Required for class 9/10 (the board decides the migration route)
        if (["9", "10"].includes(form.applying_class) && !v) return "Required — the board of your previous school";
        if (v && v.length < 2) return "Enter the board name, e.g. BISE Peshawar";
        return null;
      }
      case "board_enrollment_no":
      case "board_roll_no":
      case "previous_result":
      case "slc_no":
      case "migration_cert_no":
        return null; // optional text
      case "slc_date": {
        if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Enter a valid date";
        return null;
      }
      case "previously_enrolled": {
        if (["9", "10"].includes(form.applying_class) && !v) return "Please answer — this decides the board process";
        return null;
      }
      default:
        return null;
    }
  };

  const STEP1_FIELDS = ["full_name", "father_name", "date_of_birth", "b_form_no", "contact_number", "whatsapp_number", "home_address", "father_cnic"];
  const STEP2_FIELDS = ["previous_school", "previous_class", "previous_marks", "year_of_passing"];

  const validateStep = (): boolean => {
    const fail = (msg: string) => { toast.error(msg); return false; };
    const errs: Record<string, string> = {};

    if (step === 1) {
      for (const id of STEP1_FIELDS) {
        const err = fieldError(id, (form as any)[id] ?? "");
        if (err) errs[id] = err;
      }
      if (!form.gender) errs.gender = "Please select gender";
      // Board age rule at submit time (the checker alone can be skipped)
      if (form.date_of_birth && form.applying_class === "9") {
        const ageCheck = checkAgeForClass(form.date_of_birth, "9");
        if (ageCheck.level === "error") errs.date_of_birth = ageCheck.message;
      }
      setFieldErrors(errs);
      if (Object.keys(errs).length > 0) return fail("Please fix the highlighted fields before continuing");
      return true;
    }
    if (step === 2) {
      if (!form.applying_class) errs.applying_class = "Please select applying class";
      if (!form.admission_type) errs.admission_type = "Please select admission type";
      for (const id of STEP2_FIELDS) {
        const err = fieldError(id, (form as any)[id] ?? "");
        if (err) errs[id] = err;
      }
      // Board fields asked for class 9/10
      if (["9", "10"].includes(form.applying_class)) {
        const boardErr = fieldError("previous_board", form.previous_board);
        if (boardErr) errs.previous_board = boardErr;
        const enrollErr = fieldError("previously_enrolled", form.previously_enrolled);
        if (enrollErr) errs.previously_enrolled = enrollErr;
      }
      // Migration needs the SLC number
      if (isMigration) {
        const slcErr = fieldError("slc_no", form.slc_no);
        if (slcErr) errs.slc_no = slcErr;
      }
      // Board age rule is also validated here in case the class was changed after step 1
      if (form.date_of_birth && form.applying_class === "9") {
        const ageCheck = checkAgeForClass(form.date_of_birth, "9");
        if (ageCheck.level === "error") errs.applying_class = ageCheck.message;
      }
      setFieldErrors(errs);
      if (Object.keys(errs).length > 0) return fail("Please fix the highlighted fields before continuing");
      return true;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (step !== 3) return;
    // Security check — Cloudflare Turnstile when configured, otherwise the
    // built-in math question (so a missing env var never removes protection).
    if (turnstileEnabled) {
      if (!tsToken) { toast.error("Please wait for the security check to finish."); return; }
    } else if (parseInt(captchaInput, 10) !== captchaAnswer(captchaQ.a, captchaQ.b, captchaQ.op)) {
      setCaptchaError(true); newCaptcha();
      toast.error("Incorrect answer. Please solve the math question.");
      return;
    }

    if (!isEffectivelyOpen) {
      toast.error(nextOpeningNote || "Admissions are currently closed.");
      return;
    }

    setSubmitting(true);
    try {
      if (turnstileEnabled) {
        const v = await verifyTurnstile(tsToken!, "admission");
        tsRef.current?.reset(); // the token is single-use
        if (!v.ok) throw new Error(v.error || "Security check failed. Please try again.");
      }
      // Board age rule, enforced at submit (the checker banner is optional)
      if (form.applying_class === "9" && form.date_of_birth) {
        const ageCheck = checkAgeForClass(form.date_of_birth, "9");
        if (ageCheck.level === "error") {
          toast.error(ageCheck.message, { duration: 7000 });
          return;
        }
      }
      const { id: appId, reference_no: refNo } = await submitAdmission({
        full_name: form.full_name.trim(),
        father_name: form.father_name.trim(),
        date_of_birth: form.date_of_birth || null,
        b_form_no: form.b_form_no.trim(),
        contact_number: form.contact_number.trim(),
        whatsapp_number: form.whatsapp_number.trim() || null,
        home_address: form.home_address.trim() || null,
        gender: form.gender || null,
        applying_class: form.applying_class,
        admission_type: form.admission_type,
        previous_school: form.previous_school.trim() || null,
        previous_class: form.previous_class.trim() || null,
        previous_marks: form.previous_marks.trim() || null,
        year_of_passing: form.year_of_passing.trim() || null,
        father_cnic: form.father_cnic.trim() || null,
        occupation: form.occupation.trim() || null,
        // Board-compliance fields (migration 22)
        previous_board: form.previous_board.trim() || null,
        board_enrollment_no: form.board_enrollment_no.trim() || null,
        board_roll_no: form.board_roll_no.trim() || null,
        previous_result: form.previous_result.trim() || null,
        slc_no: form.slc_no.trim() || null,
        slc_date: form.slc_date || null,
        migration_cert_no: form.migration_cert_no.trim() || null,
        previously_enrolled: form.previously_enrolled === "yes",
      });

      setReferenceNo(refNo);
      setView("success");
      clearDraft(); setHasDraft(false);
      toast.success("Application submitted successfully!");

      // GHSS portal model: keep a private session on this device (My
      // Application dashboard) and auto-create the payment reference —
      // the GHSS done-step behaviour (finishSubmission → proceed payment).
      setAdmissionSession({
        reference_no: refNo,
        b_form_no: (form.b_form_no || "").replace(/[^0-9]/g, ""),
        application_id: appId,
      });
      setHasSession(true);
      if (Number(settings?.processing_fee ?? 0) > 0) {
        ensurePaymentReference(refNo, (form.b_form_no || "").replace(/[^0-9]/g, ""))
          .then((res) => {
            if (res.ok && res.payment_reference) setPaymentRef(res.payment_reference);
            if (res.ok && res.fee_deadline) setPayBefore(res.fee_deadline);
          })
          .catch(() => { /* the applicant can generate it from the challan button */ });
      }
    } catch (err: any) {
      // Friendly, actionable submit errors (never a raw SQL string)
      const msg = err?.message ?? "Submission failed. Please try again.";
      toast.error(msg.length > 240 ? msg.slice(0, 240) + "…" : msg, { duration: 7000 });
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setStep(1);
    setForm(defaultForm);
    setFieldErrors({});
    clearDraft(); setHasDraft(false);
  };

  const startApply = (cls?: string, type?: AdmissionType) => {
    if (!isEffectivelyOpen) {
      toast.error(nextOpeningNote || "Admissions are currently closed.");
      return;
    }
    setFieldErrors({});
    // Only reset if no draft — if draft exists, keep it
    const draft = loadDraft();
    if (draft) {
      setForm(draft);
      setHasDraft(true);
    } else {
      setForm(defaultForm);
      setHasDraft(false);
    }
    if (cls) setForm(f => ({ ...f, applying_class: cls }));
    if (type) setForm(f => ({ ...f, admission_type: type }));
    setView("apply");
    setStep(1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <PageLayout>
      <div className="min-h-screen bg-gradient-to-br from-background via-primary/3 to-background pb-16">

        {/* ══════════ HOME VIEW ══════════ */}
        {view === "home" && (
          <div className="space-y-4">
            <AdmissionHome
              isOpen={isEffectivelyOpen}
              sessionLabel={displaySessionYear}
              lastDate={settings?.last_date}
              bannerMessage={settings?.banner_message}
              closedNote={nextOpeningNote}
              downloading={downloading}
              hasLibFile={(k) => !!libFiles[k]}
              onApply={startApply}
              onTrack={() => {
                // Track now lives on this page, right below "How to Apply" — scroll to it.
                document.getElementById("track-application")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              trackSlot={
                <TrackPanel
                  query={trackQuery}
                  onQueryChange={(v) => { setTrackQuery(v); setDoTrack(false); }}
                  onSubmit={() => setDoTrack(true)}
                  loading={trackLoading}
                  searched={doTrack}
                  results={trackResults as any[] | undefined}
                />
              }
              onDownloadItem={generateAndDownload}
              onDownloadBlank={generateEmptyForm}
              onDownloadAll={downloadAll}
              onLocked={() => toast.error(nextOpeningNote || "Admissions are currently closed.")}
              hasSession={hasSession}
            >
              {/* Order on the page: How to Apply → Track → Merit Lists → Classes & Seats */}
              <Suspense fallback={null}><AdmissionMeritLists /></Suspense>
              <Suspense fallback={null}><ClassesAndSeats processingFee={settings?.processing_fee ?? null} /></Suspense>
            </AdmissionHome>
          </div>
        )}

        {/* ══════════ APPLY VIEW ══════════ */}
        {view === "apply" && (
          <div className="container mx-auto px-4 pt-4 max-w-lg">
            <button onClick={() => { setView("home"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              className="mb-2 inline-flex h-8 items-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-3 text-xs font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none">
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>

            <div className="text-center mb-3">
              <h2 className="text-[17px] font-bold leading-tight text-foreground" style={{ fontFamily: "var(--font-luxe, var(--font-display))" }}>Online Application</h2>
              <p className="text-[11px] leading-snug text-muted-foreground mt-0.5">
                Fill in the details below. Seats are filled through the Merit List.
              </p>
            </div>

            {/* Draft restore banner */}
            {hasDraft && step === 1 && (
              <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 rounded-xl p-3 mb-4 flex items-center gap-2 text-xs">
                <Save className="w-4 h-4 text-blue-500 shrink-0" />
                <span className="text-blue-700 dark:text-blue-300 flex-1">You have a saved draft from a previous session.</span>
                <button onClick={() => { clearDraft(); setForm(defaultForm); setHasDraft(false); }}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-2.5 text-[11px] font-bold text-[#D93025] shadow-[0_2px_0_hsl(var(--foreground))]">
                  <Trash2 className="w-3 h-3" /> Discard
                </button>
              </div>
            )}

            <StepStepper step={step} totalSteps={3} />

            <div>
              <div key={step}>

                <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
                  <CardContent className="p-4 space-y-3">

                    {/* Step 1 — Student Info (with icons & tooltips) */}
                    {step === 1 && (
                      <>
                        <StepHeader title="Student Information" sub="About the student" step={1} />
                        <div className="space-y-3">
                          {[
                            { id: "full_name", label: "Full Name", placeholder: "Student full name", req: true, icon: User, tip: "Enter the student's full name as on B-Form" },
                            { id: "father_name", label: "Father Name", placeholder: "Father full name", req: true, icon: User, tip: "Enter father's name as on CNIC" },
                            { id: "b_form_no", label: "B-Form Number", placeholder: "XXXXX-XXXXXXX-X", req: true, icon: Shield, tip: "13-digit NADRA B-Form number (CRC)" },
                            { id: "contact_number", label: "Contact (WhatsApp)", placeholder: "03XX-XXXXXXX", req: true, icon: Phone, tip: "Primary contact — we'll send updates here" },
                            { id: "whatsapp_number", label: "WhatsApp (if different)", placeholder: "03XX-XXXXXXX", req: false, icon: Phone, tip: "If WhatsApp number is different from contact" },
                            { id: "home_address", label: "Home Address", placeholder: "Village / Mohalla", req: false, icon: MapPin, tip: "Your village or mohalla name" },
                            { id: "father_cnic", label: "Father's CNIC", placeholder: "XXXXX-XXXXXXX-X", req: true, icon: Shield, tip: "Father's 13-digit CNIC number (required for admission)" },
                            { id: "occupation", label: "Occupation", placeholder: "e.g. Teacher, Farmer, Business", req: false, icon: Briefcase, tip: "Father/Guardian's profession (optional)" },
                          ].map(f => (
                            <div key={f.id}>
                              <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                {f.label} {f.req && <span className="text-red-500 ml-0.5">*</span>}
                                <FieldTooltip text={f.tip} />
                              </Label>
                              <div className="relative">
                                <Input value={(form as any)[f.id]} onChange={set(f.id)} onBlur={validateField(f.id)}
                                  placeholder={f.placeholder}
                                  {...FIELD_INPUT_PROPS[f.id]}
                                  aria-invalid={!!fieldErrors[f.id]}
                                  className={`h-9 rounded-lg border-border/80 bg-background px-3 text-[13px] transition-colors ${fieldErrors[f.id] ? "border-red-500 focus-visible:ring-red-400" : ""}`} />
                              </div>
                              {fieldErrors[f.id] && (
                                <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                  <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors[f.id]}
                                </p>
                              )}
                            </div>
                          ))}
                          <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                              Date of Birth <span className="text-red-500 ml-0.5">*</span>
                              <FieldTooltip text="Required — the Class 9 age rule of BISE Peshawar is checked with it" />
                            </Label>
                            <Input type="date" value={form.date_of_birth} onChange={set("date_of_birth")}
                              aria-invalid={!!fieldErrors.date_of_birth}
                              className={`h-9 rounded-lg border-border/80 bg-background px-3 text-[13px] ${fieldErrors.date_of_birth ? "border-red-500 focus-visible:ring-red-400" : ""}`} />
                            {fieldErrors.date_of_birth && (
                              <p className="text-[10px] text-red-600 mt-1 flex items-start gap-1">
                                <XCircle className="w-2.5 h-2.5 shrink-0 mt-0.5" /> {fieldErrors.date_of_birth}
                              </p>
                            )}
                          </div>
                          <div>
                            <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 block">
                              Gender <span className="text-red-500">*</span>
                            </Label>
                            <Select value={form.gender} onValueChange={v => { setForm(f => ({ ...f, gender: v })); if (fieldErrors.gender) setFieldErrors(errs => { const n = { ...errs }; delete n.gender; return n; }); }}>
                              <SelectTrigger className={`h-9 rounded-lg border-border/80 px-3 text-[13px] ${fieldErrors.gender ? "border-red-500" : ""}`}><SelectValue placeholder="Select gender" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="male">Male</SelectItem>
                                <SelectItem value="female">Female</SelectItem>
                              </SelectContent>
                            </Select>
                            {fieldErrors.gender && (
                              <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors.gender}
                              </p>
                            )}
                          </div>
                          </div>
                        </div>
                      </>
                    )}

                    {/* Step 2 — Academic Info (with icons & tooltips) */}
                    {step === 2 && (
                      <>
                        <StepHeader title="Academic Information" sub="Class & previous school" step={2} />
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                              Applying for Class <span className="text-red-500 ml-0.5">*</span>
                              <FieldTooltip text="Select the class you want admission in" />
                            </Label>
                            <Select value={form.applying_class} onValueChange={v => { setForm(f => ({ ...f, applying_class: v })); if (fieldErrors.applying_class) setFieldErrors(errs => { const n = { ...errs }; delete n.applying_class; return n; }); }}>
                              <SelectTrigger className={`h-9 rounded-lg border-border/80 px-3 text-[13px] ${fieldErrors.applying_class ? "border-red-500" : ""}`}><SelectValue placeholder="Select class" /></SelectTrigger>
                              <SelectContent>
                                {["6","7","8","9","10"].map(c => <SelectItem key={c} value={c}>Class {c}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            {fieldErrors.applying_class && (
                              <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors.applying_class}
                              </p>
                            )}
                          </div>
                          <div>
                            <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                              Admission Type <span className="text-red-500 ml-0.5">*</span>
                              <FieldTooltip text="Fresh = new student, Migration = transfer from another school" />
                            </Label>
                            <Select value={form.admission_type} onValueChange={v => { setForm(f => ({ ...f, admission_type: v as AdmissionType })); if (fieldErrors.admission_type) setFieldErrors(errs => { const n = { ...errs }; delete n.admission_type; return n; }); }}>
                              <SelectTrigger className={`h-9 rounded-lg border-border/80 px-2.5 text-[12.5px] ${fieldErrors.admission_type ? "border-red-500" : ""}`}><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="fresh">Fresh Admission</SelectItem>
                                {["9", "10"].includes(form.applying_class) && <SelectItem value="migration">Migration / Transfer</SelectItem>}
                              </SelectContent>
                            </Select>
                          </div>
                          </div>
                          {form.applying_class === "9" && (
                            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800 flex gap-2">
                              <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>Class 9 students are enrolled with BISE Peshawar by the school after admission is confirmed.</span>
                            </div>
                          )}
                          {isMigration && ["9", "10"].includes(form.applying_class) && (
                            <div className="bg-primary/5 border border-primary/20 rounded-xl p-3 text-xs text-primary flex gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>Class {form.applying_class} migration is completed school-to-school on the BISE Peshawar portal within the board's notified migration window — Track progress after submission.</span>
                            </div>
                          )}
                          {isMigration && !["9", "10"].includes(form.applying_class) && form.applying_class && (
                            <div className="bg-primary/5 border border-primary/20 rounded-xl p-3 text-xs text-primary flex gap-2">
                              <Info className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>For Class {form.applying_class}, transfer is handled directly between schools and does not go through the BISE Peshawar portal.</span>
                            </div>
                          )}
                          {[
                            { id: "previous_school", label: "Previous School Name", placeholder: "School name", req: true, icon: GraduationCap, tip: "Required — name of your previous/current school" },
                            { id: "previous_class", label: "Previous Class", placeholder: "e.g. Class 8", req: true, icon: BookOpen, tip: "Required — the class you last completed" },
                            { id: "previous_marks", label: "Previous Marks / Grade", placeholder: "e.g. 450/600 or A", req: true, icon: TrendingUp, tip: "Required — your marks or grade from the last exam" },
                            { id: "year_of_passing", label: "Year of Passing", placeholder: `${new Date().getFullYear()}`, req: true, icon: Calendar, tip: "Required — year you completed the previous class" },
                          ].map(f => (
                            <div key={f.id}>
                              <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                {f.label} {f.req && <span className="text-red-500 ml-0.5">*</span>}
                                <FieldTooltip text={f.tip} />
                              </Label>
                              <div className="relative">
                                <Input value={(form as any)[f.id]} onChange={set(f.id)} onBlur={validateField(f.id)}
                                  placeholder={f.placeholder}
                                  {...FIELD_INPUT_PROPS[f.id]}
                                  aria-invalid={!!fieldErrors[f.id]}
                                  className={`h-9 rounded-lg border-border/80 bg-background px-3 text-[13px] transition-colors ${fieldErrors[f.id] ? "border-red-500 focus-visible:ring-red-400" : ""}`} />
                              </div>
                              {fieldErrors[f.id] && (
                                <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                  <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors[f.id]}
                                </p>
                              )}
                            </div>
                          ))}

                          {/* ── Board information (Class 9/10 — BISE Peshawar rules) ── */}
                          {["9", "10"].includes(form.applying_class) && (
                            <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-3 space-y-3">
                              <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-primary">
                                <Shield className="w-3.5 h-3.5" /> Board Information (Class {form.applying_class})
                              </p>
                              <div>
                                <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                  Previous Board <span className="text-red-500 ml-0.5">*</span>
                                  <FieldTooltip text="The board your previous school is affiliated with, e.g. BISE Peshawar or BISE Mardan" />
                                </Label>
                                <Select value={form.previous_board} onValueChange={v => { setForm(f => ({ ...f, previous_board: v })); if (fieldErrors.previous_board) setFieldErrors(errs => { const n = { ...errs }; delete n.previous_board; return n; }); }}>
                                  <SelectTrigger className={`h-9 rounded-lg border-border/80 px-3 text-[13px] ${fieldErrors.previous_board ? "border-red-500" : ""}`}><SelectValue placeholder="Select board" /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="BISE Peshawar">BISE Peshawar</SelectItem>
                                    <SelectItem value="BISE Mardan">BISE Mardan</SelectItem>
                                    <SelectItem value="BISE Swat">BISE Swat</SelectItem>
                                    <SelectItem value="BISE Kohat">BISE Kohat</SelectItem>
                                    <SelectItem value="BISE Malakand">BISE Malakand</SelectItem>
                                    <SelectItem value="BISE Bannu">BISE Bannu</SelectItem>
                                    <SelectItem value="Other">Other board / not affiliated</SelectItem>
                                  </SelectContent>
                                </Select>
                                {fieldErrors.previous_board && (
                                  <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                    <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors.previous_board}
                                  </p>
                                )}
                              </div>
                              <div>
                                <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                  Ever enrolled with any board for Class 9/10? <span className="text-red-500 ml-0.5">*</span>
                                  <FieldTooltip text="BISE Peshawar: a student already enrolled with a board needs a migration certificate first" />
                                </Label>
                                <Select value={form.previously_enrolled} onValueChange={v => { setForm(f => ({ ...f, previously_enrolled: v as "" | "yes" | "no" })); if (fieldErrors.previously_enrolled) setFieldErrors(errs => { const n = { ...errs }; delete n.previously_enrolled; return n; }); }}>
                                  <SelectTrigger className={`h-9 rounded-lg border-border/80 px-3 text-[13px] ${fieldErrors.previously_enrolled ? "border-red-500" : ""}`}><SelectValue placeholder="Select answer" /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="no">No — never enrolled with a board</SelectItem>
                                    <SelectItem value="yes">Yes — already enrolled with a board</SelectItem>
                                  </SelectContent>
                                </Select>
                                {fieldErrors.previously_enrolled && (
                                  <p className="text-[10px] text-red-600 mt-1 flex items-center gap-1">
                                    <XCircle className="w-2.5 h-2.5 shrink-0" /> {fieldErrors.previously_enrolled}
                                  </p>
                                )}
                                {form.previously_enrolled === "yes" && (
                                  <p className="mt-1.5 text-[10.5px] leading-snug text-gold-strong dark:text-gold">
                                    BISE Peshawar requires a Migration Certificate first. Our school (the receiving school) applies for the migration on the board portal after your documents are checked.
                                  </p>
                                )}
                                {form.previously_enrolled === "no" && form.applying_class === "9" && (
                                  <p className="mt-1.5 text-[10.5px] leading-snug text-muted-foreground">
                                    Good — a fresh Class 9 student is enrolled with BISE Peshawar by our school after admission is confirmed (enrollment fee Rs 1,300 by 30 Sep 2026).
                                  </p>
                                )}
                              </div>
                              {form.applying_class === "10" && (
                                <div className="grid grid-cols-2 gap-2.5">
                                  <div>
                                    <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                      9th Roll No.
                                      <FieldTooltip text="Your roll number of the 9th class exam (Class 10 applicants)" />
                                    </Label>
                                    <Input value={form.board_roll_no} onChange={set("board_roll_no")}
                                      placeholder="e.g. 01802" inputMode="numeric" className="h-9 rounded-lg border-border/80 bg-background px-3 text-[13px]" />
                                  </div>
                                  <div>
                                    <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                      9th Result
                                      <FieldTooltip text="Your 9th class result, e.g. 420/550 (Class 10 applicants)" />
                                    </Label>
                                    <Input value={form.previous_result} onChange={set("previous_result")}
                                      placeholder="e.g. 420/550" className="h-9 rounded-lg border-border/80 bg-background px-3 text-[13px]" />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* ── Migration details (Migration / Transfer) ── */}
                          {isMigration && ["9", "10"].includes(form.applying_class) && (
                            <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-3 space-y-3">
                              <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-primary">
                                <GraduationCap className="w-3.5 h-3.5" /> Migration Details
                              </p>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                  <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                    SLC No.
                                    <FieldTooltip text="School Leaving Certificate number from your previous school" />
                                  </Label>
                                  <Input value={form.slc_no} onChange={set("slc_no")}
                                    placeholder="SLC number" className="h-9 rounded-lg border-border/80 bg-background px-3 text-[13px]" />
                                </div>
                                <div>
                                  <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                    SLC Date
                                    <FieldTooltip text="Date the School Leaving Certificate was issued" />
                                  </Label>
                                  <Input type="date" value={form.slc_date} onChange={set("slc_date")}
                                    className="h-9 rounded-lg border-border/80 bg-background px-3 text-[13px]" />
                                </div>
                              </div>
                              {form.previous_board && form.previous_board !== "BISE Peshawar" && (
                                <div>
                                  <Label className="text-[11.5px] font-semibold text-foreground/80 mb-1 flex items-center">
                                    Migration Certificate No. (other board)
                                    <FieldTooltip text="From another board: the original Migration Certificate is required within a fortnight (BISE Peshawar rule)" />
                                  </Label>
                                  <Input value={form.migration_cert_no} onChange={set("migration_cert_no")}
                                    placeholder="Migration certificate number" className="h-9 rounded-lg border-border/80 bg-background px-3 text-[13px]" />
                                  <p className="mt-1 text-[10.5px] leading-snug text-gold-strong dark:text-gold">
                                    Students from another board must bring the original Migration Certificate and the verified 9th result card within a fortnight (BISE Peshawar rule).
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {/* Step 3 — REVIEW & SUBMIT (no document upload) */}
                    {step === 3 && (
                      <>
                        <StepHeader title="Review & Submit" sub="Confirm and send" step={3} />
                        {/* Review summary */}
                        <div className="space-y-3">
                          <div className="bg-muted/50 rounded-xl p-3">
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-primary" /> Student Information
                              </p>
                              <button onClick={() => setStep(1)} className="text-[10px] text-primary hover:underline flex items-center gap-0.5">
                                <Edit3 className="w-2.5 h-2.5" /> Edit
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div><span className="text-muted-foreground">Name:</span> <span className="font-medium ml-1">{form.full_name}</span></div>
                              <div><span className="text-muted-foreground">Father:</span> <span className="font-medium ml-1">{form.father_name}</span></div>
                              <div><span className="text-muted-foreground">B-Form:</span> <span className="font-mono ml-1">{form.b_form_no}</span></div>
                              <div><span className="text-muted-foreground">Contact:</span> <span className="ml-1">{form.contact_number}</span></div>
                              {form.whatsapp_number && <div><span className="text-muted-foreground">WhatsApp:</span> <span className="ml-1">{form.whatsapp_number}</span></div>}
                              <div><span className="text-muted-foreground">Gender:</span> <span className="capitalize ml-1">{form.gender}</span></div>
                              {form.date_of_birth && <div><span className="text-muted-foreground">DOB:</span> <span className="ml-1">{form.date_of_birth}</span></div>}
                              <div><span className="text-muted-foreground">Father's CNIC:</span> <span className="font-mono ml-1">{form.father_cnic}</span></div>
                              {form.occupation && <div><span className="text-muted-foreground">Occupation:</span> <span className="ml-1">{form.occupation}</span></div>}
                              {form.home_address && <div className="col-span-2"><span className="text-muted-foreground">Address:</span> <span className="ml-1">{form.home_address}</span></div>}
                            </div>
                          </div>

                          <div className="bg-muted/50 rounded-xl p-3">
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 text-primary" /> Academic Information
                              </p>
                              <button onClick={() => setStep(2)} className="text-[10px] text-primary hover:underline flex items-center gap-0.5">
                                <Edit3 className="w-2.5 h-2.5" /> Edit
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div><span className="text-muted-foreground">Class:</span> <span className="font-medium ml-1">Class {form.applying_class}</span></div>
                              <div><span className="text-muted-foreground">Type:</span> <span className="capitalize ml-1">{form.admission_type}</span></div>
                              {form.previous_school && <div><span className="text-muted-foreground">School:</span> <span className="ml-1">{form.previous_school}</span></div>}
                              {form.previous_class && <div><span className="text-muted-foreground">Prev Class:</span> <span className="ml-1">{form.previous_class}</span></div>}
                              {form.previous_marks && <div><span className="text-muted-foreground">Marks:</span> <span className="ml-1">{form.previous_marks}</span></div>}
                              {form.year_of_passing && <div><span className="text-muted-foreground">Year:</span> <span className="ml-1">{form.year_of_passing}</span></div>}
                              {form.previous_board && <div><span className="text-muted-foreground">Board:</span> <span className="ml-1">{form.previous_board}</span></div>}
                              {form.previously_enrolled && <div><span className="text-muted-foreground">Enrolled before:</span> <span className="ml-1 capitalize">{form.previously_enrolled === "yes" ? "Yes" : "No"}</span></div>}
                              {form.board_roll_no && <div><span className="text-muted-foreground">9th Roll No.:</span> <span className="ml-1">{form.board_roll_no}</span></div>}
                              {form.previous_result && <div><span className="text-muted-foreground">9th Result:</span> <span className="ml-1">{form.previous_result}</span></div>}
                              {form.slc_no && <div><span className="text-muted-foreground">SLC No.:</span> <span className="ml-1">{form.slc_no}</span></div>}
                              {form.slc_date && <div><span className="text-muted-foreground">SLC Date:</span> <span className="ml-1">{form.slc_date}</span></div>}
                              {form.migration_cert_no && <div className="col-span-2"><span className="text-muted-foreground">Migration Cert. No.:</span> <span className="ml-1">{form.migration_cert_no}</span></div>}
                            </div>
                          </div>

                          {/* Filled Admission Form download — appears once the applicant has completed the form */}
                          <button
                            type="button"
                            onClick={() => !downloading && generateFilledForm()}
                            disabled={!!downloading}
                            className="w-full flex items-center gap-3 p-3 border-[1.5px] border-foreground border-dashed bg-white hover:bg-secondary transition-all text-left disabled:opacity-60"
                          >
                            <div className="w-9 h-9 rounded-none border-[1.5px] border-foreground bg-secondary flex items-center justify-center shrink-0">
                              {downloading === "filled_form" ? <Loader2 className="w-4 h-4 text-foreground animate-spin" /> : <Download className="w-5 h-5 text-foreground" />}
                            </div>
                            <div>
                              <p className="font-bold text-xs text-foreground">Download Admission Form (Printable)</p>
                              <p className="text-[10px] text-muted-foreground">Pre-filled with the details you entered</p>
                            </div>
                          </button>
                        </div>

                        {/* Security verification */}
                        {turnstileEnabled ? (
                          <div className="mt-3">
                            <TurnstileWidget ref={tsRef} action="admission" onToken={setTsToken} />
                          </div>
                        ) : (
                          <div className={`mt-3 border rounded-xl p-3 space-y-2.5 ${
                            captchaError ? "border-red-400 bg-red-50/50" : "border-primary/20 bg-primary/5"
                          }`}>
                            <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                              <Shield className="w-4 h-4 text-primary" />
                              Security Verification
                            </div>
                            <div className="flex items-center gap-3">
                              <div className="bg-white dark:bg-card rounded-lg px-3 py-1.5 border border-border shadow-sm">
                                <span className="text-base font-bold text-foreground">{captchaQ.a}</span>
                                <span className="text-base font-bold text-primary mx-2">{captchaQ.op}</span>
                                <span className="text-base font-bold text-foreground">{captchaQ.b}</span>
                                <span className="text-base font-bold text-primary mx-2">=</span>
                              </div>
                              <Input
                                type="number"
                                inputMode="numeric"
                                value={captchaInput}
                                onChange={e => { setCaptchaInput(e.target.value); setCaptchaError(false); }}
                                placeholder="?"
                                className={`h-9 w-16 text-center text-base font-bold rounded-lg ${captchaError ? "border-red-400" : ""}`}
                              />
                              <button type="button" onClick={newCaptcha}
                                className="inline-flex h-8 shrink-0 items-center rounded-none border-[1.5px] border-foreground bg-white px-3 text-xs font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))]">
                                New
                              </button>
                            </div>
                            {captchaError && (
                              <p className="text-xs text-red-600 font-medium flex items-center gap-1">
                                <XCircle className="w-3 h-3" /> Wrong answer — try again
                              </p>
                            )}
                          </div>

                        )}
                      </>
                    )}
                  </CardContent>
                </Card>

                {/* Navigation — mobile sticky bottom bar */}
                <div className="flex gap-2.5 mt-3 pb-4 sm:pb-0">
                  {step > 1 && (
                    <Button variant="outline" onClick={() => setStep(s => s - 1)}
                      className="flex-1 gap-2 rounded-md h-9 text-[13px]">
                      <ChevronLeft className="w-4 h-4" /> Previous
                    </Button>
                  )}
                  {step < 3 ? (
                    <Button onClick={() => { if (validateStep()) setStep(s => s + 1); }}
                      className="flex-1 gap-2 rounded-md h-9 text-[13px]">
                      Next <ChevronRight className="w-4 h-4" />
                    </Button>
                  ) : (
                    <Button onClick={handleSubmit} disabled={submitting}
                      className="flex-1 gap-2 rounded-md h-9 text-[13px]">
                      {submitting
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Submitting…</>
                        : <><Send className="w-4 h-4" /> Submit Application</>
                      }
                    </Button>
                  )}
                </div>

                {/* Save draft button */}
                {view === "apply" && (step === 1 || step === 2) && (
                  <div className="mt-2 text-center">
                    <button
                      onClick={() => { saveDraft(form); setHasDraft(true); toast.success("Draft saved! You can continue later."); }}
                      className="mx-auto inline-flex h-8 items-center gap-1.5 rounded-none border-[1.5px] border-foreground bg-white px-4 text-xs font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none"
                    >
                      <Save className="w-3.5 h-3.5" /> Save as Draft
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ══════════ SUCCESS VIEW — GHSS “Done” screen ══════════ */}
        {view === "success" && (
          <div className="container mx-auto px-4 pt-8 max-w-md">
            <div className="space-y-4">
              {/* Green success strip (GHSS) */}
              <div className="rounded-2xl border border-secondary bg-azure-soft p-4 dark:border-foreground dark:bg-foreground/25">
                <p className="flex items-start gap-2.5 text-sm font-semibold leading-relaxed text-azure-strong dark:text-azure-soft">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-azure" />
                  <span><b>Submitted successfully</b> — keep your Reference Number safe. Use it to track
                  your application any time.</span>
                </p>
              </div>

              {/* Reference number */}
              <div className="bg-primary/10 border border-primary/30 rounded-2xl p-5 text-center">
                <p className="text-xs text-muted-foreground mb-1">Your Reference Number</p>
                <p className="text-2xl font-bold font-mono text-primary">{referenceNo}</p>
              </div>

              {referenceNo && (
                <PushOptIn
                  context="admission"
                  admissionRef={referenceNo}
                  title="Get your application updates"
                  text="Alert when your status changes"
                  className="text-left"
                />
              )}

              {/* Submission Details (GHSS done-step table) */}
              {referenceNo && Number(settings?.processing_fee ?? 0) > 0 ? (
                <AdmissionReviewTable
                  title="Submission Details"
                  rows={[
                    { label: "Reference No.", value: <span className="font-mono">{referenceNo}</span> },
                    {
                      label: "Payment Reference",
                      value: paymentRef
                        ? <span className="font-mono font-extrabold tracking-wider text-primary">{paymentRef}</span>
                        : <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Generating…</span>,
                    },
                    { label: "Amount", value: `Rs ${Number(settings?.processing_fee).toLocaleString("en-PK")}` },
                    { label: "Pay Before", value: payBefore ? formatDeadline(payBefore) : "See Fee Challan" },
                    { label: "Fee Status", value: <span className="text-gold-strong">Pending</span> },
                  ]}
                />
              ) : null}

              {/* Downloads row (GHSS grid-cols-2) */}
              {referenceNo && Number(settings?.processing_fee ?? 0) > 0 ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <Button variant="outline" onClick={() => downloadSuccessPdf("challan")} disabled={!!pdfBusy}
                    className="h-10 gap-2 rounded-md text-xs font-bold">
                    {pdfBusy === "challan" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                    {paymentRef ? "Fee Challan" : "Generate + Fee Challan"}
                  </Button>
                  <Button variant="outline" onClick={() => downloadSuccessPdf("application")} disabled={!!pdfBusy}
                    className="h-10 gap-2 rounded-md text-xs font-bold">
                    {pdfBusy === "application" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                    Application PDF
                  </Button>
                </div>
              ) : referenceNo ? (
                <Button variant="outline" onClick={() => downloadSuccessPdf("application")} disabled={!!pdfBusy}
                  className="h-10 w-full gap-2 rounded-md text-xs font-bold">
                  {pdfBusy === "application" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                  Application PDF
                </Button>
              ) : null}

              {/* Pay Processing Fee card (school accounts + WhatsApp verification) */}
              {referenceNo && Number(settings?.processing_fee ?? 0) > 0 && (
                <Suspense fallback={null}>
                  <FeePaymentPanel
                    referenceNo={referenceNo}
                    bFormNo={(form.b_form_no || "").replace(/[^0-9]/g, "")}
                    processingFee={Number(settings?.processing_fee ?? 0)}
                    paymentReference={paymentRef}
                    feeDeadline={payBefore}
                    accounts={(settings?.payment_accounts ?? []) as any[]}
                    whatsappNumber={settings?.contact_whatsapp ?? null}
                    schoolPhone={school?.phone ?? null}
                    onReference={(ref) => setPaymentRef(ref)}
                  />
                </Suspense>
              )}

              {/* GHSS ghost button — the dashboard is one tap away */}
              <Button variant="ghost" onClick={() => navigate("/admission/portal")}
                className="h-10 w-full gap-2 rounded-md text-xs font-bold text-muted-foreground hover:text-foreground">
                <LayoutDashboard className="h-4 w-4" /> Pay Later · Go to Dashboard
              </Button>

              <div className="bg-card border border-border rounded-2xl p-4 text-left text-xs space-y-2 text-muted-foreground">
                <p className="font-semibold text-foreground text-sm">What happens next:</p>
                <p className="flex items-start gap-2"><span className="text-primary font-bold">1.</span> Save your reference number</p>
                <p className="flex items-start gap-2"><span className="text-primary font-bold">2.</span> Seats are allotted through the Merit List</p>
                <p className="flex items-start gap-2"><span className="text-primary font-bold">3.</span> Track your status anytime using B-Form or reference number</p>
              </div>

              <div className="flex flex-col gap-3 pb-4">
                <Button onClick={() => { setView("track"); setTrackQuery(referenceNo); setDoTrack(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="h-10 gap-2 rounded-md text-[13px] font-bold">
                  <Search className="w-4 h-4" /> Track This Application
                </Button>
                <Button variant="outline" onClick={() => { resetForm(); setView("home"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="h-10 gap-2 rounded-md text-[13px] font-bold">
                  Back to Admission
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ══════════ TRACK VIEW — GHSS search pill ══════════ */}
        {view === "track" && (
          <div className="container mx-auto px-4 pt-6 max-w-lg pb-8">
            <button onClick={() => { setView("home"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              className="mb-6 inline-flex h-8 items-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-3 text-xs font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none">
              <ChevronLeft className="w-4 h-4" /> Back
            </button>
            <div className="text-center mb-6">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-none border-[1.5px] border-foreground bg-secondary text-foreground">
                <Search className="w-[19px] h-[19px]" strokeWidth={1.4} />
              </div>
              <h2 className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>Track Application</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Enter your B-Form number, Reference Number, or Contact Number
              </p>
            </div>

            {/* GHSS pill search: icon + input + primary pill Track button */}
            <div className="flex items-center gap-2 rounded-none border-[1.5px] border-foreground bg-card pl-4 pr-1.5 transition-colors focus-within:ring-2 focus-within:ring-gold/30">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={trackQuery}
                onChange={(e) => { setTrackQuery(e.target.value); setDoTrack(false); }}
                onKeyDown={(e) => e.key === "Enter" && trackQuery.length >= 5 && setDoTrack(true)}
                placeholder="B-Form, Reference No., or Phone"
                className="h-11 min-w-0 flex-1 bg-transparent text-sm font-semibold tracking-wide outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground/70"
              />
              <button
                type="button"
                onClick={() => setDoTrack(true)}
                disabled={trackQuery.length < 5 || trackLoading}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-none border-[1.5px] border-foreground bg-gold px-5 text-xs font-bold text-gold-ink shadow-[0_2px_0_hsl(var(--foreground))] transition-all active:translate-y-[1px] active:shadow-none disabled:opacity-50 disabled:shadow-none"
              >
                {trackLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                Track
              </button>
            </div>

            {/* Forgot reference note */}
            <div className="text-center mb-6 mt-3">
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Forgot your reference number? Search by your contact number or B-Form number instead. Only your
                own application (matched by exact number) is shown — your B-Form number is never displayed publicly.
              </p>
            </div>

            {trackLoading && (
              // Skeleton of the application-status cards that are coming —
              // gray blocks shaped like the page, not a spinning circle.
              <div className="space-y-2.5" role="status" aria-label="Searching">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="sk-block sk-stagger rounded-2xl border border-border/60 p-4" style={{ "--sk-i": i } as CSSProperties}>
                    <div className="sk-block mb-2 h-4 w-1/3 rounded-sm" />
                    <div className="sk-block mb-1.5 h-3 w-2/3 rounded-sm" />
                    <div className="sk-block h-3 w-1/2 rounded-sm" />
                  </div>
                ))}
              </div>
            )}
            {doTrack && !trackLoading && trackResults && trackResults.length === 0 && (
              <div className="text-center py-10">
                <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No application found for this query.</p>
                <p className="text-xs text-muted-foreground mt-1">Check your B-Form, reference, or contact number and try again.</p>
              </div>
            )}
            {!trackLoading && trackResults && trackResults.length > 0 && (
              <div className="space-y-4">
                {trackResults.map((r: any, i: number) => (
                  <Suspense key={i} fallback={<div className="h-40 rounded-2xl bg-muted" aria-label="Loading result" />}><TrackResult result={r} /></Suspense>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
    </PageLayout>
  );
};

export default Admission;

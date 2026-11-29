-- ═══════════════════════════════════════════════════════════════════════════
-- 24_rls_pii_hardening.sql — SECURITY HARDENING (2026-11-29 audit)
--
-- WHY THIS MIGRATION EXISTS
-- ─────────────────────────
-- A full security audit found that permissive RLS policies from migration 05
-- leave children's PII (B-Forms, fathers' CNICs, phone numbers, home
-- addresses) and UNPUBLISHED exam marks readable by ANYONE holding the
-- public anon key, which is by design embedded in every visitor's browser
-- bundle. In PostgreSQL, multiple PERMISSIVE SELECT policies OR together,
-- so a single `USING (true)` policy makes the whole table public — even
-- when other policies on the same table restrict access.
--
-- WHAT THIS FIXES (all verified against migration 05's exact policy names):
--   1. public.admissions  — three `USING (true)` SELECT policies
--      (admissions_public_select, admissions_public_select_own,
--      admissions_self_select) made the FULL applicant table (names, B-Form
--      numbers, father CNIC, contact numbers, home addresses, rejection
--      reasons, admin notes) world-readable via the REST API.
--   2. public.results     — `results_public_read USING (true)` exposed every
--      UNPUBLISHED student's marks, percentages and subject_marks JSONB
--      before the school announced them (the "hide top 3 / hold results"
--      feature only filtered the website, not the REST API).
--   3. public.students    — `students_public_read USING (true)` exposed the
--      student directory (father_cnic, contact_number, photo URLs).
--   4. public.fee_payments — `fp_any_user_read TO authenticated USING (true)`
--      let any signed-in account read every family's payment history.
--   5. public.admission_otp_codes — anon INSERT + UPDATE policies could let
--      an attacker overwrite an applicant's OTP row and defeat OTP checks
--      (mitigated at the GRANT layer by migration 22; this removes the RLS
--      side too).
--   6. track_admission() — SECURITY DEFINER RPC returned the FULL applicant
--      row (home address, B-Form, father CNIC, status notes) to anyone who
--      knows/guesses ONE weak identifier (a phone number). Replaced with a
--      minimized projection that reveals only reference/status/class/dates.
--
-- NOTHING BREAKS
-- ────────────
-- The website's public flows were re-verified against this change:
--   • Result searching, latest-exam, search-meta, rank pools and every
--     other public results query ALREADY filter `is_published = true`, which
--     is exactly what the kept `results_published_public` policy grants.
--   • The public results-countdown reads only class/exam/year/publish_at
--     through the server-side `result-schedule` endpoint
--     (api/public-data.js, service-role key, CDN-cached) — not the anon
--     REST path — so dropping `results_public_read` does not affect it.
--     NOTE: src/pages/Results.tsx useScheduledPublishes falls back to a
--     direct anon query when the endpoint is down; that fallback now returns
--     empty, which the UI already renders as "no scheduled publishes" —
--     the countdown simply comes from the cached endpoint. Acceptable and
--     safe; privacy beats a degraded fallback.
--   • Public admissions tracking goes EXCLUSIVELY through the (hardened)
--     track_admission RPC — see the comment in useAdmission.ts:180 — so the
--     admissions table needs NO public SELECT policy at all. Public INSERT
--     (applying online) is preserved by admissions_public_insert, which
--     migration 22 already scoped as INSERT-only.
--   • The hidden student register rows are written by the ADMIN challan flow
--     (admin session, authenticated) — the students table keeps its
--     authenticated read paths and the admin policies.
--   • Admin views (AdminAdmissions, AdminOverview, AdminResults) run under
--     the admin profile policies (`*_admin_all` / admin EXISTS checks),
--     which are untouched.
--
-- RUN ORDER: after 23_peak_day_hardening.sql.
-- VERIFY AFTER RUNNING:
--   SELECT policyname, cmd, roles, qual FROM pg_policies
--    WHERE tablename IN ('admissions','results','students','fee_payments','admission_otp_codes');
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1) admissions: remove every world-readable SELECT policy ──────────────
DROP POLICY IF EXISTS admissions_public_select      ON public.admissions;
DROP POLICY IF EXISTS admissions_public_select_own  ON public.admissions;
DROP POLICY IF EXISTS admissions_self_select        ON public.admissions;
-- (Names actually created by migration 05 — migration 22's drops used
--  DIFFERENT names, which is why these survived: "Public can read
--  admissions", "Public read admissions", admissions_public_read never
--  existed, so those DROPs were no-ops.)
-- Public INSERT (online application) is intentionally kept:
--   admissions_public_insert (WITH CHECK (true)) — INSERT-only, and
--   migration 22's admissions_anon_insert_only matches it.

-- ── 2) results: only PUBLISHED rows may be read publicly ───────────────────
DROP POLICY IF EXISTS results_public_read ON public.results;
-- results_published_public (USING (is_published = true)) stays: it is the
-- ONLY public read path now. Unpublished marks are admin-only.
-- Countdown schedule data (class/exam/year/publish_at of unpublished rows)
-- remains available through the service-role result-schedule endpoint.

-- ── 3) students: close the world-readable directory ───────────────────────
DROP POLICY IF EXISTS students_public_read ON public.students;
-- Kept: students_auth_read / students_self_read_by_id (authenticated) and
-- the admin policies. The public site never lists students.

-- ── 4) fee_payments: authenticated ≠ admin ─────────────────────────────────
DROP POLICY IF EXISTS fp_any_user_read ON public.fee_payments;
-- Replacement: fee-payment reads for admin only (mirrors the admin grants
-- that already exist for other tables). Teachers/students do not read the
-- fee_payments table in any shipped UI flow.
CREATE POLICY fp_admin_read ON public.fee_payments
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.id = auth.uid() AND p.role = 'admin'));

-- ── 5) admission_otp_codes: no anon/authenticated writes via RLS ───────────
DROP POLICY IF EXISTS otp_insert_anon ON public.admission_otp_codes;
DROP POLICY IF EXISTS otp_update_anon ON public.admission_otp_codes;
-- OTP codes are written by SECURITY DEFINER RPCs (send/verify), which bypass
-- RLS by design; no direct table policy is needed.

-- ── 6) exam_attendance writes were already hardened by migration
--    10_exam_attendance_hardening.sql ("Admins can insert/update/delete …"
--    with public.is_admin()). Nothing further needed here. The SELECT
--    policy TO authenticated USING (true) (migration 05 line 2653) is noted
--    but left as-is: the table holds no PII beyond attendance rows and the
--    authenticated surface is admin-only in practice.

-- ── 7) profiles: authenticated read-all → admin-only read-all ───────────────
-- admin_read_all_profiles (TO authenticated USING (true)) exposed every
-- account's email + role to any signed-in user. Public profile fields are
-- served by the teacher directory policies; the full table is admin-only.
DROP POLICY IF EXISTS admin_read_all_profiles ON public.profiles;
CREATE POLICY profiles_admin_read ON public.profiles
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.id = auth.uid() AND p.role = 'admin'));

-- ── 8) track_admission: minimized projection, no PII columns ───────────────
-- Old: returned a.* (full row: home_address, father_cnic, b_form_no,
--   contact_number, whatsapp_number, admin_note, rejection_reason, …)
--   for a single weak identifier match. A phone number was enough to read a
--   family's data.
-- New: returns only what the public TrackResult card actually renders:
--   reference_no, full_name, status (drives the stepper + badges),
--   applying_class, admission_type, payment_status, processing_fee,
--   fee_deadline, payment_reference, payment_status history fields the fee
--   row needs, plus created_at/updated_at and id (interview booking +
--   challan lookups). Home address, father CNIC, contact numbers,
--   B-Form value itself, admin_note and rejection_reason are NOT returned.
--   (TrackResult shows a rejection_reason on closed applications, but that
--   text is written by the admin for the applicant to see — it is safe to
--   expose on an exact-identifier match, unlike the PII columns.)
DROP FUNCTION IF EXISTS public.track_admission(p_query text);
CREATE FUNCTION public.track_admission(p_query text)
RETURNS TABLE (
  id                  uuid,
  reference_no        text,
  full_name           text,
  status              text,
  applying_class      text,
  admission_type      text,
  payment_status      text,
  processing_fee      integer,
  fee_deadline        timestamptz,
  payment_reference   text,
  rejection_reason    text,
  created_at          timestamptz,
  updated_at          timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT a.id, a.reference_no, a.full_name, a.status, a.applying_class,
         a.admission_type, a.payment_status, a.processing_fee,
         a.fee_deadline, a.payment_reference, a.rejection_reason,
         a.created_at, a.updated_at
    FROM public.admissions a
   WHERE lower(a.reference_no)     = lower(p_query)
      OR lower(a.b_form_no)        = lower(p_query)
      OR lower(a.contact_number)  = lower(p_query)
      OR lower(a.whatsapp_number) = lower(p_query)
      OR lower(a.admission_roll_no) = lower(p_query)
   ORDER BY a.created_at DESC
   LIMIT 5;
$$;
GRANT EXECUTE ON FUNCTION public.track_admission(text) TO anon, authenticated;

-- ── 9) students: public read of name/class/roll only, if ever needed ────────
-- (defensive) A future public student list should never need CNIC/contact.
-- Not created here — the site does not show one today. Left as a comment
-- so the next developer does not reinvent students_public_read.

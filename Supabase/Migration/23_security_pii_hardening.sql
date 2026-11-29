-- ═══════════════════════════════════════════════════════════════════════════
-- 23_security_pii_hardening.sql
-- Security hardening: privacy (RLS), admin checks, safe admission submit/track.
-- Replaces the old 24_rls_pii_hardening + 25_secure_public_admission_submit +
-- 26_fix_profiles_rls_recursion (all merged here, in the correct order).
--
-- RUN ORDER : after 22_admission_board_compliance.sql, BEFORE
--             24_peak_day_performance_hardening.sql.
-- SAFE TO RE-RUN: yes (every statement is idempotent). Deletes no school data.
--
-- WHAT IT DOES
--   1. is_admin() is the single admin check (SECURITY DEFINER → no RLS loop).
--   2. profiles    : read-all becomes admin-only; the old recursive policy
--                    ("infinite recursion detected in policy for relation
--                    profiles", the cause of "Couldn't load the applications")
--                    is never created; any signed-in user can no longer
--                    update OTHER people's profiles.
--   3. admissions  : no public SELECT (B-Form, CNIC, phones, addresses stay
--                    private); public INSERT kept; admin full access.
--   4. results     : public sees PUBLISHED rows only.
--   5. students    : directory no longer world-readable.
--   6. fee_payments: admin-only read/write (students keep their own rows).
--   7. admission_otp_codes: no direct anon/authenticated policies.
--   8. track_admission()           : minimal projection, no PII columns.
--   9. submit_admission_public_v2(): server-side insert (client never needs
--                    INSERT ... RETURNING, which would need a SELECT policy).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1) Admin check (kept safe + callable by signed-in users) ───────────────
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin');
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;

-- ── 2) profiles ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_read_all_profiles   ON public.profiles;
DROP POLICY IF EXISTS profiles_admin_read       ON public.profiles;
CREATE POLICY profiles_admin_read ON public.profiles
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- was: FOR UPDATE USING (true) → any signed-in user could edit anyone's profile
DROP POLICY IF EXISTS admin_update_all_profiles ON public.profiles;
CREATE POLICY admin_update_all_profiles ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ── 3) admissions ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS admissions_public_select     ON public.admissions;
DROP POLICY IF EXISTS admissions_public_select_own ON public.admissions;
DROP POLICY IF EXISTS admissions_self_select       ON public.admissions;
DROP POLICY IF EXISTS admissions_admin_all         ON public.admissions;
CREATE POLICY admissions_admin_all ON public.admissions
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
-- admissions_public_insert (INSERT only) from files 05/22 stays.

-- ── 4) results: public reads published rows only ───────────────────────────
DROP POLICY IF EXISTS results_public_read ON public.results;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
                 AND tablename='results' AND policyname='results_published_public') THEN
    CREATE POLICY results_published_public ON public.results
      FOR SELECT USING (is_published = true);
  END IF;
END $$;

-- ── 5) students ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS students_public_read ON public.students;

-- ── 6) fee_payments: admin only (students keep fp_student_own / class read) ─
DROP POLICY IF EXISTS fp_any_user_read                            ON public.fee_payments;
DROP POLICY IF EXISTS "Authenticated users can read fee_payments"   ON public.fee_payments;
DROP POLICY IF EXISTS "Authenticated users can insert fee_payments" ON public.fee_payments;
DROP POLICY IF EXISTS "Authenticated users can update fee_payments" ON public.fee_payments;
DROP POLICY IF EXISTS "Authenticated users can delete fee_payments" ON public.fee_payments;
DROP POLICY IF EXISTS fp_admin_all  ON public.fee_payments;
DROP POLICY IF EXISTS fp_admin_read ON public.fee_payments;
CREATE POLICY fp_admin_all ON public.fee_payments
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ── 7) admission_otp_codes: written only by SECURITY DEFINER RPCs ──────────
DROP POLICY IF EXISTS otp_insert_anon ON public.admission_otp_codes;
DROP POLICY IF EXISTS otp_update_anon ON public.admission_otp_codes;

-- ── 8) track_admission: minimal fields, no PII ─────────────────────────────
DROP FUNCTION IF EXISTS public.track_admission(text);
CREATE FUNCTION public.track_admission(p_query text)
RETURNS TABLE (
  id                uuid,
  reference_no      text,
  full_name         text,
  status            text,
  applying_class    text,
  admission_type    text,
  payment_status    text,
  processing_fee    integer,
  fee_deadline      timestamptz,
  payment_reference text,
  rejection_reason  text,
  created_at        timestamptz,
  updated_at        timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT a.id, a.reference_no, a.full_name, a.status, a.applying_class,
         a.admission_type, a.payment_status, a.processing_fee,
         a.fee_deadline, a.payment_reference, a.rejection_reason,
         a.created_at, a.updated_at
    FROM public.admissions a
   WHERE lower(a.reference_no)       = lower(p_query)
      OR lower(a.b_form_no)          = lower(p_query)
      OR lower(a.contact_number)     = lower(p_query)
      OR lower(a.whatsapp_number)    = lower(p_query)
      OR lower(a.admission_roll_no)  = lower(p_query)
   ORDER BY a.created_at DESC
   LIMIT 5;
$$;
REVOKE ALL ON FUNCTION public.track_admission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_admission(text) TO anon, authenticated, service_role;

-- ── 9) Public admission submit (server-side) ───────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_admission_public_v2(
  p_full_name             text,
  p_father_name           text,
  p_date_of_birth         date    DEFAULT NULL,
  p_b_form_no             text    DEFAULT NULL,
  p_contact_number        text    DEFAULT NULL,
  p_whatsapp_number       text    DEFAULT NULL,
  p_home_address          text    DEFAULT NULL,
  p_gender                text    DEFAULT NULL,
  p_applying_class        text    DEFAULT NULL,
  p_admission_type        text    DEFAULT 'fresh',
  p_previous_school       text    DEFAULT NULL,
  p_previous_class        text    DEFAULT NULL,
  p_previous_marks        text    DEFAULT NULL,
  p_year_of_passing       text    DEFAULT NULL,
  p_father_cnic           text    DEFAULT NULL,
  p_occupation            text    DEFAULT NULL,
  p_previous_board        text    DEFAULT NULL,
  p_board_enrollment_no   text    DEFAULT NULL,
  p_board_roll_no         text    DEFAULT NULL,
  p_previous_result       text    DEFAULT NULL,
  p_slc_no                text    DEFAULT NULL,
  p_slc_date              date    DEFAULT NULL,
  p_migration_cert_no     text    DEFAULT NULL,
  p_previously_enrolled   boolean DEFAULT false
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id  uuid;
  v_ref text;
BEGIN
  INSERT INTO public.admissions (
    reference_no, full_name, father_name, date_of_birth, b_form_no,
    contact_number, whatsapp_number, home_address, gender, applying_class,
    admission_type, previous_school, previous_class, previous_marks,
    year_of_passing, father_cnic, occupation, previous_board,
    board_enrollment_no, board_roll_no, previous_result, slc_no, slc_date,
    migration_cert_no, previously_enrolled
  ) VALUES (
    '', p_full_name, p_father_name, p_date_of_birth, p_b_form_no,
    p_contact_number, p_whatsapp_number, p_home_address, p_gender, p_applying_class,
    p_admission_type::public.admission_type, p_previous_school, p_previous_class, p_previous_marks,
    p_year_of_passing, p_father_cnic, p_occupation, p_previous_board,
    p_board_enrollment_no, p_board_roll_no, p_previous_result, p_slc_no, p_slc_date,
    p_migration_cert_no, COALESCE(p_previously_enrolled, false)
  )
  RETURNING id, reference_no INTO v_id, v_ref;

  RETURN json_build_object('id', v_id, 'reference_no', v_ref);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_admission_public_v2(
  text, text, date, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text,
  text, date, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_admission_public_v2(
  text, text, date, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text,
  text, date, text, boolean) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY (read-only):
--   select tablename, policyname, cmd, roles from pg_policies
--    where tablename in ('admissions','results','students','fee_payments','profiles','admission_otp_codes')
--    order by 1,2;

-- 25_secure_public_admission_submit.sql
-- Keep public admission submission server-side after admissions SELECT was
-- hardened in migration 24. The client must never use INSERT ... RETURNING
-- against admissions because that requires a public SELECT policy and would
-- expose applicant PII.

CREATE OR REPLACE FUNCTION public.submit_admission_public_v2(
  p_full_name             text,
  p_father_name           text,
  p_date_of_birth         date DEFAULT NULL,
  p_b_form_no             text DEFAULT NULL,
  p_contact_number         text DEFAULT NULL,
  p_whatsapp_number        text DEFAULT NULL,
  p_home_address           text DEFAULT NULL,
  p_gender                text DEFAULT NULL,
  p_applying_class        text DEFAULT NULL,
  p_admission_type        text DEFAULT 'fresh',
  p_previous_school       text DEFAULT NULL,
  p_previous_class        text DEFAULT NULL,
  p_previous_marks        text DEFAULT NULL,
  p_year_of_passing       text DEFAULT NULL,
  p_father_cnic           text DEFAULT NULL,
  p_occupation            text DEFAULT NULL,
  p_previous_board        text DEFAULT NULL,
  p_board_enrollment_no   text DEFAULT NULL,
  p_board_roll_no         text DEFAULT NULL,
  p_previous_result       text DEFAULT NULL,
  p_slc_no                text DEFAULT NULL,
  p_slc_date              date DEFAULT NULL,
  p_migration_cert_no     text DEFAULT NULL,
  p_previously_enrolled   boolean DEFAULT false
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id  uuid;
  v_ref text;
BEGIN
  INSERT INTO public.admissions (
    reference_no,
    full_name,
    father_name,
    date_of_birth,
    b_form_no,
    contact_number,
    whatsapp_number,
    home_address,
    gender,
    applying_class,
    admission_type,
    previous_school,
    previous_class,
    previous_marks,
    year_of_passing,
    father_cnic,
    occupation,
    previous_board,
    board_enrollment_no,
    board_roll_no,
    previous_result,
    slc_no,
    slc_date,
    migration_cert_no,
    previously_enrolled
  ) VALUES (
    '',
    p_full_name,
    p_father_name,
    p_date_of_birth,
    p_b_form_no,
    p_contact_number,
    p_whatsapp_number,
    p_home_address,
    p_gender,
    p_applying_class,
    p_admission_type::public.admission_type,
    p_previous_school,
    p_previous_class,
    p_previous_marks,
    p_year_of_passing,
    p_father_cnic,
    p_occupation,
    p_previous_board,
    p_board_enrollment_no,
    p_board_roll_no,
    p_previous_result,
    p_slc_no,
    p_slc_date,
    p_migration_cert_no,
    COALESCE(p_previously_enrolled, false)
  )
  RETURNING id, reference_no INTO v_id, v_ref;

  RETURN json_build_object('id', v_id, 'reference_no', v_ref);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_admission_public_v2(
  text, text, date, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text,
  text, date, text, boolean
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_admission_public_v2(
  text, text, date, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text,
  text, date, text, boolean
) TO anon, authenticated, service_role;

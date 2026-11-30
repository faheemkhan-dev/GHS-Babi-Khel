-- Exam roll numbers can be generated from an imported CSV roster.
-- CSV roster IDs are client-generated UUIDs and do not exist in the legacy
-- public.students table, so this table must not enforce that obsolete FK.
ALTER TABLE public.exam_roll_numbers
  DROP CONSTRAINT IF EXISTS exam_roll_numbers_student_id_fkey;

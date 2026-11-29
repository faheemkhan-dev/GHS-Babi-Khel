-- 26_fix_profiles_rls_recursion.sql
-- FIX: Admin > Admission Applications shows "Couldn't load the applications".
--
-- CAUSE: migration 24 created profiles_admin_read on public.profiles with a
-- sub-query on public.profiles itself. Postgres rejects this with
--   "infinite recursion detected in policy for relation profiles"
-- and every policy that checks admin-ness through profiles (admissions_admin_all,
-- fp_admin_read, ...) then fails too, so the admissions SELECT errors out.
--
-- FIX: check the role through public.is_admin() (SECURITY DEFINER, bypasses RLS),
-- which cannot recurse. Security is unchanged: admin-only read of all profiles.
-- Safe to run more than once.

DROP POLICY IF EXISTS profiles_admin_read ON public.profiles;
CREATE POLICY profiles_admin_read ON public.profiles
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS admissions_admin_all ON public.admissions;
CREATE POLICY admissions_admin_all ON public.admissions
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS fp_admin_read ON public.fee_payments;
CREATE POLICY fp_admin_read ON public.fee_payments
  FOR SELECT TO authenticated
  USING (public.is_admin());

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════
-- 24_peak_day_performance_hardening.sql — result day / exam day / admission season
-- Source: Supabase read-only audit of 27 Nov 2026, checked against files 00-23.
-- ═══════════════════════════════════════════════════════════════════════
-- RUN ORDER:  after 23_security_pii_hardening.sql (this file must come AFTER it:
--             section F removes duplicate policies and must see the already-
--             tightened policy set). Run whole, in one go. Then re-run file 14
--             (idempotent; it wraps auth.uid() in the policies).
-- SAFE TO RE-RUN: yes. Nothing here deletes school data. Every dropped /
-- replaced policy and every publication change is logged in
-- public.z_migration24_backup so it can be undone (ROLLBACK at the bottom).
--
-- WHAT IT DOES
--   A. Function EXECUTE lockdown   (audit: 25 anon + 86 authenticated SECURITY DEFINER)
--   B. Realtime publication trim   (audit: #1 compute — Realtime WAL polling)
--   C. Cheaper push_signature() + push_tick() safety net every 30 min, not 15
--   D. Cron consolidation          (two jobs both trimmed net._http_response)
--   E. Index the unindexed foreign keys (audit: 21)
--   F. Remove provably-redundant RLS policies (audit: 403 multiple-permissive)
--   G. Autovacuum for the tiny, hot push_state table (91 % dead rows)
--   H. Retention for expired OTP codes only (payment/audit tables are kept)
--
-- NOT DONE ON PURPOSE
--   • The 97 "unused" indexes are NOT dropped: idx_scan = 0 only means "not used
--     since the stats reset"; many exist for result/admission/exam days.
--     Use query M-3 at the bottom after one real peak and decide index by index.
--   • No policy is TIGHTENED here (only duplicates removed) because I cannot see
--     the live policy text. See the two SECURITY NOTES in section F.
-- ═══════════════════════════════════════════════════════════════════════

-- Undo log for everything that is dropped/changed below.
CREATE TABLE IF NOT EXISTS public.z_migration24_backup (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL,          -- 'policy' | 'publication' | 'cron'
  object     text NOT NULL,
  restore_sql text NOT NULL,
  logged_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.z_migration24_backup ENABLE ROW LEVEL SECURITY;      -- no policies = server/admin only
REVOKE ALL ON public.z_migration24_backup FROM PUBLIC, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════
-- A. FUNCTION EXECUTE LOCKDOWN
-- WHY: files 20 and 22 added ~30 functions AFTER the default-deny sweep of file 16,
--      and a new function in Supabase is executable by anon/PUBLIC until revoked.
--      REVOKE ... FROM anon alone is not enough while PUBLIC still holds EXECUTE.
-- RESULT: anon can call only the RPCs the public pages really call (verified by
--      grep of src/ and api/); trigger functions need no grant at all (Postgres
--      checks EXECUTE when the trigger is CREATED, never when it fires);
--      server-only functions are service_role only.
-- ═══════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  r record;
  v_anon_ok text[] := ARRAY[
    'submit_admission_public','track_admission','book_interview_slot','cancel_interview_booking',
    'increment_download_count','increment_chapter_views','cast_poll_vote','get_my_poll_vote',
    'notify_admin_contact','get_class_exam_average','search_result_card','get_result_ranks',
    'admission_proceed_payment','admission_portal_state','admission_merit_lists_public',
    'admission_merit_list_view','admission_class_seats_list',
    'admission_bform_digits',   -- pure text helper (no data access), kept callable so no invoker-rights path can break
    'submit_admission_public_v2','is_admin'   -- file 23: public submit RPC + admin check used inside RLS policies
  ];
  v_server_only text[] := ARRAY[
    'push_ping','push_auto_publish','push_tick','push_signature','push_configure','push_ping_trigger',
    'admission_payment_context','admission_safepay_apply'
  ];
BEGIN
  FOR r IN
    SELECT p.oid, p.proname AS fn, pg_get_function_identity_arguments(p.oid) AS args,
           (p.prorettype = 'pg_catalog.trigger'::regtype) AS is_trigger
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon', r.fn, r.args);

    IF r.is_trigger OR r.fn = ANY (v_server_only) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM authenticated', r.fn, r.args);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', r.fn, r.args);
    END IF;

    IF r.fn = ANY (v_anon_ok) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO anon', r.fn, r.args);
    END IF;

    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', r.fn, r.args);

    -- search_path pin for SECURITY DEFINER functions created after file 16
    IF NOT EXISTS (SELECT 1 FROM pg_proc q, unnest(coalesce(q.proconfig, '{}')) c
                   WHERE q.oid = r.oid AND c LIKE 'search_path=%') THEN
      EXECUTE format('ALTER FUNCTION public.%I(%s) SET search_path = public, extensions', r.fn, r.args);
    END IF;
  END LOOP;
END $$;

-- Stop Supabase's own default grant from re-opening NEW functions to anon.
-- (The PUBLIC default cannot be removed per schema, so after adding any new
--  function simply re-run this file: section A is a cheap sweep.)
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;


-- ═══════════════════════════════════════════════════════════════════════
-- B. REALTIME PUBLICATION TRIM
-- WHY: the #1 compute line in pg_stat_statements is Realtime reading the WAL
--      (263,544 calls, ~2,372 s) plus 5,295 publication-table discovery calls.
--      Every table in the publication is decoded on every write. The app listens
--      to exactly TWO tables (verified: src/hooks/useExamSeating.ts → exam_attendance,
--      src/contexts/AuthContext.tsx → profiles), nothing else.
-- UNDO: restore_sql rows with kind = 'publication' (see ROLLBACK).
-- ═══════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  r record;
  v_t text;
  v_keep text[] := ARRAY['profiles','exam_attendance'];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'supabase_realtime publication not found — skipped';
    RETURN;
  END IF;
  IF (SELECT puballtables FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'publication is FOR ALL TABLES — change it in Dashboard → Database → Publications';
    RETURN;
  END IF;

  FOR r IN SELECT schemaname, tablename FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND NOT (schemaname = 'public' AND tablename = ANY (v_keep))
  LOOP
    INSERT INTO public.z_migration24_backup(kind, object, restore_sql)
    VALUES ('publication', r.schemaname || '.' || r.tablename,
            format('ALTER PUBLICATION supabase_realtime ADD TABLE %I.%I;', r.schemaname, r.tablename));
    EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE %I.%I', r.schemaname, r.tablename);
    RAISE NOTICE 'removed from supabase_realtime: %.%', r.schemaname, r.tablename;
  END LOOP;

  -- make sure the two live features still work
  FOREACH v_t IN ARRAY v_keep LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_t)
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_t);
    END IF;
  END LOOP;
END $$;


-- ═══════════════════════════════════════════════════════════════════════
-- C. PUSH: cheaper signature, safety-net ping every 30 min instead of 15
-- WHY: push_signature() = 4,377 calls × 152 ms; push_tick() = 10,807 calls × 109 ms.
--      The signature built long string_agg lists and md5'd them for six tables on
--      every call. Same change detection (row count + order-independent hash of the
--      ids), no sorting of big strings, no md5 of 200-3000 ids. Same JSON keys
--      (cur / prev / retry), same row sets as file 12, so api/_lib/push-core.js
--      needs no change. The first run after deploy sees "cur" differ once → one
--      harmless full dispatch pass (the dispatcher's own 'seen' list prevents
--      re-sending old notifications).
--      push_tick(): instant DB triggers already push every change; the periodic
--      ping is only a safety net, so it now fires about every 30 minutes (:02, :32).
--      Due scheduled results are still checked every 5 minutes.
-- UNDO: re-run file 12 (it re-creates the previous versions).
-- ═══════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.push_signature()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'cur', md5(concat_ws('|',
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(x.id::text, 0)), 0)::text
         FROM (SELECT id FROM public.notices WHERE is_published IS TRUE
               ORDER BY created_at DESC, id LIMIT 200) x),
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(x.id::text, 0)), 0)::text
         FROM (SELECT id FROM public.merit_lists WHERE is_published IS TRUE
               ORDER BY id LIMIT 500) x),
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(x.id::text, 0)), 0)::text
         FROM (SELECT id FROM public.exam_roll_sessions WHERE is_published IS TRUE
               ORDER BY created_at DESC, id LIMIT 200) x),
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(x.k, 0)), 0)::text
         FROM (SELECT DISTINCT (class || '|' || exam_type || '|' || year::text) AS k
               FROM public.results WHERE is_published IS TRUE) x),
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(x.id::text, 0)), 0)::text
         FROM (SELECT id FROM public.exam_schedule ORDER BY id LIMIT 3000) x),
      (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(a.reference_no || ':' || a.status::text, 0)), 0)::text
         FROM public.admissions a
        WHERE a.reference_no IN (SELECT s.admission_ref FROM public.push_subscriptions s
                                  WHERE s.admission_ref IS NOT NULL))
    )),
    'prev',  (SELECT value->>'_sig' FROM public.push_state WHERE key = 'seen'),
    'retry', coalesce((SELECT coalesce(value->'_tries', '{}'::jsonb) <> '{}'::jsonb
                         FROM public.push_state WHERE key = 'seen'), false)
  );
$$;
REVOKE ALL ON FUNCTION public.push_signature() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_signature() TO service_role;

CREATE OR REPLACE FUNCTION public.push_tick()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.results
              WHERE is_published = false AND publish_at IS NOT NULL AND publish_at <= now()) THEN
    PERFORM public.push_auto_publish();
  ELSIF (extract(minute FROM now())::int % 30) < 5 THEN
    PERFORM public.push_ping();           -- safety net only (≈ :02 and :32)
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;  -- a cron tick must never raise
END $$;
REVOKE ALL ON FUNCTION public.push_tick() FROM PUBLIC, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════
-- D. CRON CONSOLIDATION
-- WHY: 'ghs-log-trim' (file 17) already trims cron.job_run_details AND
--      net._http_response to 1 day; 'ghs-net-cleanup' (file 09) and
--      'ghs-cron-cleanup' (file 12) repeat the same deletes with a 2-day window.
--      Removed only if ghs-log-trim exists, so cleanup can never end up with none.
-- UNDO: restore_sql rows with kind = 'cron'.
-- ═══════════════════════════════════════════════════════════════════════
DO $$
DECLARE j record;
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ghs-log-trim') THEN
    FOR j IN SELECT jobid, jobname, schedule, command FROM cron.job
             WHERE jobname IN ('ghs-net-cleanup', 'ghs-cron-cleanup')
    LOOP
      INSERT INTO public.z_migration24_backup(kind, object, restore_sql)
      VALUES ('cron', j.jobname,
              format('SELECT cron.schedule(%L, %L, %L);', j.jobname, j.schedule, j.command));
      PERFORM cron.unschedule(j.jobid);
      RAISE NOTICE 'unscheduled duplicate cleanup job %', j.jobname;
    END LOOP;
  ELSE
    RAISE NOTICE 'ghs-log-trim not found — cleanup jobs left untouched (run file 17 first)';
  END IF;
END $$;


-- ═══════════════════════════════════════════════════════════════════════
-- E. INDEX THE UNINDEXED FOREIGN KEYS  (audit: 21)
-- WHY: without an index on the referencing column, every DELETE/UPDATE of a parent
--      row scans the child table, and joins on it are sequential.
--      One index per FK, named idx_fk_<table>_<columns>; skipped when any index
--      already starts with those columns. site_visits is skipped on purpose
--      (the write-heavy table; file 13 already keeps its one partial FK index).
-- UNDO: DROP INDEX public.idx_fk_...;  (list: select indexname from pg_indexes
--       where schemaname='public' and indexname like 'idx\_fk\_%';)
-- ═══════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  r record;
  v_idx text;
BEGIN
  FOR r IN
    SELECT c.conrelid, cl.relname AS tbl, c.conkey,
           (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
              FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS cols,
           (SELECT string_agg(a.attname, '_' ORDER BY k.ord)
              FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS colnames
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE c.contype = 'f'
      AND n.nspname = 'public'
      AND cl.relkind = 'r'
      AND cl.relname <> 'site_visits'
      AND NOT EXISTS (
            SELECT 1 FROM pg_index i
            WHERE i.indrelid = c.conrelid
              AND i.indpred IS NULL
              AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey)
  LOOP
    v_idx := left('idx_fk_' || r.tbl || '_' || r.colnames, 63);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', v_idx, r.tbl, r.cols);
    RAISE NOTICE 'FK index: % on public.% (%)', v_idx, r.tbl, r.cols;
  END LOOP;
END $$;


-- ═══════════════════════════════════════════════════════════════════════
-- F. REMOVE PROVABLY-REDUNDANT RLS POLICIES  (audit: 403 multiple-permissive)
-- Postgres ORs all PERMISSIVE policies for a role+command, so every extra policy
-- is evaluated for nothing once one of them already allows every row. Rules
-- (each one leaves the set of visible/writable rows EXACTLY the same):
--   F1. A table that has a PERMISSIVE  FOR SELECT TO PUBLIC USING (true)  policy
--       keeps ONE such policy ("keeper"). Every OTHER permissive SELECT-only policy
--       on that table is redundant → dropped.
--   F2. On those same tables, a permissive  FOR ALL  policy is replaced by three
--       policies (INSERT / UPDATE / DELETE) with the same roles and expressions —
--       its SELECT part was already covered by the keeper, and removing it is what
--       clears the "multiple permissive policies" warning for SELECT.
--   F3. A permissive policy whose condition is literally false (e.g. "No anonymous
--       access") grants nothing → dropped. (RESTRICTIVE policies are never touched.)
-- Every original is stored as CREATE POLICY text in z_migration24_backup.
-- Tables WITHOUT a true-for-everyone SELECT policy (e.g. exam_roll_sessions,
-- fee tables) are left alone — merging those needs the live policy text; see M-4.
-- ═══════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  t record;
  p record;
  v_keeper name;
  v_roles text;
  v_q text;
  v_c text;
  v_cmd text;
  v_sql text;
  v_base text;
BEGIN
  FOR t IN
    SELECT DISTINCT c.oid AS relid, n.nspname AS sch, c.relname AS tbl
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
  LOOP
    -- ── F3: permissive "false" policies
    FOR p IN
      SELECT pol.* FROM pg_policy pol
      WHERE pol.polrelid = t.relid AND pol.polpermissive
        AND replace(coalesce(pg_get_expr(pol.polqual, pol.polrelid), ''), ' ', '') = 'false'
        AND (pol.polwithcheck IS NULL
             OR replace(pg_get_expr(pol.polwithcheck, pol.polrelid), ' ', '') = 'false')
    LOOP
      v_roles := CASE WHEN p.polroles = '{0}'::oid[] THEN 'public'
                      ELSE (SELECT string_agg(quote_ident(rolname), ', ') FROM pg_roles WHERE oid = ANY (p.polroles)) END;
      v_cmd := CASE p.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE'
                             WHEN 'd' THEN 'DELETE' ELSE 'ALL' END;
      INSERT INTO public.z_migration24_backup(kind, object, restore_sql)
      VALUES ('policy', t.tbl || '.' || p.polname,
              format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR %s TO %s USING (false);',
                     p.polname, t.tbl, v_cmd, v_roles));
      EXECUTE format('DROP POLICY %I ON public.%I', p.polname, t.tbl);
      RAISE NOTICE 'F3 dropped no-op policy % on %', p.polname, t.tbl;
    END LOOP;

    -- ── find the keeper: permissive SELECT policy, TO PUBLIC, USING (true)
    SELECT pol.polname INTO v_keeper
    FROM pg_policy pol
    WHERE pol.polrelid = t.relid AND pol.polpermissive AND pol.polcmd = 'r'
      AND pol.polroles = '{0}'::oid[]
      AND replace(coalesce(pg_get_expr(pol.polqual, pol.polrelid), ''), ' ', '') = 'true'
    ORDER BY pol.polname
    LIMIT 1;

    CONTINUE WHEN v_keeper IS NULL;

    -- ── F1: other permissive SELECT-only policies are redundant
    FOR p IN
      SELECT pol.* FROM pg_policy pol
      WHERE pol.polrelid = t.relid AND pol.polpermissive AND pol.polcmd = 'r'
        AND pol.polname <> v_keeper
    LOOP
      v_roles := CASE WHEN p.polroles = '{0}'::oid[] THEN 'public'
                      ELSE (SELECT string_agg(quote_ident(rolname), ', ') FROM pg_roles WHERE oid = ANY (p.polroles)) END;
      v_sql := format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR SELECT TO %s USING (%s);',
                      p.polname, t.tbl, v_roles, pg_get_expr(p.polqual, p.polrelid));
      INSERT INTO public.z_migration24_backup(kind, object, restore_sql)
      VALUES ('policy', t.tbl || '.' || p.polname, v_sql);
      EXECUTE format('DROP POLICY %I ON public.%I', p.polname, t.tbl);
      RAISE NOTICE 'F1 dropped redundant SELECT policy % on % (keeper: %)', p.polname, t.tbl, v_keeper;
    END LOOP;

    -- ── F2: split permissive FOR ALL into INSERT / UPDATE / DELETE
    FOR p IN
      SELECT pol.* FROM pg_policy pol
      WHERE pol.polrelid = t.relid AND pol.polpermissive AND pol.polcmd = '*'
    LOOP
      v_roles := CASE WHEN p.polroles = '{0}'::oid[] THEN 'public'
                      ELSE (SELECT string_agg(quote_ident(rolname), ', ') FROM pg_roles WHERE oid = ANY (p.polroles)) END;
      v_q := pg_get_expr(p.polqual, p.polrelid);
      v_c := coalesce(pg_get_expr(p.polwithcheck, p.polrelid), v_q);
      v_base := left(p.polname, 55);

      INSERT INTO public.z_migration24_backup(kind, object, restore_sql)
      VALUES ('policy', t.tbl || '.' || p.polname,
              format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR ALL TO %s%s%s;',
                     p.polname, t.tbl, v_roles,
                     CASE WHEN v_q IS NOT NULL THEN ' USING (' || v_q || ')' ELSE '' END,
                     CASE WHEN p.polwithcheck IS NOT NULL THEN ' WITH CHECK (' || pg_get_expr(p.polwithcheck, p.polrelid) || ')' ELSE '' END));

      EXECUTE format('DROP POLICY %I ON public.%I', p.polname, t.tbl);
      IF v_c IS NOT NULL THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR INSERT TO %s WITH CHECK (%s)',
                       v_base || '__ins', t.tbl, v_roles, v_c);
      END IF;
      IF v_q IS NOT NULL THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR UPDATE TO %s USING (%s) WITH CHECK (%s)',
                       v_base || '__upd', t.tbl, v_roles, v_q, coalesce(v_c, v_q));
        EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR DELETE TO %s USING (%s)',
                       v_base || '__del', t.tbl, v_roles, v_q);
      END IF;
      RAISE NOTICE 'F2 split FOR ALL policy % on % (SELECT covered by %)', p.polname, t.tbl, v_keeper;
    END LOOP;
  END LOOP;
END $$;

-- SECURITY NOTES (not changed here — verify against the LIVE policies, queries M-4/M-5):
--  1. Repo file 05 gives  school_settings_authenticated_write  FOR ALL TO authenticated
--     USING (true) WITH CHECK (true), and merit_lists "Authenticated users can manage
--     merit lists"  (auth.role() = 'authenticated'). If ANY non-admin account can log in
--     (parents/students), those two let them edit settings / merit lists. Replace with
--     an admin check like the other tables use once you confirm the live state.
--  2. results_public_read / merit_lists_public_read are USING (true): unpublished rows
--     are readable by the public API. The countdown on the home page may rely on that;
--     decide deliberately, then tighten to is_published = true.


-- ═══════════════════════════════════════════════════════════════════════
-- G. AUTOVACUUM FOR THE HOT TINY TABLE
-- WHY: push_state is rewritten constantly (91 % dead rows in the audit). Default
--      autovacuum waits for 20 % of the table → with 4 rows it almost never fires
--      by ratio. Fire after a fixed 25 dead rows instead.
-- UNDO: ALTER TABLE public.push_state RESET (autovacuum_vacuum_scale_factor,
--       autovacuum_vacuum_threshold, autovacuum_analyze_threshold);
-- ═══════════════════════════════════════════════════════════════════════
ALTER TABLE public.push_state SET (
  autovacuum_vacuum_scale_factor = 0.0,
  autovacuum_vacuum_threshold    = 25,
  autovacuum_analyze_threshold   = 25
);


-- ═══════════════════════════════════════════════════════════════════════
-- H. RETENTION — expired OTP codes only
-- WHY: admission_otp_codes only ever grows and holds nothing worth keeping once
--      expired. Payment events, status timeline, notifications and SMS outbox are
--      NOT touched (audit / compliance evidence — archive before ever deleting).
-- UNDO: select cron.unschedule(jobid) from cron.job where jobname='ghs-otp-retention';
-- ═══════════════════════════════════════════════════════════════════════
SELECT cron.schedule('ghs-otp-retention', '47 3 * * *',
  $$delete from public.admission_otp_codes where expires_at < now() - interval '2 days';$$);


-- ═══════════════════════════════════════════════════════════════════════
-- CHECK AFTER RUNNING  (read-only)
--  1) anon can call only the public RPCs (19):
--     select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--     where n.nspname='public' and has_function_privilege('anon', p.oid, 'EXECUTE') order by 1;
--  2) publication holds only profiles + exam_attendance:
--     select tablename from pg_publication_tables where pubname='supabase_realtime';
--  3) cron jobs left: ghs-tick, ghs-log-trim, ghs-site-visits-retention, ghs-otp-retention:
--     select jobname, schedule, active from cron.job order by 1;
--  4) test as the site would: result search, admission form, notice poll, contact form,
--     admin login → admissions / merit list / exam attendance, one push test.
--
-- ═══════════════════════════ WEEKLY MONITORING (read-only) ═════════════
-- M-1  Realtime / query pressure (cumulative since last stats reset):
--   select left(query,120) q, calls, round(total_exec_time) total_ms, round(mean_exec_time::numeric,1) mean_ms
--   from pg_stat_statements where query not ilike '%pg_stat_statements%'
--   order by total_exec_time desc limit 15;
-- M-2  Size + dead rows:
--   select relname, pg_size_pretty(pg_total_relation_size(relid)) size, n_live_tup, n_dead_tup
--   from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 15;
-- M-3  Unused-index review queue (judge AFTER a result/exam/admission peak):
--   select relname, indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) size
--   from pg_stat_user_indexes where idx_scan = 0 and schemaname='public'
--   order by pg_relation_size(indexrelid) desc limit 30;
-- M-4  Tables that still have several permissive policies for one command (needs manual merge):
--   select tablename, cmd, count(*) policies, string_agg(policyname, ', ') names
--   from pg_policies where schemaname='public' and permissive='PERMISSIVE'
--   group by tablename, cmd having count(*) > 1 order by count(*) desc;
-- M-5  Policies that allow every logged-in user to write (verify each is intended):
--   select tablename, policyname, cmd, roles, qual, with_check from pg_policies
--   where schemaname='public' and cmd in ('ALL','INSERT','UPDATE','DELETE')
--     and (qual in ('true') or with_check in ('true') or qual ilike '%auth.role()%authenticated%');
-- M-6  Connections: select state, count(*) from pg_stat_activity group by 1 order by 2 desc;
--
-- ═══════════════════════════ ROLLBACK (run only if needed) ═════════════
-- Restore dropped/changed policies, the publication and cron jobs from the undo log
-- (for split FOR ALL policies drop the three <name>__ins/__upd/__del first):
--   do $$ declare r record; begin
--     for r in select * from public.z_migration24_backup where kind='policy' order by id loop
--       -- drop the split versions of an ALL policy if they exist, ignore if absent
--       begin execute format('drop policy if exists %I on public.%I',
--               left(split_part(r.object,'.',2),55)||'__ins', split_part(r.object,'.',1)); end;
--       begin execute format('drop policy if exists %I on public.%I',
--               left(split_part(r.object,'.',2),55)||'__upd', split_part(r.object,'.',1)); end;
--       begin execute format('drop policy if exists %I on public.%I',
--               left(split_part(r.object,'.',2),55)||'__del', split_part(r.object,'.',1)); end;
--       begin execute r.restore_sql; exception when duplicate_object then null; end;
--     end loop; end $$;
--   do $$ declare r record; begin
--     for r in select * from public.z_migration24_backup where kind in ('publication','cron') order by id loop
--       begin execute r.restore_sql; exception when others then null; end;
--     end loop; end $$;
-- push functions: re-run file 12.   FK indexes: drop the idx_fk_* ones.
-- Function grants: re-run file 16, then the grant lines of files 18-20.
-- Cleanup of the undo log when you are satisfied:  drop table public.z_migration24_backup;
-- ═══════════════════════════════════════════════════════════════════════

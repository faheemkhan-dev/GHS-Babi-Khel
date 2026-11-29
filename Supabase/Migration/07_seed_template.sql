-- ═══════════════════════════════════════════════════════════════════════
-- SEED — Minimal starter data for a fresh school deployment
-- ═══════════════════════════════════════════════════════════════════════
-- Run AFTER files 00-06 (the schema must exist first).
--
-- This file seeds ONE row in `school_settings` so the website can boot and
-- render its first page immediately (the React app reads school_settings
-- before any admin has logged in).
--
-- Values below are the real GHS Babi Khel values (synced with the
-- fallbacks hard-coded in src/hooks/useSchoolSettings.ts and the site
-- footer). An admin can still change any of them via the dashboard.
--
-- Re-runnable: uses ON CONFLICT DO NOTHING, so this is safe to apply to a
-- database that already has school_settings populated.
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO public.school_settings (
    id, school_name, tagline, description, logo_url, banner_url,
    emis_code, address, phone, email, established_year,
    total_students, total_teachers, pass_percentage,
    about_text, location_lat, location_lng,
    principal_name, principal_message, principal_photo_url, board_results
) VALUES (
    1,
    'GHS Babi Khel',                                                     -- school_name
    'Excellence in Education',                                          -- tagline
    'Government High School Babi Khel is committed to providing quality education and nurturing the future leaders of Pakistan.',  -- description
    NULL,                                                                -- logo_url    (admin uploads via dashboard)
    NULL,                                                                -- banner_url (admin uploads via dashboard)
    '60673',                                                             -- emis_code
    'Babi Khel, District Mohmand, KPK, Pakistan',                       -- address
    '+92 346 989 8295',                                                  -- phone (also used for WhatsApp in the footer)
    'ghsbabikhel@gmail.com',                                             -- email
    2018,                                                                -- established_year
    180,                                                                 -- total_students (admin will update)
    8,                                                                   -- total_teachers (admin will update)
    95,                                                                  -- pass_percentage (admin will update)
    'Government High School Babi Khel, established in 2018, is committed to providing quality education and building strong character among students. The school aims to promote learning, discipline, and a bright future for the youth of the area.',  -- about_text
    34.4084,                                                             -- location_lat
    71.3707,                                                             -- location_lng
    NULL,                                                                -- principal_name (admin fills via dashboard)
    NULL,                                                                -- principal_message (admin fills via dashboard)
    NULL,                                                                -- principal_photo_url (admin uploads via dashboard)
    'A+'                                                                 -- board_results
)
ON CONFLICT (id) DO NOTHING;

-- ─── Pastoral houses (optional — the website does not read them yet, they
--     are harmless starter rows; remove this block if not wanted) ───
--     id is uuid (schema default gen_random_uuid()) — never insert ids.
INSERT INTO public.houses (name, color, description) VALUES
  ('Red House',   '#dc2626', 'Courage, energy and determination.'),
  ('Blue House',  '#2563eb', 'Wisdom, loyalty and truth.'),
  ('Green House', '#16a34a', 'Growth, harmony and perseverance.'),
  ('Yellow House','#ca8a04', 'Optimism, curiosity and excellence.')
ON CONFLICT (name) DO NOTHING;

-- ─── First admin user (created via Supabase Auth → then linked here) ───
-- The auth.users row is created when the school owner signs up via the
-- website. After they confirm their email, run the following from the
-- Supabase SQL editor to grant them admin privileges (replace the UUID
-- with their actual user ID, found in Auth → Users in the dashboard):
--
--   INSERT INTO public.profiles (id, role, full_name)
--   VALUES (
--     '00000000-0000-0000-0000-000000000000',  -- ← replace with real user id
--     'admin',
--     'School Owner'
--   )
--   ON CONFLICT (id) DO UPDATE SET role = 'admin';

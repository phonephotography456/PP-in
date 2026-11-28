-- Phase 11: least-privilege grants on the CMS tables (no policies changed).
--
-- 0029 created blog_posts / landing_pages under Supabase's default privileges, which give anon and authenticated
-- every table privilege (INSERT/UPDATE/DELETE for anon, plus TRUNCATE, TRIGGER, REFERENCES and MAINTAIN for both).
-- 0014 removed those from every older table, but its ALTER DEFAULT PRIVILEGES only covers objects created by the
-- role that ran it, so the CMS tables inherited them again. RLS does not apply to TRUNCATE.
--
-- Locally, 0029 also ran as supabase_admin, so these objects are owned by supabase_admin, unlike every other table.
-- Owner is normalised to postgres first: it rewrites the existing grants with postgres as grantor, so the REVOKE
-- below actually removes them, and later migrations (run as postgres) can alter these tables. Where postgres already
-- owns them (hosted `supabase db push`), the OWNER statements are no-ops.
--
-- Resulting privileges, matching what the app uses (public pages read as anon; admin CMS actions run as
-- authenticated and the "*_admin_all" policies restrict writes to is_admin()):
--   anon:          SELECT
--   authenticated: SELECT, INSERT, UPDATE, DELETE
-- PUBLIC holds no table privileges on these tables (checked); REVOKE ... FROM PUBLIC keeps it that way.

ALTER TABLE public.blog_posts OWNER TO postgres;
ALTER TABLE public.landing_pages OWNER TO postgres;
ALTER TYPE public.content_status OWNER TO postgres;
ALTER FUNCTION public.set_content_published_at() OWNER TO postgres;
ALTER FUNCTION public.check_landing_page_filters() OWNER TO postgres;

REVOKE ALL ON public.blog_posts, public.landing_pages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.blog_posts, public.landing_pages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.blog_posts, public.landing_pages TO authenticated;

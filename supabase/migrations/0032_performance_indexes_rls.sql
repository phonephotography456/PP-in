-- Phase 11 performance: composite/partial indexes for the app's hot filters, and RLS helpers evaluated once per
-- statement instead of once per row. Additive: no data, columns, grants or policy semantics change.

-- 1. Indexes. Existing single-column indexes stay; these cover the multi-column filters + sort orders the queries use.
--    Partial indexes on the published/approved rows keep them small (public pages only ever read those rows).

-- Public listings, coverage, location counts: approved photographers by state / city, newest first.
CREATE INDEX IF NOT EXISTS photographers_approved_state_idx ON public.photographers (state_id) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS photographers_approved_city_idx ON public.photographers (city_id) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS photographers_approved_created_idx ON public.photographers (created_at DESC, id) WHERE status = 'approved';
-- Admin photographer list / dashboard "recent": optional status filter, newest first.
CREATE INDEX IF NOT EXISTS photographers_status_created_idx ON public.photographers (status, created_at DESC);

-- Public search / service pages / showcase: published packages of a service, cheapest first.
CREATE INDEX IF NOT EXISTS packages_published_service_price_idx ON public.packages (service_id, offer_price) WHERE status = 'published';
-- Profile pages, coverage and the "service has a published package" checks: per photographer + service.
CREATE INDEX IF NOT EXISTS packages_published_photographer_service_idx ON public.packages (photographer_id, service_id) WHERE status = 'published';
-- Admin package list: pending first, then most recently updated.
CREATE INDEX IF NOT EXISTS packages_status_updated_idx ON public.packages (status, updated_at DESC);

-- Public reviews of one photographer + service (count, average, newest first).
CREATE INDEX IF NOT EXISTS service_reviews_approved_target_idx ON public.service_reviews (photographer_id, service_id, submitted_at DESC) WHERE status = 'approved';
-- Admin review moderation list: optional status filter, newest first.
CREATE INDEX IF NOT EXISTS service_reviews_status_submitted_idx ON public.service_reviews (status, submitted_at DESC);

-- Admin portfolio moderation: optional status filter, most recently updated first.
CREATE INDEX IF NOT EXISTS portfolio_images_status_updated_idx ON public.portfolio_images (status, updated_at DESC);

-- First phone model shown on cards: per photographer, oldest first.
CREATE INDEX IF NOT EXISTS photographer_phones_photographer_created_idx ON public.photographer_phones (photographer_id, created_at);

-- CMS admin lists (newest edit first). Public CMS reads use the existing slug keys and blog_posts_published_idx.
CREATE INDEX IF NOT EXISTS blog_posts_updated_idx ON public.blog_posts (updated_at DESC);
CREATE INDEX IF NOT EXISTS landing_pages_updated_idx ON public.landing_pages (updated_at DESC);

-- 2. RLS helpers. They were VOLATILE, and the policies call them bare, so Postgres re-ran each one (an auth.users
--    lookup for is_admin) for every row a query touched, for every role, anon included: the *_admin_all policies
--    apply to all roles and are OR-ed with the public read policies. Within one statement the answer cannot change
--    (same auth.uid()), so:
--    a) mark them STABLE (they only read), and
--    b) wrap argument-free calls as (SELECT fn()) in the policies: Postgres evaluates that once per statement
--       (an InitPlan) and reuses the result for every row. Same expressions, same results: nothing is loosened.
ALTER FUNCTION public.is_admin() STABLE;
ALTER FUNCTION public.is_customer_account() STABLE;
ALTER FUNCTION public.is_photographer_account() STABLE;
ALTER FUNCTION public.is_photographer_owner(uuid) STABLE;
ALTER FUNCTION public.review_target_is_public(uuid, uuid) STABLE;
ALTER FUNCTION public.review_package_is_public(uuid, uuid, uuid) STABLE;

-- Every "<table>_admin_all" policy is exactly is_admin() (USING, and WITH CHECK where set). Rewritten in place.
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT tablename, policyname, with_check IS NOT NULL AS has_check
    FROM pg_policies
    WHERE schemaname = 'public' AND qual = 'is_admin()' AND (with_check IS NULL OR with_check = 'is_admin()')
  LOOP
    IF p.has_check THEN
      EXECUTE format('ALTER POLICY %I ON public.%I USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()))', p.policyname, p.tablename);
    ELSE
      EXECUTE format('ALTER POLICY %I ON public.%I USING ((SELECT public.is_admin()))', p.policyname, p.tablename);
    END IF;
  END LOOP;
END $$;

-- Reviewer policies: auth.uid() and the account-type check once per statement.
ALTER POLICY "service_reviews_reviewer_read_own" ON public.service_reviews
    USING (reviewer_user_id = (SELECT auth.uid()));
ALTER POLICY "service_reviews_reviewer_insert_own" ON public.service_reviews
    WITH CHECK (
        reviewer_user_id = (SELECT auth.uid())
        AND (SELECT public.is_customer_account())
        AND status = 'pending'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
        AND package_id IS NOT NULL
        AND public.review_package_is_public(photographer_id, service_id, package_id)
    );
ALTER POLICY "photographers_owner_insert_pending" ON public.photographers
    WITH CHECK (user_id = (SELECT auth.uid()) AND status = 'pending' AND (SELECT public.is_photographer_account()));

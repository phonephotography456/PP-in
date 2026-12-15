-- Performance: indexes for the admin list orderings, and no rank recompute for writes that cannot change the rank.
-- Each index serves one query (PP_IN_DATABASE_INDEX_RECOMMENDATIONS.md). Plain CREATE INDEX blocks writes to the table
-- while it builds (milliseconds at current size). On a large table create them CONCURRENTLY by hand first: IF NOT EXISTS
-- then makes these statements no-ops.
SET lock_timeout = '5s';

-- admin packages list: pending review first, then newest change.
CREATE INDEX IF NOT EXISTS packages_admin_list_idx ON public.packages (((status = 'pending_review'::public.package_status)) DESC, updated_at DESC, id DESC);
-- admin portfolio list, all statuses / one status.
CREATE INDEX IF NOT EXISTS portfolio_images_updated_idx ON public.portfolio_images (updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS portfolio_images_status_updated_id_idx ON public.portfolio_images (status, updated_at DESC, id DESC);
-- Covered by the index above (same leading columns plus the id tie-break).
DROP INDEX IF EXISTS public.portfolio_images_status_updated_idx;
-- admin review list without a status filter.
CREATE INDEX IF NOT EXISTS service_reviews_submitted_idx ON public.service_reviews (submitted_at DESC, id DESC);

-- The rank is recomputed for every package (seconds at 18k packages). A review reply or text change is not a signal.
DROP TRIGGER IF EXISTS rank_on_reviews ON public.service_reviews;
CREATE TRIGGER rank_on_reviews AFTER INSERT OR DELETE OR UPDATE OF rating, status, photographer_id, service_id ON public.service_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
-- The ordering of every package spills to disk at the default 4 MB.
ALTER FUNCTION public.refresh_package_rank() SET work_mem = '32MB';

-- Manual rollback of 0058 (not run by the migration tool). Run as postgres in ONE transaction (Dashboard SQL editor, or
-- copy into a new migration). Deploy code from before 0058 first: the current code calls both new functions.
SET lock_timeout = '5s';

DO $$
BEGIN
    IF to_regclass('cron.job') IS NOT NULL THEN
        PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('process-package-rank', 'prune-cron-history');
    END IF;
END $$;
DROP TRIGGER IF EXISTS rank_on_packages ON public.packages;
CREATE TRIGGER rank_on_packages AFTER INSERT OR UPDATE OF offer_price, service_id, photographer_id ON public.packages
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
DROP TRIGGER IF EXISTS rank_on_photographers ON public.photographers;
CREATE TRIGGER rank_on_photographers AFTER UPDATE OF category, new_until ON public.photographers
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
DROP TRIGGER IF EXISTS rank_on_reviews ON public.service_reviews;
CREATE TRIGGER rank_on_reviews AFTER INSERT OR DELETE OR UPDATE OF rating, status, photographer_id, service_id ON public.service_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
SELECT public.refresh_package_rank();
DROP FUNCTION IF EXISTS public.queue_package_rank_trigger();
DROP FUNCTION IF EXISTS public.process_package_rank();
DROP FUNCTION IF EXISTS app_private.rank_worker_active();
DROP TABLE IF EXISTS app_private.rank_queue;
DROP FUNCTION IF EXISTS public.my_photographer_reviews_page(integer, integer);

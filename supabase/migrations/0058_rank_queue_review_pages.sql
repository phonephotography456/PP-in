-- 1. Rank recompute off the user's write. Writes only add a queue row; process_package_rank() recomputes once for all
--    queued writes. The app calls it right after the response; pg_cron runs it every minute as the retry and for writes
--    made outside the app. Formula and order are unchanged (refresh_package_rank). Admin rule changes stay immediate.
--    Without an active pg_cron job the triggers recompute inside the write, as before.
-- 2. my_photographer_reviews_page: the panel's review list in pages (my_photographer_reviews stops at 500).
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS app_private.rank_queue (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    queued_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION app_private.rank_worker_active()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_active boolean;
BEGIN
    IF to_regclass('cron.job') IS NULL THEN
        RETURN false;
    END IF;
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = ''process-package-rank'' AND active)' INTO v_active;
    RETURN v_active;
END;
$$;

-- Returns true when there was queued work: on return the stored rank includes every write committed before the call.
-- Rows are deleted before the recompute, which reads afterwards, so a write committing meanwhile keeps its row for the
-- next run. A failed recompute rolls the delete back and is retried.
CREATE OR REPLACE FUNCTION public.process_package_rank()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_private.rank_queue) THEN
        RETURN false;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('process_package_rank'));
    DELETE FROM app_private.rank_queue;
    IF FOUND THEN
        PERFORM public.refresh_package_rank();
    END IF;
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.process_package_rank() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_package_rank() TO service_role;

CREATE OR REPLACE FUNCTION public.queue_package_rank_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF app_private.rank_worker_active() THEN
        INSERT INTO app_private.rank_queue DEFAULT VALUES;
    ELSE
        PERFORM public.refresh_package_rank();
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_package_rank_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS rank_on_packages ON public.packages;
CREATE TRIGGER rank_on_packages AFTER INSERT OR UPDATE OF offer_price, service_id, photographer_id ON public.packages
    FOR EACH STATEMENT EXECUTE FUNCTION public.queue_package_rank_trigger();
DROP TRIGGER IF EXISTS rank_on_photographers ON public.photographers;
CREATE TRIGGER rank_on_photographers AFTER UPDATE OF category, new_until ON public.photographers
    FOR EACH STATEMENT EXECUTE FUNCTION public.queue_package_rank_trigger();
DROP TRIGGER IF EXISTS rank_on_reviews ON public.service_reviews;
CREATE TRIGGER rank_on_reviews AFTER INSERT OR DELETE OR UPDATE OF rating, status, photographer_id, service_id ON public.service_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION public.queue_package_rank_trigger();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.schedule('process-package-rank', '* * * * *', 'SELECT public.process_package_rank()');
        -- A job every minute would otherwise grow cron's run history without bound.
        PERFORM cron.schedule('prune-cron-history', '15 19 * * *', 'DELETE FROM cron.job_run_details WHERE end_time < now() - interval ''7 days''');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.my_photographer_reviews_page(p_limit integer, p_offset integer)
RETURNS TABLE (
    id uuid, service_name text, package_level text, rating integer, title text, review_text text,
    reviewer_name text, submitted_at timestamptz, reply_text text, replied_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT public.is_photographer_account() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT r.id, s.name::text, pk.level::text, r.rating, r.title::text, r.review_text,
               r.reviewer_name::text, r.submitted_at, r.reply_text, r.replied_at
        FROM public.service_reviews r
        JOIN public.photographers ph ON ph.id = r.photographer_id
        JOIN public.services s ON s.id = r.service_id
        LEFT JOIN public.packages pk ON pk.id = r.package_id
        WHERE ph.user_id = auth.uid() AND r.status = 'approved'
        ORDER BY r.submitted_at DESC, r.id DESC
        LIMIT LEAST(GREATEST(p_limit, 0), 101) OFFSET GREATEST(p_offset, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.my_photographer_reviews_page(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_photographer_reviews_page(integer, integer) TO authenticated, service_role;

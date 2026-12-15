-- Back to 0058: a run per queued batch, pg_cron every minute. Deploy the previous application code first (it reads a
-- boolean from process_package_rank()).
SET lock_timeout = '5s';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.schedule('process-package-rank', '* * * * *', 'SELECT public.process_package_rank()');
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.process_package_rank_cron();
DROP FUNCTION IF EXISTS public.process_package_rank();
CREATE FUNCTION public.process_package_rank()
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

DROP FUNCTION IF EXISTS app_private.rank_due_in();
DROP TABLE IF EXISTS app_private.rank_state;

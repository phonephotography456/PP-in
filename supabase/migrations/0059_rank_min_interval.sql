-- Queued rank recomputes (0058) start at most once every 30 seconds; the writes queued meanwhile are covered by one run.
-- Formula, order, queue and lock are unchanged. Admin rule changes still recompute inside the write, and without an
-- active pg_cron job every write does, as before.
-- Longest wait for a new order: the app path 30 s plus one run; the pg_cron path (writes made outside the app, or the app
-- unable to finish) one 30 s tick plus up to 30 s of waiting plus one run.
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS app_private.rank_state (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    last_run_at timestamptz NOT NULL
);
INSERT INTO app_private.rank_state (last_run_at) VALUES ('epoch') ON CONFLICT (id) DO NOTHING;

-- Seconds until the next run may start; 0 = now.
CREATE OR REPLACE FUNCTION app_private.rank_due_in()
RETURNS double precision LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    SELECT greatest(0, 30 - extract(epoch FROM clock_timestamp() - last_run_at))::double precision FROM app_private.rank_state;
$$;

-- Returns 0 when nothing is queued any more (this call ran it, or there was nothing), else the seconds to wait before
-- calling again. It never waits for another run, so a caller holds its connection only while doing work.
-- last_run_at is the start of a run and is rolled back with a failed one, so a failure is retried at once.
DROP FUNCTION IF EXISTS public.process_package_rank();
CREATE FUNCTION public.process_package_rank()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_due double precision;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_private.rank_queue) THEN
        RETURN 0;
    END IF;
    IF NOT pg_try_advisory_xact_lock(hashtext('process_package_rank')) THEN
        RETURN 5; -- a run is in progress
    END IF;
    v_due := app_private.rank_due_in(); -- read after the lock: the run that just ended counts
    IF v_due > 0 THEN
        RETURN ceil(v_due);
    END IF;
    UPDATE app_private.rank_state SET last_run_at = clock_timestamp();
    -- Deleted before the recompute, which reads afterwards: a write committing meanwhile keeps its row for the next run.
    DELETE FROM app_private.rank_queue;
    IF FOUND THEN
        PERFORM public.refresh_package_rank();
    END IF;
    RETURN 0;
END;
$$;
REVOKE ALL ON FUNCTION public.process_package_rank() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_package_rank() TO service_role;

-- pg_cron has no caller to come back later, so it waits for the interval itself (holding no lock while it waits).
CREATE OR REPLACE FUNCTION public.process_package_rank_cron()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM app_private.rank_queue) THEN
        PERFORM pg_sleep(app_private.rank_due_in());
        PERFORM public.process_package_rank();
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.process_package_rank_cron() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.rank_due_in() FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        -- Same job name (rank_worker_active looks for it); every 30 seconds instead of every minute.
        PERFORM cron.schedule('process-package-rank', '30 seconds', 'SELECT public.process_package_rank_cron()');
    END IF;
END $$;

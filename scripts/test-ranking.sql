-- Ranking engine check + timing with 10,000 extra packages. Everything is rolled back.
-- docker exec -i supabase_db_phonephotography psql -U postgres -v ON_ERROR_STOP=1 < scripts/test-ranking.sql
BEGIN;
DO $$
DECLARE a uuid; b uuid; t timestamptz;
BEGIN
    SELECT id INTO a FROM public.photographers ORDER BY slug LIMIT 1;
    SELECT id INTO b FROM public.photographers ORDER BY slug OFFSET 1 LIMIT 1;
    UPDATE public.photographers SET category = 'level_1' WHERE id NOT IN (a, b);
    UPDATE public.photographers SET category = 'level_1' WHERE id = a;
    UPDATE public.photographers SET category = 'pro' WHERE id = b;
    UPDATE app_private.rank_state SET last_run_at = 'epoch'; -- runs start at most 30 s apart (0059); allow one now
    PERFORM public.process_package_rank(); -- category changes are queued (0058)
    ASSERT (SELECT p.id FROM public.package_rank r JOIN public.packages k ON k.id = r.package_id JOIN public.photographers p ON p.id = k.photographer_id
            ORDER BY r.position LIMIT 1) = b, 'Pro must rank first';
    ASSERT (SELECT count(*) = count(DISTINCT position) FROM public.package_rank), 'positions must be unique';
    ASSERT (SELECT count(*) FROM public.package_rank) = (SELECT count(*) FROM public.packages), 'every package must be ranked';
    -- Turning the category rule off removes the Pro advantage.
    UPDATE public.ranking_rules SET enabled = (key = 'price');
    ASSERT (SELECT k.offer_price FROM public.package_rank r JOIN public.packages k ON k.id = r.package_id ORDER BY r.position LIMIT 1)
         = (SELECT min(offer_price) FROM public.packages), 'price rule alone must put the cheapest first';
    UPDATE public.ranking_rules SET enabled = true;

    -- 10,000 more packages: copy each photographer (without logins), then time one full recalculation.
    SET LOCAL session_replication_role = replica;
    WITH copies AS (
        INSERT INTO public.photographers (id, user_id, business_name, slug, status, state_id, city_id, category)
        SELECT gen_random_uuid(), gen_random_uuid(), p.business_name, p.slug || '-' || g, p.status, p.state_id, p.city_id, p.category
        FROM public.photographers p CROSS JOIN generate_series(1, 150) g
        RETURNING id, slug
    )
    INSERT INTO public.packages (photographer_id, service_id, level, name, price, base_price, offer_price, status)
    SELECT c.id, k.service_id, k.level, k.name, k.price, k.base_price, k.offer_price, k.status
    FROM copies c JOIN public.photographers p ON p.slug = regexp_replace(c.slug, '-\d+$', '') JOIN public.packages k ON k.photographer_id = p.id;
    SET LOCAL session_replication_role = origin;
    t := clock_timestamp();
    PERFORM public.refresh_package_rank();
    RAISE NOTICE 'ranked % packages in %', (SELECT count(*) FROM public.package_rank), clock_timestamp() - t;
END $$;
ANALYZE public.packages; ANALYZE public.photographers; ANALYZE public.package_rank;
\echo --- pick 12 ids: recommended order
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT id FROM (
    SELECT k.id, k.offer_price, r.position, row_number() OVER (PARTITION BY p.id ORDER BY r.position) AS nth
    FROM public.packages k JOIN public.photographers p ON p.id = k.photographer_id
    LEFT JOIN public.package_rank r ON r.package_id = k.id
    WHERE k.status = 'published' AND p.status = 'approved') m
ORDER BY (nth - 1) / 2, position LIMIT 12;
ROLLBACK;

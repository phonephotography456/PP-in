-- Ranking engine (docs/RANKING_ENGINE.md). Additive: three tables, two functions, triggers.
-- Rank is computed when data changes and stored in package_rank; public queries only read the stored position.

-- Which signals order packages: lowest priority number decides first, the next one breaks ties.
CREATE TABLE public.ranking_rules (
    key varchar(30) PRIMARY KEY,
    priority integer NOT NULL,
    enabled boolean NOT NULL DEFAULT true
);
INSERT INTO public.ranking_rules (key, priority) VALUES ('category', 1), ('rating', 2), ('price', 3), ('newest', 4);

CREATE TABLE public.package_rank (
    package_id uuid PRIMARY KEY REFERENCES public.packages(id) ON DELETE CASCADE,
    position integer NOT NULL
);

-- Paid placements ("Sponsored"), added by an admin. service_id NULL = every service of the photographer.
CREATE TABLE public.sponsored_placements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    photographer_id uuid NOT NULL REFERENCES public.photographers(id) ON DELETE CASCADE,
    service_id uuid REFERENCES public.services(id) ON DELETE CASCADE,
    priority integer NOT NULL DEFAULT 0,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);
CREATE INDEX sponsored_placements_photographer_idx ON public.sponsored_placements (photographer_id, ends_at);

ALTER TABLE public.ranking_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_rank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sponsored_placements ENABLE ROW LEVEL SECURITY;
CREATE POLICY ranking_rules_admin ON public.ranking_rules FOR ALL USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
CREATE POLICY package_rank_read ON public.package_rank FOR SELECT USING (true);
CREATE POLICY sponsored_read_running ON public.sponsored_placements FOR SELECT USING (now() BETWEEN starts_at AND ends_at);
CREATE POLICY sponsored_admin ON public.sponsored_placements FOR ALL USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
REVOKE ALL ON public.ranking_rules, public.package_rank, public.sponsored_placements FROM anon, authenticated;
GRANT SELECT ON public.package_rank, public.sponsored_placements TO anon, authenticated;
GRANT SELECT, UPDATE ON public.ranking_rules TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.sponsored_placements TO authenticated;
GRANT ALL ON public.ranking_rules, public.package_rank, public.sponsored_placements TO service_role;

-- Every signal of every package, higher = better. A NEW FACTOR = one row here + one row in ranking_rules.
CREATE VIEW public.package_rank_signals WITH (security_invoker = true) AS
WITH reviews AS (
    SELECT photographer_id, service_id, avg(rating) AS average, count(*) AS n
    FROM public.service_reviews WHERE status = 'approved' GROUP BY photographer_id, service_id
), overall AS (
    SELECT coalesce(avg(rating), 0) AS average FROM public.service_reviews WHERE status = 'approved'
)
SELECT k.id AS package_id, s.key, s.value
FROM public.packages k
JOIN public.photographers p ON p.id = k.photographer_id
LEFT JOIN reviews r ON r.photographer_id = k.photographer_id AND r.service_id = k.service_id
CROSS JOIN overall o
CROSS JOIN LATERAL (VALUES
    ('category', array_position(enum_range(NULL::public.photographer_category),
                     public.effective_photographer_category(p.category, p.new_until))::numeric),
    -- Weighted rating: as if every photographer also had 5 reviews at the site average, so one 5-star review
    -- cannot beat many very good ones. No reviews = the site average.
    ('rating', round((coalesce(r.n * r.average, 0) + 5 * o.average) / (coalesce(r.n, 0) + 5), 4)),
    ('price', -k.offer_price),
    ('newest', extract(epoch FROM k.created_at)::numeric)
) AS s(key, value);
REVOKE ALL ON public.package_rank_signals FROM anon;
GRANT SELECT ON public.package_rank_signals TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refresh_package_rank()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('refresh_package_rank'));
    INSERT INTO public.package_rank (package_id, position)
    SELECT package_id, row_number() OVER (ORDER BY score DESC, package_id)
    FROM (
        SELECT s.package_id, array_agg(s.value ORDER BY ru.priority, ru.key) AS score
        FROM public.package_rank_signals s
        JOIN public.ranking_rules ru ON ru.key = s.key AND ru.enabled
        GROUP BY s.package_id
    ) x
    ON CONFLICT (package_id) DO UPDATE SET position = excluded.position
    WHERE public.package_rank.position <> excluded.position;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_package_rank() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_package_rank_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.refresh_package_rank();
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_package_rank_trigger() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER rank_on_packages AFTER INSERT OR UPDATE OF offer_price, service_id, photographer_id ON public.packages
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
CREATE TRIGGER rank_on_photographers AFTER UPDATE OF category, new_until ON public.photographers
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
CREATE TRIGGER rank_on_reviews AFTER INSERT OR UPDATE OR DELETE ON public.service_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
CREATE TRIGGER rank_on_rules AFTER UPDATE ON public.ranking_rules
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();

SELECT public.refresh_package_rank();

-- "New" turns into Level 1 by date, with no write: refresh nightly where pg_cron is available.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron;
        PERFORM cron.schedule('refresh-package-rank', '30 18 * * *', 'SELECT public.refresh_package_rank()');
    END IF;
END $$;

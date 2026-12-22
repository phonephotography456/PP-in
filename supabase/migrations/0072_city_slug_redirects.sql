-- Renaming a city changes its URL (/phone-photographers/<state>/<city>). The admin edit now regenerates the slug from the
-- new name; this migration keeps the old URLs working and the page's admin text attached:
--   1. the old slug is recorded in city_slug_redirects, and the app answers it with a permanent redirect to the new one;
--   2. admin page text stored under the old path (Admin > Page Details: site_settings 'page:' / 'content:' keys for the
--      city page and its city+service pages) moves to the new path.
-- Additive: one new table and one trigger. Same pattern as photographer_slug_redirects (0070): the row points at the
-- city, not at a slug, so renaming twice never builds a redirect chain.
CREATE TABLE IF NOT EXISTS public.city_slug_redirects (
    state_id uuid NOT NULL REFERENCES public.states(id) ON DELETE CASCADE,
    old_slug varchar(100) NOT NULL,
    city_id uuid NOT NULL REFERENCES public.cities(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (state_id, old_slug)
);
CREATE INDEX IF NOT EXISTS city_slug_redirects_city_idx ON public.city_slug_redirects (city_id);

ALTER TABLE public.city_slug_redirects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "city_slug_redirects_read" ON public.city_slug_redirects FOR SELECT TO anon, authenticated USING (true);
REVOKE ALL ON public.city_slug_redirects FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.city_slug_redirects TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_city_slug_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_state text;
    v_old text;
    v_new text;
    r record;
BEGIN
    INSERT INTO public.city_slug_redirects (state_id, old_slug, city_id) VALUES (NEW.state_id, OLD.slug, NEW.id)
    ON CONFLICT (state_id, old_slug) DO UPDATE SET city_id = EXCLUDED.city_id;
    -- Renaming back to an earlier slug: that slug is live again.
    DELETE FROM public.city_slug_redirects WHERE state_id = NEW.state_id AND old_slug = NEW.slug;

    SELECT slug INTO v_state FROM public.states WHERE id = NEW.state_id;
    v_old := '/phone-photographers/' || v_state || '/' || OLD.slug;
    v_new := '/phone-photographers/' || v_state || '/' || NEW.slug;
    -- Page Details text of the city page and of its city+service pages follows the new path (never over an existing key).
    FOR r IN
        SELECT s.key FROM public.site_settings s
        WHERE (s.key LIKE 'page:%' OR s.key LIKE 'content:%')
          AND (split_part(s.key, ':', 2) = v_old OR split_part(s.key, ':', 2) LIKE v_old || '/%')
    LOOP
        UPDATE public.site_settings SET key = split_part(r.key, ':', 1) || ':' || v_new || substr(split_part(r.key, ':', 2), length(v_old) + 1)
        WHERE key = r.key
          AND NOT EXISTS (SELECT 1 FROM public.site_settings x WHERE x.key = split_part(r.key, ':', 1) || ':' || v_new || substr(split_part(r.key, ':', 2), length(v_old) + 1));
    END LOOP;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_city_slug_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cities_record_slug_change ON public.cities;
CREATE TRIGGER cities_record_slug_change
    AFTER UPDATE OF slug ON public.cities
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION public.record_city_slug_change();

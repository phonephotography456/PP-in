-- Old profile URLs keep working after a rename: when photographers.slug changes, the old slug is recorded here and the
-- profile pages answer it with a permanent redirect to the current slug. Additive: one new table, one trigger, no change
-- to existing rows. Written only by the trigger below (so every rename path is covered); the app reads it as anon.
-- One row per old slug, pointing at the photographer (not at a slug), so a second rename never builds a redirect chain.
CREATE TABLE IF NOT EXISTS public.photographer_slug_redirects (
    old_slug varchar(150) PRIMARY KEY,
    photographer_id uuid NOT NULL REFERENCES public.photographers(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photographer_slug_redirects_photographer_idx ON public.photographer_slug_redirects (photographer_id);

ALTER TABLE public.photographer_slug_redirects ENABLE ROW LEVEL SECURITY;

-- Slugs are public (they are in every profile URL), so the list is readable by everyone.
CREATE POLICY "photographer_slug_redirects_read" ON public.photographer_slug_redirects
    FOR SELECT TO anon, authenticated USING (true);

-- Least privilege (see 0030): read only; nobody writes except the trigger function (SECURITY DEFINER).
REVOKE ALL ON public.photographer_slug_redirects FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.photographer_slug_redirects TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_photographer_slug_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.photographer_slug_redirects (old_slug, photographer_id) VALUES (OLD.slug, NEW.id)
    ON CONFLICT (old_slug) DO UPDATE SET photographer_id = EXCLUDED.photographer_id;
    -- Renaming back to an earlier slug: that slug is live again, so it is no longer a redirect.
    DELETE FROM public.photographer_slug_redirects WHERE old_slug = NEW.slug;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_photographer_slug_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photographers_record_slug_change ON public.photographers;
CREATE TRIGGER photographers_record_slug_change
    AFTER UPDATE OF slug ON public.photographers
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION public.record_photographer_slug_change();

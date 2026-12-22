-- Areas (localities) of a city, for "near me" searches: a photographer picks the area they work from, and cards show
-- "Indiranagar, Bangalore, Karnataka". Seeded from the India Post pincode directory (scripts/seed-areas.mjs); an area is
-- enabled whenever its city is (cities.is_active), so there is no flag of its own. Additive: one new table and one
-- nullable column; existing rows are untouched.
CREATE TABLE IF NOT EXISTS public.areas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    city_id uuid NOT NULL REFERENCES public.cities(id) ON DELETE CASCADE,
    name varchar(120) NOT NULL,
    slug varchar(120) NOT NULL,
    pincode char(6),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (city_id, slug)
);

ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
-- Area names and pincodes are public (they are shown on cards); only admins write.
CREATE POLICY "areas_read" ON public.areas FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "areas_admin_write" ON public.areas FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
REVOKE ALL ON public.areas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.areas TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.areas TO authenticated;

ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS area_id uuid REFERENCES public.areas(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS photographers_area_id_idx ON public.photographers (area_id);
-- anon reads photographers by column (0014): the new column is public like city_id.
GRANT SELECT (area_id) ON public.photographers TO anon;

-- The area must belong to the photographer's city. A city change (admin) drops an area of the old city instead of failing.
CREATE OR REPLACE FUNCTION public.check_photographer_area()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NEW.area_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.areas a WHERE a.id = NEW.area_id AND a.city_id = NEW.city_id) THEN
        IF TG_OP = 'UPDATE' AND NEW.area_id IS NOT DISTINCT FROM OLD.area_id THEN
            NEW.area_id := NULL;
        ELSE
            RAISE EXCEPTION 'That area is not in the photographer''s city' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS photographers_check_area ON public.photographers;
CREATE TRIGGER photographers_check_area
    BEFORE INSERT OR UPDATE OF area_id, city_id ON public.photographers
    FOR EACH ROW EXECUTE FUNCTION public.check_photographer_area();

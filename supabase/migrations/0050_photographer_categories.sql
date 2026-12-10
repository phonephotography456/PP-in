-- Photographer categories: New -> Level 1 -> Level 2 -> Level 3 -> Pro, shown on package cards and the profile.
--
-- 1. photographers.category (stored) + new_until. A photographer is New for 30 days from their first approval, then
--    counts as Level 1 automatically: effective_photographer_category() works that out on read, so no scheduled job
--    is needed. An admin sets any category by hand; setting New again restarts the 30 days.
-- 2. photographer_category_limits: per category, how many services a photographer may offer (NULL = no limit).
--    All start unlimited, so nothing changes until an admin sets a limit.
-- 3. Over the limit: the photographer cannot add another service, and the public site shows only their oldest
--    <limit> services (packages + "services offered"). Their own panel and the admin still see everything.
-- 4. Only admins can change category / new_until (guard_photographer_privileged_columns).
-- 5. Backfill: approved 30+ days ago -> Level 1; approved more recently -> New until 30 days after approval.

-- 1 ------------------------------------------------------------------------------------------------------------
CREATE TYPE public.photographer_category AS ENUM ('new', 'level_1', 'level_2', 'level_3', 'pro');

ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS category public.photographer_category NOT NULL DEFAULT 'new';
ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS new_until timestamptz;
-- anon reads photographers through column grants (0014 / 0027).
GRANT SELECT (category, new_until) ON public.photographers TO anon;

CREATE OR REPLACE FUNCTION public.effective_photographer_category(p_category public.photographer_category, p_new_until timestamptz)
RETURNS public.photographer_category
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT CASE
        WHEN p_category = 'new' AND p_new_until IS NOT NULL AND p_new_until <= now() THEN 'level_1'::public.photographer_category
        ELSE p_category
    END;
$$;
GRANT EXECUTE ON FUNCTION public.effective_photographer_category(public.photographer_category, timestamptz) TO anon, authenticated, service_role;

-- New's 30 days start at the first approval (a later re-approval does not restart them) or when an admin sets New.
CREATE OR REPLACE FUNCTION public.stamp_photographer_new_until()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    -- A photographer creating their own row cannot pick a category.
    IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        NEW.category := 'new';
        NEW.new_until := NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.category = 'new' AND OLD.category IS DISTINCT FROM 'new' THEN
        NEW.new_until := now() + interval '30 days';
    ELSIF NEW.status = 'approved' AND NEW.new_until IS NULL AND NEW.category = 'new' THEN
        NEW.new_until := now() + interval '30 days';
    END IF;
    RETURN NEW;
END;
$$;

-- 2 ------------------------------------------------------------------------------------------------------------
CREATE TABLE public.photographer_category_limits (
    category public.photographer_category PRIMARY KEY,
    max_services integer CHECK (max_services IS NULL OR max_services >= 1)
);
INSERT INTO public.photographer_category_limits (category) VALUES ('new'), ('level_1'), ('level_2'), ('level_3'), ('pro');

ALTER TABLE public.photographer_category_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "photographer_category_limits_read" ON public.photographer_category_limits FOR SELECT USING (true);
CREATE POLICY "photographer_category_limits_admin_all" ON public.photographer_category_limits
    FOR ALL USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
REVOKE ALL ON public.photographer_category_limits FROM anon, authenticated;
GRANT SELECT ON public.photographer_category_limits TO anon, authenticated;
GRANT UPDATE ON public.photographer_category_limits TO authenticated;
GRANT ALL ON public.photographer_category_limits TO service_role;

-- 3 ------------------------------------------------------------------------------------------------------------
-- True when this service is among the photographer's oldest <limit> services (or there is no limit).
CREATE OR REPLACE FUNCTION public.service_within_category_limit(p_photographer uuid, p_service uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT lim.max_services IS NULL OR (
        SELECT count(*)
        FROM public.photographer_services t
        JOIN public.photographer_services o ON o.photographer_id = t.photographer_id AND (o.created_at, o.id) < (t.created_at, t.id)
        WHERE t.photographer_id = p_photographer AND t.service_id = p_service
    ) < lim.max_services
    FROM public.photographers ph
    JOIN public.photographer_category_limits lim ON lim.category = public.effective_photographer_category(ph.category, ph.new_until)
    WHERE ph.id = p_photographer;
$$;
REVOKE ALL ON FUNCTION public.service_within_category_limit(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.service_within_category_limit(uuid, uuid) TO anon, authenticated, service_role;

ALTER POLICY "packages_public_read_published" ON public.packages
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = packages.photographer_id AND photographers.status = 'approved')
        AND public.service_within_category_limit(photographer_id, service_id)
    );
ALTER POLICY "photographer_services_public_read" ON public.photographer_services
    USING (
        EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = photographer_services.photographer_id AND photographers.status = 'approved')
        AND public.service_within_category_limit(photographer_id, service_id)
    );

-- Adding a service beyond the limit is refused for photographers (admins may still add one).
CREATE OR REPLACE FUNCTION public.guard_photographer_service_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_max integer;
BEGIN
    IF auth.uid() IS NULL OR public.is_admin() THEN
        RETURN NEW;
    END IF;
    SELECT lim.max_services INTO v_max
    FROM public.photographers ph
    JOIN public.photographer_category_limits lim ON lim.category = public.effective_photographer_category(ph.category, ph.new_until)
    WHERE ph.id = NEW.photographer_id;
    IF v_max IS NOT NULL AND (SELECT count(*) FROM public.photographer_services WHERE photographer_id = NEW.photographer_id) >= v_max THEN
        RAISE EXCEPTION 'Your category allows up to % service(s). Remove one to add another.', v_max;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_photographer_service_limit_trigger
    BEFORE INSERT ON public.photographer_services
    FOR EACH ROW EXECUTE FUNCTION public.guard_photographer_service_limit();

-- 4 ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_photographer_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Only admins can change photographer status or ownership'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.category IS DISTINCT FROM OLD.category OR NEW.new_until IS DISTINCT FROM OLD.new_until THEN
            RAISE EXCEPTION 'Only admins can change the photographer category'
                USING ERRCODE = '42501';
        END IF;
        IF (OLD.city_id IS NOT NULL OR OLD.other_city IS NOT NULL)
           AND (NEW.state_id IS DISTINCT FROM OLD.state_id OR NEW.city_id IS DISTINCT FROM OLD.city_id
                OR NEW.other_city IS DISTINCT FROM OLD.other_city) THEN
            RAISE EXCEPTION 'Only an admin can change your state or city'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

-- 5 ------------------------------------------------------------------------------------------------------------
-- Before the stamp trigger exists; updated_at paused so existing rows keep their real value (as in 0038).
ALTER TABLE public.photographers DISABLE TRIGGER update_photographers_updated_at;
UPDATE public.photographers
SET category = CASE WHEN COALESCE(approved_at, created_at) <= now() - interval '30 days' THEN 'level_1'::public.photographer_category ELSE 'new' END,
    new_until = CASE WHEN COALESCE(approved_at, created_at) <= now() - interval '30 days' THEN NULL ELSE COALESCE(approved_at, created_at) + interval '30 days' END
WHERE status IN ('approved', 'inactive');
ALTER TABLE public.photographers ENABLE TRIGGER update_photographers_updated_at;

CREATE TRIGGER stamp_photographer_new_until_trigger
    BEFORE INSERT OR UPDATE ON public.photographers
    FOR EACH ROW EXECUTE FUNCTION public.stamp_photographer_new_until();

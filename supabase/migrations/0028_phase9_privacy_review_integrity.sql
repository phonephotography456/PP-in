-- Phase 9 final corrections. No table, column or data is changed.
--
-- 1. Privacy: the "public" read policies on photographers and service_reviews applied to every role, so any signed-in
--    user (sign-up is open) could read every approved photographer's email and auth user id, and every approved
--    reviewer's auth user id, straight through PostgREST. Column grants cannot fix this for `authenticated` (owners and
--    admins need those columns), so the public policies now apply to `anon` only. The website reads public pages as
--    `anon` on the server, so nothing public changes. Signed-in users keep their own rows (owner / reviewer policies)
--    and admins keep everything (is_admin() policies).
--    Side effect, intended: for `authenticated`, the other "public" policies that check the photographer with an
--    EXISTS subquery (packages, package_images, portfolio, phones, services offered) now only match the user's own
--    photographer rows, so signed-in users cannot enumerate other photographers' data through PostgREST either.
-- 2. Review integrity: deleting a package cascaded to its reviews (0019), so a photographer could erase approved
--    negative reviews (or pending ones before moderation) by deleting and recreating the package. Non-admins may no
--    longer delete a package that has pending or approved reviews. Rejected reviews still cascade. Admin paths
--    (moderation, photographer removal) are unchanged.

-- 1 ------------------------------------------------------------------------------------------------------------
ALTER POLICY "photographers_public_read_approved" ON public.photographers TO anon;
ALTER POLICY "service_reviews_public_read_approved" ON public.service_reviews TO anon;

-- 2 ------------------------------------------------------------------------------------------------------------
-- SECURITY DEFINER: a photographer cannot read pending reviews of their own packages under RLS, but must not be able
-- to delete them either.
CREATE OR REPLACE FUNCTION public.guard_package_review_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() AND EXISTS (
        SELECT 1 FROM public.service_reviews r WHERE r.package_id = OLD.id AND r.status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION 'This package has customer reviews, so it cannot be deleted. You can still edit it.';
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS a_guard_package_review_history_trigger ON public.packages;
-- "a_" prefix: BEFORE triggers fire in name order, so this runs before cascade_package_deletion_trigger.
CREATE TRIGGER a_guard_package_review_history_trigger
    BEFORE DELETE ON public.packages
    FOR EACH ROW EXECUTE FUNCTION public.guard_package_review_history();

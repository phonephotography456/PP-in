-- Phase 9 QA hardening. Additive: no existing policy, trigger or function body is changed.
--
-- 1. A photographer could DELETE an admin-deactivated (inactive) package straight through PostgREST
--    (packages_owner_all allows DELETE; the guard trigger covers INSERT/UPDATE only). The panel already refuses this
--    ("kept for history"), and the delete also cascaded away the package's reviews. The DB now refuses it too.
-- 2. Anonymous readers could read photographers.email (a contact address the site never shows publicly) and
--    service_reviews.reviewed_by (the moderating admin's auth user id). Same treatment as 0014: column hidden from anon.
--    No public query reads either column.
-- 3. Shared rate-limit counters for the auth endpoints, so limits hold across several app instances. Lives in a
--    private schema that PostgREST does not expose; anon/authenticated get no privileges on it.

-- 1 ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_package_owner_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() AND OLD.status = 'inactive' THEN
        RAISE EXCEPTION 'Deactivated packages are kept for history and cannot be deleted' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS guard_package_owner_delete_trigger ON public.packages;
CREATE TRIGGER guard_package_owner_delete_trigger
    BEFORE DELETE ON public.packages
    FOR EACH ROW EXECUTE FUNCTION public.guard_package_owner_delete();

-- 2 ------------------------------------------------------------------------------------------------------------
REVOKE SELECT (email) ON public.photographers FROM anon;
REVOKE SELECT (reviewed_by) ON public.service_reviews FROM anon;

-- 3 ------------------------------------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS app_private.rate_limits (
    key text PRIMARY KEY,
    count integer NOT NULL,
    reset_at timestamptz NOT NULL
);
REVOKE ALL ON app_private.rate_limits FROM PUBLIC, anon, authenticated;

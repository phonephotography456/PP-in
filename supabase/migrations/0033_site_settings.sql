-- Site-wide branding the admin sets from Homepage Management (logo, favicon). Key/value; a missing key means "use the default".
CREATE TABLE IF NOT EXISTS public.site_settings (
    key text PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "site_settings_public_read" ON public.site_settings
    FOR SELECT USING (true);

CREATE POLICY "site_settings_admin_all" ON public.site_settings
    FOR ALL USING (public.is_admin());

-- Default privileges would give anon/authenticated every table privilege (see 0030); keep least privilege.
REVOKE ALL ON public.site_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.site_settings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_settings TO authenticated;

CREATE TRIGGER update_site_settings_updated_at
    BEFORE UPDATE ON public.site_settings
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
